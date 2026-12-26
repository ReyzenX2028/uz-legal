"""BM25 full-text search over the imported articles."""
from __future__ import annotations

import math
import re
from collections import Counter
from dataclasses import dataclass, field

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from ..models import Article, Law, SearchHistory
from . import (
    bigrams_from_roots,
    content_tokens,
    normalize,
    raw_tokens,
    root_key,
    root_tokens,
    stem_word,
    text_bigrams,
    token_roots,
    unique_roots,
)

_TOKEN_RE = re.compile(r"[A-Za-zА-Яа-яЁё0-9]+")

K1 = 1.5
B = 0.75
TITLE_WEIGHT = 6
LAW_TITLE_WEIGHT = 2
BIGRAM_BOOST = 0.25
TITLE_BOOST = 0.10
COVERAGE_FLOOR = 0.40  # documents missing query words keep only part of their score


@dataclass
class IndexedDoc:
    article_id: int
    law_id: int
    law_slug: str
    law_title: str
    law_short_title: str
    law_number: str
    article_number: str
    article_title: str
    chapter_number: str
    chapter_title: str
    text: str
    tf: Counter
    bigrams: set[tuple[str, str]] = field(default_factory=set)
    title_roots: set[str] = field(default_factory=set)
    length: int = 1


class SearchIndex:
    """In-memory BM25 index built from the articles table (111 short documents)."""

    def __init__(self, articles: list[Article]):
        self.docs: list[IndexedDoc] = []
        self.by_id: dict[int, IndexedDoc] = {}
        df: Counter = Counter()
        for art in articles:
            title_roots = [root_key(t) for t in content_tokens(art.title)]
            chapter_roots = [root_key(t) for t in content_tokens(art.chapter.title)]
            law_roots = [root_key(t) for t in content_tokens(art.law.title)]
            text_roots = [root_key(t) for t in content_tokens(art.text)]
            tokens = (
                law_roots * LAW_TITLE_WEIGHT
                + title_roots * TITLE_WEIGHT
                + chapter_roots
                + text_roots
            )
            tf = Counter(tokens)
            doc = IndexedDoc(
                article_id=art.id,
                law_id=art.law_id,
                law_slug=art.law.slug,
                law_title=art.law.title,
                law_short_title=art.law.short_title,
                law_number=art.law.law_number,
                article_number=art.article_number,
                article_title=art.title,
                chapter_number=art.chapter.number,
                chapter_title=art.chapter.title,
                text=art.text,
                tf=tf,
                bigrams=bigrams_from_roots(law_roots + title_roots + text_roots),
                title_roots=set(title_roots),
                length=len(tokens) or 1,
            )
            self.docs.append(doc)
            self.by_id[art.id] = doc
            for term in tf:
                df[term] += 1
        self.n_docs = len(self.docs)
        self.df = df
        self.avgdl = (sum(d.length for d in self.docs) / self.n_docs) if self.n_docs else 0.0

    def idf(self, root: str) -> float:
        df = self.df.get(root, 0)
        return math.log(1.0 + (self.n_docs - df + 0.5) / (df + 0.5))

    def total_idf(self, roots: list[str]) -> float:
        unique = list(dict.fromkeys(roots))
        return sum(self.idf(r) for r in unique) or 1.0

    def score(self, query_roots: list[str]) -> dict[int, float]:
        """Return BM25 score for every document with at least one matched root."""
        roots = list(dict.fromkeys(query_roots))
        if not roots or not self.docs:
            return {}
        scores: dict[int, float] = {}
        for doc in self.docs:
            matched = [r for r in roots if doc.tf.get(r)]
            if not matched:
                continue
            dl_norm = K1 * (1 - B + B * doc.length / (self.avgdl or 1.0))
            score = 0.0
            for root in matched:
                f = doc.tf[root]
                score += self.idf(root) * (f * (K1 + 1)) / (f + dl_norm)
            scores[doc.article_id] = score
        return scores

    def coverage(
        self, query_roots: list[str], doc: IndexedDoc
    ) -> tuple[float, list[str], list[str]]:
        """Plain share of query roots present in a document."""
        roots = list(dict.fromkeys(query_roots))
        if not roots:
            return 0.0, [], []
        matched = [r for r in roots if doc.tf.get(r)]
        missing = [r for r in roots if not doc.tf.get(r)]
        return len(matched) / len(roots), matched, missing


def build_index(db: Session) -> SearchIndex:
    articles = list(
        db.scalars(
            select(Article)
            .options(joinedload(Article.law), joinedload(Article.chapter))
            .order_by(Article.law_id, Article.order_index)
        ).unique()
    )
    return SearchIndex(articles)


def rank_documents(
    index: SearchIndex,
    query_roots: list[str],
    query_bigrams: set[tuple[str, str]] | None = None,
) -> tuple[list[dict], float]:
    """Rank documents by BM25 relative coverage plus bigram/title overlap bonuses."""
    roots = list(dict.fromkeys(query_roots))
    scores = index.score(roots)
    total_idf = index.total_idf(roots)
    qb = query_bigrams or set()
    qset = set(roots)
    ranked: list[dict] = []
    for article_id, score in scores.items():
        doc = index.by_id[article_id]
        rel = score / total_idf
        bigram_cov = (len(qb & doc.bigrams) / len(qb)) if qb else 0.0
        title_cov = (len(qset & doc.title_roots) / len(qset)) if qset else 0.0
        coverage, _, _ = index.coverage(roots, doc)
        combined = (
            rel + BIGRAM_BOOST * bigram_cov + TITLE_BOOST * title_cov
        ) * (COVERAGE_FLOOR + (1.0 - COVERAGE_FLOOR) * coverage)
        ranked.append(
            {
                "article_id": article_id,
                "doc": doc,
                "score": score,
                "rel": rel,
                "bigram": bigram_cov,
                "title": title_cov,
                "coverage": coverage,
                "combined": combined,
            }
        )
    ranked.sort(key=lambda item: (-item["combined"], -item["rel"], item["article_id"]))
    return ranked, total_idf


