"""Import the two permitted laws and the hand-authored quiz into the database.

The importer is deterministic and idempotent: running it repeatedly updates the
existing rows instead of duplicating them. Every article version is stored in
``article_versions``; a new version row is added only when the title or the
normative text of an article actually changes.
"""
from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from .. import config
from ..models import (
    Article,
    ArticleVersion,
    Chapter,
    Law,
    Question,
    QuestionOption,
    TestAnswer,
)
from ..seed.questions import DIFFICULTIES, KINDS, QUESTION_SEEDS

# --------------------------------------------------------------------- parsing
PAGE_RE = re.compile(r"^===== PAGE \d+ =====$")
FOOTER_RES = [
    PAGE_RE,
    re.compile(r"^©\s*ASRORBEK RAVSHANBEKOVICH\s*$"),
    re.compile(r"^[-–—]\s*\d+\s*[-–—]\s*$"),
    re.compile(r"^[•·]\s*\d+\s*$"),
]
CHAPTER_RE = re.compile(r"^ГЛАВА\s+(\d+)\.\s*(.+)$")
ARTICLE_RE = re.compile(r"^Статья\s+(\d+[¹²³⁴⁵⁶⁷⁸⁹⁰]*)\s*\.\s*(.*)$")
DOC1_SECTION_MARKERS = {"ТЕКСТ НОРМЫ", "ГЛАВНОЕ", "ОБЪЯСНЕНИЕ", "ПРИМЕР"}
DOC2_SECTION_MARKERS = {"ОБЪЯСНЕНИЕ", "ПРИМЕР", "ГЛАВНОЕ"}
LIST_START_RE = re.compile(r"^(\d+\)|[а-яё]\)|•|[-–—]\s)")
DOC1_APPENDIX_PREFIX = "ПРИЛОЖЕНИЕ № 1"


class ImportValidationError(RuntimeError):
    """Raised when the source data is structurally inconsistent."""


@dataclass
class ParsedArticle:
    number: str
    title: str
    paragraphs: list[str] = field(default_factory=list)
    order_index: int = 0

    @property
    def text(self) -> str:
        return "\n\n".join(self.paragraphs)


@dataclass
class ParsedChapter:
    number: str
    title: str
    order_index: int
    articles: list[ParsedArticle] = field(default_factory=list)


def _is_footer(line: str) -> bool:
    return any(rx.match(line) for rx in FOOTER_RES)


def _clean_lines(path: Path) -> list[tuple[int, str]]:
    raw = path.read_text(encoding="utf-8-sig").splitlines()
    out: list[tuple[int, str]] = []
    for idx, line in enumerate(raw, start=1):
        stripped = line.strip()
        if not stripped or _is_footer(stripped):
            continue
        out.append((idx, stripped))
    return out


def _join_text(prev_line: str, next_line: str, current: str) -> str:
    """Join two source lines, restoring words broken by a hyphen at line end."""
    if not current:
        return next_line
    if (
        prev_line.endswith("-")
        and len(prev_line) > 1
        and prev_line[-2].isalpha()
        and re.match(r"^[a-zа-яё]", next_line)
    ):
        # "научно-" + "консультативного" -> "научно-консультативного"
        return current + next_line
    return current + " " + next_line


def join_paragraphs(lines: list[str]) -> list[str]:
    """Reconstruct paragraphs from cleaned source lines.

    The source files do not contain paragraph markers: PDF line breaks are
    preserved. A new paragraph is started when a line looks like a list item,
    when the previous line ended with ';' or ':', or when the previous line
    ended a sentence and the next line starts with an uppercase letter, digit
    or quote.
    """
    paragraphs: list[str] = []
    cur = ""
    prev: str | None = None
    for raw in lines:
        line = re.sub(r"\s+", " ", raw).strip()
        if not line:
            continue
        is_list = bool(LIST_START_RE.match(line))
        new_para = False
        if prev is None or is_list:
            new_para = True
        elif prev.endswith(";") or prev.endswith(":"):
            new_para = True
        elif prev.endswith((".", "!", "?")) and re.match(r"^[A-ZА-ЯЁ0-9«\"„•]", line):
            new_para = True
        if new_para and cur:
            paragraphs.append(cur)
            cur = ""
        cur = _join_text(prev or "", line, cur)
        prev = line
    if cur:
        paragraphs.append(cur)
    return paragraphs


