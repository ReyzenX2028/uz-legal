"""Extractive legal assistant.

No language model is used. The assistant retrieves candidate articles with
BM25, then scores every sentence window of the article by

* how much of the question's IDF mass the window covers,
* how many literal word bigrams (function words included) it shares with the
  question,
* whether the window is a complete standalone provision.

The answer is always an exact substring of the imported normative text. If the
lexical evidence is not strong enough, the assistant refuses to answer with
:data:`INSUFFICIENT_PHRASE` instead of guessing.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from sqlalchemy.orm import Session

from .. import config
from . import (
    literal_bigrams,
    root_tokens,
    split_sentences,
    text_bigrams,
    unique_roots,
)
from .search import IndexedDoc, SearchIndex, build_index, log_history, rank_documents

INSUFFICIENT_PHRASE = (
    "В двух нормативных актах, используемых данной системой, не обнаружено "
    "достаточного основания для подтверждения этого утверждения."
)

CLARIFY_TEXT = (
    "Недостаточно данных для поиска ответа. Сформулируйте вопрос конкретнее и "
    "укажите ключевые слова, например: «независимость судей», «состав Совета», "
    "«срок полномочий судьи»."
)

SUGGESTED_QUESTIONS = [
    "Кто осуществляет правосудие в Республике Узбекистан?",
    "Кто формирует судейский корпус?",
    "Каков предельный возраст судьи Верховного суда?",
    "Из скольких человек формируется Высший судейский совет?",
]

# ------------------------------------------------------------------ thresholds
# Tuned on the imported corpus, see backend/tests/test_legal_quality.py.
MIN_REL = 0.50              # BM25 relevance (IDF-weighted coverage) of the top article
MIN_COVERAGE = 0.50         # share of unique question roots present in top article
MIN_UNIT_SCORE = 0.72       # combined evidence score of the quoted window
MIN_SECOND_RATIO = 0.86     # second law is cited only if its best window is close

# Evidence-window scoring weights.
UNIT_REL_WEIGHT = 1.20      # IDF-weighted share of question roots in the window
UNIT_PHRASE_WEIGHT = 0.55   # share of literal question bigrams in the window
UNIT_COVERAGE_WEIGHT = 0.25 # plain share of question roots in the window
FIRST_SENTENCE_BONUS = 0.06 # the opening sentence usually carries the rule
TITLE_MATCH_BONUS = 0.18    # ... especially when the article title matches the query
TF_BONUS = 0.03             # repeated query roots, up to three extra occurrences
LEAD_IN_PENALTY = 0.30      # "....:" without the following enumeration
FRAGMENT_PENALTY = 0.05     # lowercase / bullet list item

MAX_QUOTE_LEN = 520         # cap for multi-sentence windows
MAX_SINGLE_SENTENCE = 900   # a single sentence is never cut
MAX_LEADIN_LEN = 640        # "lead-in:" plus the first list items

# Retrieval-only paraphrases for typical FAQ questions. They are appended to the
# query (never shown as an answer) so that the BM25/evidence matcher finds the
# statutory wording. Every answer is still an exact quote from the database.
QUERY_HINTS: list[tuple[re.Pattern[str], str]] = [
    (
        re.compile(r"\bкто\s+(осуществляет|отправляет)\s+правосудие\b"),
        "правосудие осуществляется только судом",
    ),
]


def apply_query_hints(text: str) -> str:
    augmented = text
    low = text.lower().replace("ё", "е")
    for pattern, hint in QUERY_HINTS:
        if pattern.search(low):
            augmented = f"{augmented} {hint}"
    return augmented


@dataclass
class EvidenceUnit:
    quote: str
    matched: frozenset[str]
    roots: frozenset[str]
    bigrams: frozenset[tuple[str, str]]
    coverage: float          # share of unique query roots present in the quote
    idf_rel: float           # IDF-weighted share of query roots in the quote
    phrase_cov: float        # share of literal query bigrams present in the quote
    phrase_hits: int
    score: float
    position: int
    paragraph_index: int
    sentence_index: int
    is_lead_in: bool = False
    is_fragment: bool = False
    extended: bool = False

    @property
    def sort_key(self) -> tuple:
        # Higher score wins; on a tie prefer the more focused (shorter) window,
        # then the earlier one.
        return (round(self.score, 6), -len(self.quote), -self.position)


@dataclass
class _RawUnit:
    quote: str
    position: int
    paragraph_index: int
    sentence_index: int
    single_sentence: bool = True
    extended: bool = False
    lead_in: str = ""


def _paragraph_spans(text: str) -> list[tuple[str, int, int]]:
    paragraphs: list[tuple[str, int, int]] = []
    cursor = 0
    for raw in text.split("\n\n"):
        para = raw.strip()
        if not para:
            continue
        start = text.find(para, cursor)
        if start == -1:
            start = text.find(para)
        if start == -1:
            continue
        end = start + len(para)
        cursor = end
        paragraphs.append((para, start, end))
    return paragraphs


def _sentence_spans(para: str) -> list[tuple[str, int, int]]:
    spans: list[tuple[str, int, int]] = []
    cursor = 0
    for sentence in split_sentences(para):
        start = para.find(sentence, cursor)
        if start == -1:
            start = para.find(sentence)
        if start == -1:
            continue
        end = start + len(sentence)
        cursor = end
        spans.append((sentence, start, end))
    return spans


def raw_units(doc: IndexedDoc) -> list[_RawUnit]:
    """All candidate quotes of an article as exact substrings of ``doc.text``."""
    text = doc.text
    paragraphs = _paragraph_spans(text)
    units: list[_RawUnit] = []
    seen: set[str] = set()
    position = 0
    for p_idx, (para, p_start, p_end) in enumerate(paragraphs):
        sentences = _sentence_spans(para)
        n = len(sentences)
        for i in range(n):
            for j in range(i, min(i + 3, n)):
                s0 = p_start + sentences[i][1]
                e0 = p_start + sentences[j][2]
                base_quote = text[s0:e0]
                extended = False
                lead_in = ""
                if base_quote.rstrip().endswith(":") and p_idx + 1 < len(paragraphs):
                    lead_in = base_quote
                    k = p_idx + 1
                    while k < len(paragraphs) and k <= p_idx + 8:
                        if paragraphs[k][2] - s0 > MAX_LEADIN_LEN:
                            break
                        e0 = paragraphs[k][2]
                        k += 1
                        extended = True
                quote = text[s0:e0]
                if j > i and len(quote) > MAX_QUOTE_LEN and not extended:
                    break
                if len(quote) > MAX_SINGLE_SENTENCE and j == i:
                    continue
                if quote in seen:
                    continue
                seen.add(quote)
                units.append(
                    _RawUnit(
                        quote=quote,
                        position=position,
                        paragraph_index=p_idx,
                        sentence_index=i,
                        single_sentence=(i == j),
                        extended=extended,
                        lead_in=lead_in,
                    )
                )
                position += 1
    return units


def candidate_units(
    doc: IndexedDoc,
    query_roots: list[str],
    query_bigrams: set[tuple[str, str]],
    index: SearchIndex,
) -> list[EvidenceUnit]:
    """Score every candidate window of the article for one query."""
    roots = list(dict.fromkeys(query_roots))
    if not roots:
        return []
    denom = sum(index.idf(r) for r in roots) or 1.0
    qb = query_bigrams or set()
    title_overlap = (
        len(set(roots) & doc.title_roots) / len(roots) if doc.title_roots else 0.0
    )
    units: list[EvidenceUnit] = []
    for raw in raw_units(doc):
        quote = raw.quote
        if raw.extended:
            # An enumeration is appended only when the lead-in itself is
            # already about the query; otherwise the list may accidentally
            # contain matching words in an unrelated context.
            lead_roots = set(root_tokens(raw.lead_in))
            lead_matched = [r for r in roots if r in lead_roots]
            lead_cov = len(lead_matched) / len(roots)
            lead_rel = sum(index.idf(r) for r in lead_matched) / denom
            if lead_cov < 0.55 and lead_rel < 0.60:
                continue
        quote_root_list = root_tokens(quote)
        quote_root_set = set(quote_root_list)
        matched = frozenset(r for r in roots if r in quote_root_set)
        if not matched:
            continue
        idf_rel = sum(index.idf(r) for r in matched) / denom
        coverage = len(matched) / len(roots)
        bigrams = frozenset(literal_bigrams(quote))
        phrase_hits = len(qb & bigrams) if qb else 0
        phrase_cov = (phrase_hits / len(qb)) if qb else 0.0
        is_lead_in = quote.rstrip().endswith(":")
        first_char = quote.lstrip()[:1]
        is_fragment = bool(first_char) and (
            first_char in "•—–-" or first_char.islower() or first_char.isdigit()
        )
        score = (
            UNIT_REL_WEIGHT * idf_rel
            + UNIT_PHRASE_WEIGHT * phrase_cov
            + UNIT_COVERAGE_WEIGHT * coverage
        )
        single = raw.single_sentence and not raw.extended
        if (
            raw.paragraph_index == 0
            and raw.sentence_index == 0
            and (raw.single_sentence or raw.extended)
        ):
            # The opening sentence (or its enumerated continuation) is the
            # conventional place of the rule. A plain multi-sentence window
            # that merely starts there must earn its score by content only.
            score += FIRST_SENTENCE_BONUS + TITLE_MATCH_BONUS * title_overlap
        if single:
            extra_hits = sum(1 for r in matched if quote_root_list.count(r) > 1)
            score += TF_BONUS * min(extra_hits, 3)
        if is_lead_in:
            score -= LEAD_IN_PENALTY
        if is_fragment:
            score -= FRAGMENT_PENALTY
        units.append(
            EvidenceUnit(
                quote=quote,
                matched=matched,
                roots=frozenset(quote_root_set),
                bigrams=bigrams,
                coverage=coverage,
                idf_rel=idf_rel,
                phrase_cov=phrase_cov,
                phrase_hits=phrase_hits,
                score=score,
                position=raw.position,
                paragraph_index=raw.paragraph_index,
                sentence_index=raw.sentence_index,
                is_lead_in=is_lead_in,
                is_fragment=is_fragment,
                extended=raw.extended,
            )
        )
    return units


def select_evidence(
    doc: IndexedDoc,
    query_roots: list[str],
    query_bigrams: set[tuple[str, str]],
    index: SearchIndex,
) -> EvidenceUnit | None:
    units = candidate_units(doc, query_roots, query_bigrams, index)
    if not units:
        return None
    return max(units, key=lambda u: u.sort_key)


def rank_evidence(
    index: SearchIndex,
    query_roots: list[str],
    query_bigrams: set[tuple[str, str]],
    content_bigrams: set[tuple[str, str]] | None = None,
) -> list[dict]:
    """Rank articles by BM25 blended with their best evidence window.

    ``query_bigrams`` are literal word bigrams (stopwords included) used to
    score windows; ``content_bigrams`` are content-root bigrams used by the
    document-level BM25 boost of :func:`rank_documents`.
    """
    ranked_bm25, _ = rank_documents(index, query_roots, content_bigrams or set())
    results: list[dict] = []
    for item in ranked_bm25:
        doc: IndexedDoc = item["doc"]
        unit = select_evidence(doc, query_roots, query_bigrams, index)
        if unit is None:
            continue
        final = round(unit.score, 4) + 0.001 * min(item["rel"], 5.0)
        enriched = dict(item)
        enriched["unit"] = unit
        enriched["final"] = final
        results.append(enriched)
    # Primary key: the best evidence window. Ties are resolved in favour of the
    # more focused (shorter) quote, then the earlier position and BM25 score.
    results.sort(
        key=lambda r: (
            -round(r["unit"].score, 4),
            len(r["unit"].quote),
            r["unit"].position,
            -r["rel"],
            r["doc"].article_id,
        )
    )
    return results


def _source_dict(doc: IndexedDoc, unit: EvidenceUnit) -> dict:
    return {
        "law_id": doc.law_id,
        "law_slug": doc.law_slug,
        "law_title": doc.law_title,
        "law_short_title": doc.law_short_title,
        "law_number": doc.law_number,
        "article_id": doc.article_id,
        "article_number": doc.article_number,
        "article_title": doc.article_title,
        "chapter_number": doc.chapter_number,
        "chapter_title": doc.chapter_title,
        "label": (
            f"Статья {doc.article_number} «{doc.article_title}» — "
            f"{doc.law_short_title} ({doc.law_number})"
        ),
        "quote": unit.quote,
    }


def _format_answer(sources: list[dict]) -> str:
    parts: list[str] = []
    for i, src in enumerate(sources):
        prefix = "Согласно тексту закона" if i == 0 else "Также в тексте закона"
        parts.append(
            f"{prefix} «{src['law_short_title']}» ({src['law_number']}), "
            f"статья {src['article_number']} «{src['article_title']}»:\n\n"
            f"«{src['quote']}»"
        )
    return "\n\n".join(parts)


def _insufficient(
    cleaned: str, status: str = "insufficient", answer: str = INSUFFICIENT_PHRASE
) -> dict:
    return {
        "question": cleaned,
        "status": status,
        "answer": answer,
        "sources": [],
        "suggestions": list(SUGGESTED_QUESTIONS),
        "disclaimer": config.DISCLAIMER,
    }


def answer_question(db: Session, question: str) -> dict:
    cleaned = re.sub(r"\s+", " ", question).strip()
    augmented = apply_query_hints(cleaned)
    roots = unique_roots(augmented)
    letters = len(re.findall(r"[А-Яа-яЁёA-Za-z]", cleaned))
    if not roots or letters < 2:
        log_history(db, cleaned, "assistant", None, 0)
        return _insufficient(cleaned, status="clarify", answer=CLARIFY_TEXT)

    index = build_index(db)
    qb = literal_bigrams(augmented)
    ranked = rank_evidence(index, roots, qb, text_bigrams(cleaned))
    if not ranked:
        log_history(db, cleaned, "assistant", None, 0)
        return _insufficient(cleaned)

    top = ranked[0]
    top_doc: IndexedDoc = top["doc"]
    top_unit: EvidenceUnit = top["unit"]
    if (
        top["rel"] < MIN_REL
        or top_unit.coverage < MIN_COVERAGE
        or top_unit.score < MIN_UNIT_SCORE
    ):
        log_history(db, cleaned, "assistant", None, 0)
        return _insufficient(cleaned)

    sources = [_source_dict(top_doc, top_unit)]
    # Cite the other law only when it contains a comparably strong provision.
    for item in ranked[1:]:
        doc: IndexedDoc = item["doc"]
        if doc.law_id == top_doc.law_id:
            continue
        unit: EvidenceUnit = item["unit"]
        if (
            unit.score < max(MIN_UNIT_SCORE, MIN_SECOND_RATIO * top_unit.score)
            or item["rel"] < MIN_REL
            or unit.coverage < MIN_COVERAGE
        ):
            continue
        if any(s["article_id"] == doc.article_id for s in sources):
            continue
        sources.append(_source_dict(doc, unit))
        break

    log_history(db, cleaned, "assistant", None, len(sources))
    return {
        "question": cleaned,
        "status": "answered",
        "answer": _format_answer(sources),
        "sources": sources,
        "suggestions": list(SUGGESTED_QUESTIONS),
        "disclaimer": config.DISCLAIMER,
    }