def build_snippet(text: str, roots: list[str], max_len: int = 280) -> str:
    """Exact excerpt of ``text`` around the densest cluster of matched roots."""
    clean = re.sub(r"\s+", " ", text).strip()
    if len(clean) <= max_len:
        return clean
    root_set = set(roots)
    matches: list[tuple[int, int, str]] = []
    for m in _TOKEN_RE.finditer(clean):
        token = normalize(m.group(0))
        root = root_key(stem_word(token))
        if root in root_set:
            matches.append((m.start(), m.end(), root))
    if not matches:
        return clean[:max_len].rsplit(" ", 1)[0] + "…"
    best_start = 0
    best_covered = -1
    for start_pos, _, _ in matches:
        start = max(0, start_pos - max_len // 3)
        end = min(len(clean), start + max_len)
        if end - start < max_len:
            start = max(0, end - max_len)
        covered = {root for ms, me, root in matches if ms >= start and me <= end}
        if len(covered) > best_covered:
            best_covered = len(covered)
            best_start = start
    end = min(len(clean), best_start + max_len)
    snippet = clean[best_start:end].strip()
    if best_start > 0 and " " in snippet:
        snippet = "…" + snippet.split(" ", 1)[1]
    if end < len(clean):
        if " " in snippet:
            snippet = snippet.rsplit(" ", 1)[0] + "…"
        else:
            snippet += "…"
    return snippet


def surface_matched_terms(query: str, matched_roots: list[str]) -> list[str]:
    """Original query words (surface forms) that contributed to matched roots."""
    root_set = set(matched_roots)
    result: list[str] = []
    seen: set[str] = set()
    for token in raw_tokens(query):
        if token in seen:
            continue
        if token_roots(token) & root_set:
            seen.add(token)
            result.append(token)
    return result


def run_search(
    db: Session,
    query: str,
    limit: int = 20,
    law_id: int | None = None,
) -> dict:
    cleaned = re.sub(r"\s+", " ", query or "").strip()
    if not cleaned:
        return {
            "query": "",
            "total": 0,
            "items": [],
            "notice": "Введите поисковый запрос.",
        }
    if law_id is not None and db.get(Law, law_id) is None:
        raise LookupError("Закон не найден")
    roots = unique_roots(cleaned)
    if not roots:
        log_history(db, cleaned, "search", law_id, 0)
        return {
            "query": cleaned,
            "total": 0,
            "items": [],
            "notice": (
                "В запросе нет значимых слов для поиска. Укажите ключевые слова, "
                "например «независимость судей» или «состав Совета»."
            ),
        }
    index = build_index(db)
    ranked, _ = rank_documents(index, roots, text_bigrams(cleaned))
    if law_id is not None:
        ranked = [item for item in ranked if item["doc"].law_id == law_id]
    items = []
    for item in ranked[:limit]:
        doc: IndexedDoc = item["doc"]
        _, matched, _ = index.coverage(roots, doc)
        items.append(
            {
                "article_id": doc.article_id,
                "law_id": doc.law_id,
                "law_slug": doc.law_slug,
                "law_short_title": doc.law_short_title,
                "law_number": doc.law_number,
                "article_number": doc.article_number,
                "article_title": doc.article_title,
                "chapter_title": doc.chapter_title,
                "snippet": build_snippet(doc.text, matched),
                "score": round(float(item["combined"]), 4),
                "matched_terms": surface_matched_terms(cleaned, matched),
            }
        )
    log_history(db, cleaned, "search", law_id, len(items))
    notice = None
    if not items:
        notice = (
            "По вашему запросу ничего не найдено. Попробуйте изменить формулировку "
            "или использовать другие ключевые слова."
        )
    return {"query": cleaned, "total": len(items), "items": items, "notice": notice}


def log_history(
    db: Session, query: str, query_type: str, law_id: int | None, result_count: int
) -> None:
    db.add(
        SearchHistory(
            query=query[:1000],
            query_type=query_type,
            law_id=law_id,
            result_count=result_count,
        )
    )
    db.commit()


def recent_searches(db: Session, limit: int = 8) -> list[SearchHistory]:
    rows = db.scalars(
        select(SearchHistory)
        .where(SearchHistory.query_type == "search")
        .order_by(SearchHistory.created_at.desc(), SearchHistory.id.desc())
        .limit(200)
    ).all()
    result: list[SearchHistory] = []
    seen: set[str] = set()
    for row in rows:
        key = row.query.lower()
        if key in seen:
            continue
        seen.add(key)
        result.append(row)
        if len(result) >= limit:
            break
    return result


def clear_search_history(db: Session) -> int:
    rows = db.scalars(
        select(SearchHistory).where(SearchHistory.query_type == "search")
    ).all()
    for row in rows:
        db.delete(row)
    db.commit()
    return len(rows)


def history_counts(db: Session) -> dict[str, int]:
    rows = db.execute(
        select(SearchHistory.query_type, func.count(SearchHistory.id)).group_by(
            SearchHistory.query_type
        )
    ).all()
    return {row[0]: int(row[1]) for row in rows}