def _article_title(parts: list[str]) -> str:
    title = ""
    prev = ""
    for part in parts:
        title = _join_text(prev, part, title)
        prev = part
    return re.sub(r"\s+", " ", title).strip().rstrip(":")


def parse_doc1(path: Path) -> list[ParsedChapter]:
    """Parse the law "О судах" (doc1.txt).

    Only blocks explicitly marked "ТЕКСТ НОРМЫ" are treated as normative text.
    Blocks "ГЛАВНОЕ", "ОБЪЯСНЕНИЕ" and "ПРИМЕР" are skipped. The appendix
    ("ПРИЛОЖЕНИЕ № 1") and everything after it is ignored.
    """
    lines = _clean_lines(path)
    chapters: list[ParsedChapter] = []
    current: ParsedChapter | None = None
    article_order = 0
    i = 0
    while i < len(lines):
        _, line = lines[i]
        if line.startswith(DOC1_APPENDIX_PREFIX):
            break
        m_ch = CHAPTER_RE.match(line)
        if m_ch:
            current = ParsedChapter(
                number=m_ch.group(1), title=m_ch.group(2).strip(),
                order_index=len(chapters) + 1,
            )
            chapters.append(current)
            i += 1
            continue
        m_art = ARTICLE_RE.match(line)
        if m_art and current is not None:
            number, rest = m_art.group(1), m_art.group(2).strip()
            title_parts = [rest] if rest else []
            i += 1
            # The heading may wrap over several lines before "ТЕКСТ НОРМЫ".
            while i < len(lines) and lines[i][1] != "ТЕКСТ НОРМЫ":
                nxt = lines[i][1]
                if (
                    nxt in DOC1_SECTION_MARKERS
                    or CHAPTER_RE.match(nxt)
                    or ARTICLE_RE.match(nxt)
                ):
                    break
                title_parts.append(nxt)
                i += 1
            title = _article_title(title_parts)
            if i < len(lines) and lines[i][1] == "ТЕКСТ НОРМЫ":
                i += 1
            norm_lines: list[str] = []
            while i < len(lines):
                nxt = lines[i][1]
                if (
                    nxt in DOC1_SECTION_MARKERS
                    or CHAPTER_RE.match(nxt)
                    or ARTICLE_RE.match(nxt)
                ):
                    break
                norm_lines.append(nxt)
                i += 1
            article_order += 1
            current.articles.append(
                ParsedArticle(
                    number=number,
                    title=title,
                    paragraphs=join_paragraphs(norm_lines),
                    order_index=article_order,
                )
            )
            # Skip explanation / example blocks until the next structural unit.
            while i < len(lines):
                nxt = lines[i][1]
                if (
                    nxt.startswith(DOC1_APPENDIX_PREFIX)
                    or CHAPTER_RE.match(nxt)
                    or ARTICLE_RE.match(nxt)
                ):
                    break
                i += 1
            continue
        i += 1
    return chapters


def parse_doc2(path: Path) -> list[ParsedChapter]:
    """Parse the law on the Supreme Judicial Council (doc2.txt).

    Here the normative text directly follows the article heading; the blocks
    "ОБЪЯСНЕНИЕ", "ПРИМЕР" and "ГЛАВНОЕ" end the normative part.
    """
    lines = _clean_lines(path)
    chapters: list[ParsedChapter] = []
    current: ParsedChapter | None = None
    article_order = 0
    i = 0
    while i < len(lines):
        _, line = lines[i]
        m_ch = CHAPTER_RE.match(line)
        if m_ch:
            title_parts = [m_ch.group(2).strip()]
            i += 1
            # Chapter headings may wrap onto a second line (e.g. chapter 5).
            while i < len(lines):
                nxt = lines[i][1]
                if ARTICLE_RE.match(nxt) or CHAPTER_RE.match(nxt):
                    break
                # Continuation of a heading: short line without sentence end.
                if len(nxt) < 75 and not LIST_START_RE.match(nxt):
                    title_parts.append(nxt)
                    i += 1
                else:
                    break
            current = ParsedChapter(
                number=m_ch.group(1),
                title=_article_title(title_parts),
                order_index=len(chapters) + 1,
            )
            chapters.append(current)
            continue
        m_art = ARTICLE_RE.match(line) if current is not None else None
        if m_art and current is not None:
            number, rest = m_art.group(1), m_art.group(2).strip()
            title_parts = [rest] if rest else []
            i += 1
            # A heading continues while lines are short and do not end a sentence.
            while i < len(lines):
                nxt = lines[i][1]
                if (
                    len(nxt) < 75
                    and not nxt.endswith((".", ":", ";"))
                    and not LIST_START_RE.match(nxt)
                    and not CHAPTER_RE.match(nxt)
                    and not ARTICLE_RE.match(nxt)
                ):
                    title_parts.append(nxt)
                    i += 1
                else:
                    break
            title = _article_title(title_parts)
            norm_lines = []
            while i < len(lines):
                nxt = lines[i][1]
                if (
                    nxt in DOC2_SECTION_MARKERS
                    or CHAPTER_RE.match(nxt)
                    or ARTICLE_RE.match(nxt)
                ):
                    break
                norm_lines.append(nxt)
                i += 1
            article_order += 1
            current.articles.append(
                ParsedArticle(
                    number=number,
                    title=title,
                    paragraphs=join_paragraphs(norm_lines),
                    order_index=article_order,
                )
            )
            while i < len(lines):
                nxt = lines[i][1]
                if CHAPTER_RE.match(nxt) or ARTICLE_RE.match(nxt):
                    break
                i += 1
            continue
        i += 1
    return chapters


# ------------------------------------------------------------------- metadata
LAW_DEFINITIONS: list[dict] = [
    {
        "slug": "o-sudah",
        "order_index": 1,
        "title": "Закон Республики Узбекистан «О судах»",
        "short_title": "О судах",
        "law_number": "ЗРУ-703",
        "adoption_date_text": "28 июля 2021 года",
        "chamber_info": None,
        "source_file": "extracted/doc1.txt",
        "source_type": (
            "Локальный текстовый файл doc1.txt — учебный справочник по тексту "
            "Закона Республики Узбекистан «О судах» (не официальная публикация)."
        ),
        "source_note": (
            "Нормативный текст извлечён из блоков «ТЕКСТ НОРМЫ» исходного файла; "
            "блоки «ГЛАВНОЕ», «ОБЪЯСНЕНИЕ» и «ПРИМЕР» в базу не включались. "
            "Нормативный текст статьи 28 содержит редакторское примечание о "
            "дополнении части первой статьи абзацем пятым Законом Республики "
            "Узбекистан от 14 августа 2024 года № ЗРУ-943."
        ),
        "revision_status": "unconfirmed",
        "revision_note": (
            "Дата последней редакции в исходном файле не указана и не подтверждена. "
            "В тексте статьи 28 присутствует отдельное примечание о дополнении "
            "Законом от 14 августа 2024 года № ЗРУ-943; сведений о редакции "
            "остальных статей нет. Перед применением сверьте текст с официальным "
            "источником."
        ),
        "completeness_note": (
            "В основном нормативном тексте исходного файла представлены 74 статьи "
            "(статьи 1–31, 43–46, 58–96) в 10 главах. Статьи 32–42 и 47–57 в "
            "исходном файле отсутствуют. Приложение № 1 «Положение об организации "
            "деятельности военных судов» (21 статья) в базу не включено: в исходном "
            "файле заголовки его статей содержат нормативный текст, часть блоков "
            "«ТЕКСТ НОРМЫ» пуста, а один из абзацев содержит редакторскую вставку о "
            "базе LexUZ, поэтому восстановить нормативный текст приложения без "
            "домысливания невозможно."
        ),
        "content_gaps": [
            "Статьи 32–42 отсутствуют в исходном файле",
            "Статьи 47–57 отсутствуют в исходном файле",
            "Приложение № 1 (Положение об организации деятельности военных судов) не включено из-за повреждения исходного текста",
        ],
    },
    {
        "slug": "o-vss",
        "order_index": 2,
        "title": (
            "Закон Республики Узбекистан «О Высшем судейском совете "
            "Республики Узбекистан»"
        ),
        "short_title": "О Высшем судейском совете",
        "law_number": "ЗРУ-427",
        "adoption_date_text": "6 апреля 2017 года",
        "chamber_info": (
            "Принят Законодательной палатой 18 марта 2017 года. "
            "Одобрен Сенатом 28 марта 2017 года."
        ),
        "source_file": "extracted/doc2.txt",
        "source_type": (
            "Локальный текстовый файл doc2.txt — учебный справочник по тексту "
            "Закона Республики Узбекистан «О Высшем судейском совете Республики "
            "Узбекистан» (не официальная публикация)."
        ),
        "source_note": (
            "Нормативный текст извлечён из исходного файла: он расположен сразу "
            "после заголовка статьи и заканчивается перед блоками «ОБЪЯСНЕНИЕ», "
            "«ПРИМЕР» и «ГЛАВНОЕ»; эти блоки в базу не включались."
        ),
        "revision_status": "unconfirmed",
        "revision_note": (
            "Дата последней редакции в исходном файле не указана и не подтверждена. "
            "Перед применением сверьте текст с официальным источником."
        ),
        "completeness_note": (
            "В исходном файле представлены 37 статей (статьи 1–19, 21–25, 24¹ и "
            "26–37) в 6 главах. Статья 20 в исходном файле отсутствует: после "
            "статьи 19 нумерация продолжается статьёй 21."
        ),
        "content_gaps": ["Статья 20 отсутствует в исходном файле"],
    },
]

EXPECTED_ARTICLE_COUNTS = {"o-sudah": 74, "o-vss": 37}


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest().upper()


def _upsert_law(session: Session, definition: dict, source_path: Path, sha: str) -> Law:
    law = session.scalar(select(Law).where(Law.slug == definition["slug"]))
    values = {
        **definition,
        "source_sha256": sha,
        "source_file": definition["source_file"],
    }
    if law is None:
        law = Law(**values)
        session.add(law)
        session.flush()
        return law
    for key, value in values.items():
        setattr(law, key, value)
    session.flush()
    return law


def _sync_articles(
    session: Session, law: Law, parsed: list[ParsedChapter], source_label: str
) -> dict:
    existing_chapters = {
        ch.order_index: ch
        for ch in session.scalars(select(Chapter).where(Chapter.law_id == law.id))
    }
    existing_articles = {
        art.article_number: art
        for art in session.scalars(select(Article).where(Article.law_id == law.id))
    }
    seen_numbers: set[str] = set()
    created = updated = versions_added = 0

    for p_ch in parsed:
        chapter = existing_chapters.get(p_ch.order_index)
        if chapter is None:
            chapter = Chapter(
                law_id=law.id,
                number=p_ch.number,
                title=p_ch.title,
                order_index=p_ch.order_index,
                is_appendix=False,
            )
            session.add(chapter)
            session.flush()
        else:
            chapter.number = p_ch.number
            chapter.title = p_ch.title
            chapter.is_appendix = False
        for p_art in p_ch.articles:
            seen_numbers.add(p_art.number)
            art = existing_articles.get(p_art.number)
            if art is None:
                art = Article(
                    law_id=law.id,
                    chapter_id=chapter.id,
                    article_number=p_art.number,
                    title=p_art.title,
                    text=p_art.text,
                    order_index=p_art.order_index,
                    source_file=source_label,
                    source_note=law.source_note,
                    revision_date=None,
                )
                session.add(art)
                session.flush()
                session.add(
                    ArticleVersion(
                        article_id=art.id,
                        version_no=1,
                        text=p_art.text,
                        title=p_art.title,
                        source_file=source_label,
                        source_note=law.source_note,
                        revision_date=None,
                        is_current=True,
                    )
                )
                created += 1
                versions_added += 1
            else:
                changed = (
                    art.title != p_art.title
                    or art.text != p_art.text
                    or art.chapter_id != chapter.id
                    or art.order_index != p_art.order_index
                )
                art.chapter_id = chapter.id
                art.title = p_art.title
                art.text = p_art.text
                art.order_index = p_art.order_index
                art.source_file = source_label
                art.source_note = law.source_note
                if changed:
                    updated += 1
                    versions = list(
                        session.scalars(
                            select(ArticleVersion)
                            .where(ArticleVersion.article_id == art.id)
                            .order_by(ArticleVersion.version_no)
                        )
                    )
                    latest = versions[-1] if versions else None
                    # A new version is recorded only when the imported source
                    # text differs from the latest stored snapshot. If only the
                    # article row drifted (e.g. was edited manually), it is
                    # simply restored to the source text.
                    if (
                        latest is None
                        or latest.text != p_art.text
                        or latest.title != p_art.title
                        or latest.source_file != source_label
                    ):
                        for version in versions:
                            version.is_current = False
                        next_no = (latest.version_no + 1) if latest else 1
                        session.add(
                            ArticleVersion(
                                article_id=art.id,
                                version_no=next_no,
                                text=p_art.text,
                                title=p_art.title,
                                source_file=source_label,
                                source_note=law.source_note,
                                revision_date=None,
                                is_current=True,
                            )
                        )
                        versions_added += 1
        session.flush()

    # Remove chapters that disappeared from the source (only if now empty).
    for order_index, chapter in existing_chapters.items():
        if order_index > len(parsed):
            remaining = session.scalar(
                select(func.count(Article.id)).where(Article.chapter_id == chapter.id)
            )
            if not remaining:
                session.delete(chapter)
    session.flush()

    return {
        "chapters": len(parsed),
        "articles": len(seen_numbers),
        "articles_created": created,
        "articles_updated": updated,
        "versions_added": versions_added,
    }


def _build_quote(article_text: str, quote_start: str, quote_end: str | None, code: str) -> str:
    start = article_text.find(quote_start)
    if start == -1:
        raise ImportValidationError(
            f"Вопрос {code}: начало цитаты не найдено в тексте статьи: {quote_start!r}"
        )
    if not quote_end:
        return quote_start
    end = article_text.find(quote_end, start + len(quote_start))
    if end == -1:
        raise ImportValidationError(
            f"Вопрос {code}: конец цитаты не найден после начала: {quote_end!r}"
        )
    quote = article_text[start : end + len(quote_end)]
    if quote not in article_text:
        raise ImportValidationError(f"Вопрос {code}: цитата не является точной подстрокой")
    return quote


# A question must test the content of a norm, not knowledge of its address:
# article / chapter / part / clause numbers are not allowed in prompts or options.
ARTICLE_REF_RE = re.compile(
    r"(?i)(?:\bстать[яиею]|\bст\.|\bглав[аеы]|\bчаст[ьией]|\bпункт[а-я]*|№)\s*\d"
)
FORBIDDEN_OPTION_PHRASES = (
    "все ответы правильные",
    "все перечисленное верно",
    "нет правильного ответа",
    "ни один из вариантов",
)
REQUIRED_OPTION_COUNT = 4


def _validate_question_seed(seed: dict, code: str) -> list[dict]:
    """Validate the structure of one question seed and return its options."""
    if seed.get("type") != "single":
        raise ImportValidationError(
            f"Вопрос {code}: игра поддерживает только тип single (один верный вариант)"
        )
    options = list(seed.get("options") or [])
    if len(options) != REQUIRED_OPTION_COUNT:
        raise ImportValidationError(
            f"Вопрос {code}: должно быть ровно {REQUIRED_OPTION_COUNT} варианта ответа, "
            f"а не {len(options)}"
        )
    texts = [str(o.get("text", "")).strip() for o in options]
    if any(not text for text in texts):
        raise ImportValidationError(f"Вопрос {code}: пустой текст варианта ответа")
    if len(set(texts)) != len(texts):
        raise ImportValidationError(f"Вопрос {code}: варианты ответа повторяются")
    correct_count = sum(1 for o in options if o.get("correct"))
    if correct_count != 1:
        raise ImportValidationError(
            f"Вопрос {code}: должен быть ровно один верный вариант (найдено {correct_count})"
        )
    for option, text in zip(options, texts):
        lowered = text.lower()
        for phrase in FORBIDDEN_OPTION_PHRASES:
            if phrase in lowered:
                raise ImportValidationError(
                    f"Вопрос {code}: недопустимая формулировка варианта {text!r}"
                )
        if not option.get("correct") and not str(option.get("feedback", "")).strip():
            raise ImportValidationError(
                f"Вопрос {code}: для неверного варианта {text!r} не указано объяснение"
            )
    difficulty = str(seed.get("difficulty", "")).strip()
    if difficulty not in DIFFICULTIES:
        raise ImportValidationError(
            f"Вопрос {code}: уровень сложности должен быть одним из {DIFFICULTIES}, "
            f"а не {difficulty!r}"
        )
    kind = str(seed.get("kind", "")).strip()
    if kind not in KINDS:
        raise ImportValidationError(
            f"Вопрос {code}: тип задания должен быть одним из {KINDS}, а не {kind!r}"
        )
    prompt = str(seed.get("prompt", "")).strip()
    if len(prompt) < 15:
        raise ImportValidationError(f"Вопрос {code}: слишком короткая формулировка вопроса")
    if ARTICLE_REF_RE.search(prompt):
        raise ImportValidationError(
            f"Вопрос {code}: номер статьи/главы/части не должен упоминаться в вопросе"
        )
    for text in texts:
        if ARTICLE_REF_RE.search(text):
            raise ImportValidationError(
                f"Вопрос {code}: номер статьи/главы/части не должен упоминаться в вариантах"
            )
    if not str(seed.get("explanation", "")).strip():
        raise ImportValidationError(f"Вопрос {code}: отсутствует объяснение")
    return options


def _sync_questions(session: Session, law: Law, seeds: list[dict]) -> dict:
    articles = {
        art.article_number: art
        for art in session.scalars(select(Article).where(Article.law_id == law.id))
    }
    created = updated = 0
    seed_codes: set[str] = set()
    for order_index, seed in enumerate(seeds, start=1):
        code = seed["code"]
        if code in seed_codes:
            raise ImportValidationError(f"Вопрос {code}: код вопроса повторяется")
        seed_codes.add(code)
        article = articles.get(seed["article_number"])
        if article is None:
            raise ImportValidationError(
                f"Вопрос {code}: статья {seed['article_number']} не найдена в законе {law.slug}"
            )
        options = _validate_question_seed(seed, code)
        quote = _build_quote(article.text, seed["quote_start"], seed.get("quote_end"), code)
        question = session.scalar(select(Question).where(Question.code == code))
        if question is None:
            question = Question(code=code)
            session.add(question)
            created += 1
        else:
            updated += 1
        question.law_id = law.id
        question.article_id = article.id
        question.prompt = seed["prompt"].strip()
        question.explanation = seed["explanation"].strip()
        question.question_type = "single"
        question.topic = seed.get("topic") or "Понимание содержания"
        question.difficulty = str(seed.get("difficulty") or "medium")
        question.kind = str(seed.get("kind") or "standard")
        question.source_quote = quote
        question.order_index = order_index
        question.is_active = True
        session.flush()

        existing_options = list(
            session.scalars(
                select(QuestionOption)
                .where(QuestionOption.question_id == question.id)
                .order_by(QuestionOption.order_index)
            )
        )
        for idx, option in enumerate(options):
            text = option["text"].strip()
            is_correct = bool(option["correct"])
            feedback = str(option.get("feedback", "")).strip() or None
            if idx < len(existing_options):
                opt = existing_options[idx]
                opt.text = text
                opt.is_correct = is_correct
                opt.feedback = feedback
                opt.order_index = idx
            else:
                session.add(
                    QuestionOption(
                        question_id=question.id,
                        text=text,
                        is_correct=is_correct,
                        feedback=feedback,
                        order_index=idx,
                    )
                )
        for extra in existing_options[len(options) :]:
            session.delete(extra)
        session.flush()

    # Questions that are no longer part of the bank must not be served by the
    # game. Unused rows are deleted; rows referenced by stored answers are
    # deactivated so that history stays intact.
    deleted = deactivated = 0
    stale_questions = list(
        session.scalars(
            select(Question)
            .options(selectinload(Question.options))
            .where(Question.law_id == law.id, Question.code.notin_(seed_codes))
        )
    )
    for stale in stale_questions:
        has_answers = (
            session.scalar(
                select(func.count(TestAnswer.id)).where(TestAnswer.question_id == stale.id)
            )
            or 0
        ) > 0
        if has_answers:
            stale.is_active = False
            deactivated += 1
        else:
            session.delete(stale)
            deleted += 1
    session.flush()
    return {
        "created": created,
        "updated": updated,
        "deleted": deleted,
        "deactivated": deactivated,
    }


def import_laws(session: Session, extracted_dir: Path | None = None) -> dict:
    """Import (or refresh) both laws and the quiz bank in a single transaction."""
    extracted = Path(extracted_dir) if extracted_dir else config.EXTRACTED_DIR
    report: dict = {
        "laws": [],
        "questions": {"created": 0, "updated": 0, "deleted": 0, "deactivated": 0},
        "warnings": [],
    }

    for definition in LAW_DEFINITIONS:
        slug = definition["slug"]
        source_path = extracted / Path(definition["source_file"]).name
        if not source_path.exists():
            raise ImportValidationError(f"Исходный файл не найден: {source_path}")
        sha = _sha256(source_path)
        expected = config.SOURCE_FILES.get(slug, {}).get("sha256")
        hash_match = bool(expected and sha == expected.upper())
        if not hash_match:
            report["warnings"].append(
                f"{definition['source_file']}: SHA-256 отличается от зафиксированного "
                f"в config.py (получено {sha})."
            )
        if slug == "o-sudah":
            parsed = parse_doc1(source_path)
        elif slug == "o-vss":
            parsed = parse_doc2(source_path)
        else:  # pragma: no cover - defensive
            raise ImportValidationError(f"Неизвестный закон: {slug}")
        article_total = sum(len(ch.articles) for ch in parsed)
        if article_total == 0:
            raise ImportValidationError(f"Не удалось извлечь статьи из {source_path}")
        if article_total != EXPECTED_ARTICLE_COUNTS[slug]:
            report["warnings"].append(
                f"{slug}: извлечено {article_total} статей вместо ожидаемых "
                f"{EXPECTED_ARTICLE_COUNTS[slug]}."
            )
        for ch in parsed:
            for art in ch.articles:
                if not art.title or not art.text:
                    raise ImportValidationError(
                        f"{slug}: статья {art.number} имеет пустой заголовок или текст"
                    )

        law = _upsert_law(session, definition, source_path, sha)
        stats = _sync_articles(session, law, parsed, Path(definition["source_file"]).name)
        q_stats = _sync_questions(session, law, QUESTION_SEEDS.get(slug, []))
        report["questions"]["created"] += q_stats["created"]
        report["questions"]["updated"] += q_stats["updated"]
        report["questions"]["deleted"] += q_stats["deleted"]
        report["questions"]["deactivated"] += q_stats["deactivated"]
        report["laws"].append(
            {
                "slug": slug,
                "law_id": law.id,
                "hash_match": hash_match,
                "sha256": sha,
                **stats,
            }
        )

    session.commit()
    return report


def rebuild_database(db_path: Path | None = None, extracted_dir: Path | None = None) -> dict:
    """Create a fresh database, import both laws and return the report.

    With an explicit ``db_path`` (local dev/tests) a SQLite file is rebuilt.
    Without it, a remote ``DATABASE_URL`` (production PostgreSQL) is rebuilt
    by dropping and recreating the application tables.
    """
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    from ..database import Base

    remote_url = config.get_database_url()
    if db_path is None and remote_url:
        engine = create_engine(remote_url, pool_pre_ping=True, future=True)
        Base.metadata.drop_all(engine)
        Base.metadata.create_all(engine)
        LocalSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
        with LocalSession() as session:
            report = import_laws(session, extracted_dir)
        engine.dispose()
        report["db_path"] = "remote (DATABASE_URL)"
        return report

    target = Path(db_path) if db_path else config.DEFAULT_DB_PATH
    target.parent.mkdir(parents=True, exist_ok=True)
    for suffix in ("", "-wal", "-shm"):
        candidate = Path(str(target) + suffix)
        if candidate.exists():
            candidate.unlink()
    engine = create_engine(
        f"sqlite:///{target.as_posix()}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    Base.metadata.create_all(engine)
    LocalSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    with LocalSession() as session:
        report = import_laws(session, extracted_dir)
    engine.dispose()
    return report
