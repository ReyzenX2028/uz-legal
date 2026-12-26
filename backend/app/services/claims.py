"""Rule-based verification of legal statements against the two imported laws.

For every law the statement receives one of three statuses:

* ``supported``    — the best-aligned provision contains every content word of
                     the statement, matches its word order, numbers, negation
                     polarity and starts with the same subject;
* ``contradicted`` — strong lexical alignment plus an explicit divergence:
                     opposite negation, a conflicting number, or an antonym;
* ``insufficient`` — everything else. A nearby provision may be shown as
                     "ближайшее положение", but it is never presented as proof
                     or refutation.

The procedure is deliberately conservative: it performs lexical matching, not
logical inference, and this limitation is stated to the user.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import config
from ..models import Law
from . import (
    STOPWORDS,
    literal_bigrams,
    literal_content_roots,
    normalize,
    raw_tokens,
    root_key,
    stem_word,
    text_bigrams,
    unique_roots,
    unique_stems,
)
from .assistant import INSUFFICIENT_PHRASE, EvidenceUnit, rank_evidence
from .search import IndexedDoc, SearchIndex, build_index, log_history

# Thresholds (tuned on the imported corpus, see backend/tests/test_claims.py).
CONTRADICT_MIN_REL = 0.55        # IDF-weighted share of claim roots in the window
CONTRADICT_MIN_COVERAGE = 0.62   # plain share of claim roots in the window
CONTRADICT_MIN_PHRASE = 0.50     # share of literal word bigrams of the claim
ANTONYM_MIN_PHRASE = 0.50        # the context around an antonym must be aligned
ANTONYM_SCAN_DOCS = 5            # provisions checked for an antonym signal
SUPPORT_MIN_REL = 0.72           # stricter gates for a "supported" verdict
SUPPORT_MIN_COVERAGE = 0.72
SUPPORT_MIN_PHRASE = 0.55
FIRST_ROOT_GUARD = 3             # the subject of the claim must open the norm
PARTIAL_MIN_COVERAGE = 0.25      # show a nearest provision from this level up

_NUMBER_TOKEN_RE = re.compile(r"\d+\s*/\s*\d+|[a-zа-я0-9]+")
# Roots of measurement units: equal after a number does not mean the same
# quantity ("семьдесят лет" vs "до пяти лет").
_TIME_UNIT_PREFIXES = ("год", "лет", "дне", "дн", "месяц", "недел", "час")

# ------------------------------------------------------------------- numerals
CARDINALS: dict[str, int] = {
    "ноль": 0, "нуля": 0,
    "один": 1, "одна": 1, "одно": 1, "одного": 1, "одной": 1, "одному": 1,
    "одну": 1, "одним": 1,
    "два": 2, "две": 2, "двух": 2, "двум": 2, "двумя": 2,
    "три": 3, "трех": 3, "трем": 3, "тремя": 3,
    "четыре": 4, "четырех": 4, "четырем": 4, "четырьмя": 4,
    "пять": 5, "пяти": 5, "пятью": 5,
    "шесть": 6, "шести": 6, "шестью": 6,
    "семь": 7, "семи": 7, "семью": 7,
    "восемь": 8, "восьми": 8, "восемью": 8, "восьмью": 8,
    "девять": 9, "девяти": 9, "девятью": 9,
    "десять": 10, "десяти": 10, "десятью": 10,
    "одиннадцать": 11, "одиннадцати": 11,
    "двенадцать": 12, "двенадцати": 12,
    "тринадцать": 13, "тринадцати": 13,
    "четырнадцать": 14, "четырнадцати": 14,
    "пятнадцать": 15, "пятнадцати": 15,
    "шестнадцать": 16, "шестнадцати": 16,
    "семнадцать": 17, "семнадцати": 17,
    "восемнадцать": 18, "восемнадцати": 18,
    "девятнадцать": 19, "девятнадцати": 19,
    "двадцать": 20, "двадцати": 20, "двадцатью": 20,
    "тридцать": 30, "тридцати": 30,
    "сорок": 40, "сорока": 40,
    "пятьдесят": 50, "пятидесяти": 50,
    "шестьдесят": 60, "шестидесяти": 60,
    "семьдесят": 70, "семидесяти": 70,
    "восемьдесят": 80, "восьмидесяти": 80,
    "девяносто": 90, "девяноста": 90,
    "сто": 100, "ста": 100,
    "двести": 200, "двухсот": 200,
    "триста": 300, "трехсот": 300,
    "четыреста": 400, "четырехсот": 400,
    "пятьсот": 500, "пятисот": 500,
}

FRACTIONS: dict[str, float] = {
    "половина": 0.5, "половины": 0.5, "половине": 0.5, "половину": 0.5,
    "половиной": 0.5,
    "треть": 1 / 3, "трети": 1 / 3, "третью": 1 / 3,
    "третей": 1 / 3, "третям": 1 / 3, "третями": 1 / 3,
    "четверть": 0.25, "четверти": 0.25, "четвертей": 0.25, "четвертям": 0.25,
}

# Human-readable labels for the rounded fraction values.
_FRACTION_LABELS: tuple[tuple[float, str], ...] = (
    (0.6667, "2/3"),
    (0.3333, "1/3"),
    (0.5, "1/2"),
    (0.25, "1/4"),
    (0.75, "3/4"),
)

_ONE_FORMS = {"один", "одна", "одно", "одного", "одной", "одному", "одну", "одним"}
_DEMONSTRATIVES = {"то", "тот", "та", "те"}
_NOISE_TOKENS = STOPWORDS | set(CARDINALS) | set(FRACTIONS)


def _same_value(left: float, right: float) -> bool:
    return abs(left - right) < 1e-3


def _fmt_number(value: float) -> str:
    for fraction, label in _FRACTION_LABELS:
        if _same_value(value, fraction):
            return label
    if abs(value - round(value)) < 1e-9:
        return str(int(round(value)))
    return f"{value:.4f}".rstrip("0").rstrip(".")


def _plain_root(token: str) -> str | None:
    """Root of one raw token without query expansion, or ``None`` for noise."""
    if token in _NOISE_TOKENS or len(token) < 2 or token.isdigit():
        return None
    if re.search(r"[а-я]", token):
        return root_key(stem_word(token))
    return None


@dataclass(frozen=True)
class NumberMention:
    value: float
    start: int                 # token index of the first numeral token
    end: int                   # token index after the last numeral token
    prev: tuple[str, ...]      # up to two content roots before, in text order
    next: tuple[str, ...]      # up to two content roots after, in text order


def number_mentions(text: str) -> list[NumberMention]:
    """Extract cardinal numbers, digits and simple fractions with context.

    Context is the nearest content roots to the left/right of the numeral
    (two on each side at most), used to tell which of several numbers of a norm
    corresponds to the number stated in the claim.
    """
    tokens = _NUMBER_TOKEN_RE.findall(normalize(text))
    n = len(tokens)
    roots: list[str | None] = [_plain_root(t) for t in tokens]
    spans: list[tuple[int, int, float]] = []
    i = 0
    while i < n:
        tok = tokens[i]
        # "одно и то же" / "один и тот же" is not a quantity.
        if (
            tok in _ONE_FORMS
            and i + 3 < n
            and tokens[i + 1] == "и"
            and tokens[i + 2] in _DEMONSTRATIVES
            and tokens[i + 3] == "же"
        ):
            i += 1
            continue
        slash = re.fullmatch(r"(\d+)\s*/\s*(\d+)", tok)
        if slash and int(slash.group(2)) != 0:
            spans.append(
                (i, i + 1, round(int(slash.group(1)) / int(slash.group(2)), 4))
            )
            i += 1
            continue
        if tok.isdigit():
            spans.append((i, i + 1, float(int(tok))))
            i += 1
            continue
        if tok in FRACTIONS:
            spans.append((i, i + 1, round(FRACTIONS[tok], 4)))
            i += 1
            continue
        if tok in CARDINALS:
            value = CARDINALS[tok]
            consumed = 1
            # compound numerals: "двадцать один", "двадцати одного"
            if (
                20 <= value <= 90
                and value % 10 == 0
                and i + 1 < n
                and tokens[i + 1] in CARDINALS
                and 1 <= CARDINALS[tokens[i + 1]] <= 9
            ):
                value += CARDINALS[tokens[i + 1]]
                consumed = 2
            # fractions: "двух третей", "три четверти"
            if (
                value < 10
                and i + consumed < n
                and tokens[i + consumed] in FRACTIONS
            ):
                spans.append(
                    (i, i + consumed + 1, round(value * FRACTIONS[tokens[i + consumed]], 4))
                )
                i += consumed + 1
                continue
            spans.append((i, i + consumed, float(value)))
            i += consumed
            continue
        i += 1

    def left_roots(start: int) -> tuple[str, ...]:
        found: list[str] = []
        k = start - 1
        while k >= 0 and len(found) < 2:
            root = roots[k]
            if root is not None:
                found.append(root)
            k -= 1
        return tuple(reversed(found))

    def right_roots(end: int) -> tuple[str, ...]:
        found: list[str] = []
        k = end
        while k < n and len(found) < 2:
            root = roots[k]
            if root is not None:
                found.append(root)
            k += 1
        return tuple(found)

    mentions = [
        NumberMention(
            value=value,
            start=start,
            end=end,
            prev=left_roots(start),
            next=right_roots(end),
        )
        for start, end, value in spans
    ]
    return mentions


def _context_matches(claim: NumberMention, norm: NumberMention) -> bool:
    """True when the number in the claim stands in the same lexical context."""
    if not claim.prev or not norm.prev:
        return False
    if claim.prev[-1] != norm.prev[-1]:
        return False
    if claim.next and norm.next and claim.next[0] != norm.next[0]:
        return False
    return True


@dataclass
class NumbersCheck:
    verdict: str          # "ok" | "mismatch" | "unconfirmed"
    reason: str = ""


def check_numbers(
    claim_mentions: list[NumberMention], unit_mentions: list[NumberMention]
) -> NumbersCheck:
    """Compare numbers of the claim with numbers of the matched provision."""
    if not claim_mentions:
        return NumbersCheck("ok")
    claim_values = {m.value for m in claim_mentions}
    unit_values = {m.value for m in unit_mentions}
    if not unit_mentions:
        return NumbersCheck(
            "unconfirmed",
            "в найденном фрагменте нормы нет числовых значений, которые можно "
            "сопоставить с числом из утверждения",
        )

    # 1. The same lexical context in the norm carries a different number.
    for cm in claim_mentions:
        matching = [um for um in unit_mentions if _context_matches(cm, um)]
        if not matching:
            continue
        if any(_same_value(cm.value, um.value) for um in matching):
            continue
        other = sorted({um.value for um in matching})
        return NumbersCheck(
            "mismatch",
            "по контексту утверждения норма указывает иное числовое значение: "
            f"в утверждении — {_fmt_number(cm.value)}, в тексте закона — "
            + ", ".join(_fmt_number(v) for v in other),
        )

    # 2. The claim's number is absent from the norm, and the norm counts the
    #    very same object right after its number ("15 человек" vs "21 человека").
    for cm in claim_mentions:
        if any(_same_value(cm.value, uv) for uv in unit_values):
            continue
        for um in unit_mentions:
            if (
                cm.next
                and um.next
                and cm.next[0] == um.next[0]
                and not cm.next[0].startswith(_TIME_UNIT_PREFIXES)
            ):
                return NumbersCheck(
                    "mismatch",
                    "числовые значения не совпадают: в утверждении — "
                    f"{_fmt_number(cm.value)}, в тексте статьи — {_fmt_number(um.value)} "
                    "(речь идёт об одном и том же предмете счёта)",
                )

    # 3. A number of the claim cannot be matched at all.
    extra = sorted(
        v for v in claim_values if not any(_same_value(v, uv) for uv in unit_values)
    )
    if extra:
        return NumbersCheck(
            "unconfirmed",
            "числовое значение "
            + ", ".join(_fmt_number(v) for v in extra)
            + " не удалось однозначно сопоставить с текстом нормы (в норме — "
            + ", ".join(_fmt_number(v) for v in sorted(unit_values))
            + ")",
        )

    # 4. The number formally occurs in a norm with several different numbers,
    #    but its context cannot be confirmed.
    if len(unit_values) > 1:
        for cm in claim_mentions:
            matching = [
                um for um in unit_mentions if _same_value(cm.value, um.value)
            ]
            if any(_context_matches(cm, um) for um in matching):
                continue
            return NumbersCheck(
                "unconfirmed",
                f"число {_fmt_number(cm.value)} встречается в норме, но в ней есть и "
                "другие числовые значения, поэтому однозначно сопоставить его по "
                "контексту нельзя",
            )
    return NumbersCheck("ok")


# ------------------------------------------------------------------- negation
NEGATION_TOKENS = {"не", "нет", "нельзя"}
NEGATION_PREFIXES = ("запрещ", "недопуст", "невозмож", "никт", "ничто", "никак")


def has_negation(text: str) -> bool:
    for token in raw_tokens(text):
        if token in NEGATION_TOKENS or token.startswith(NEGATION_PREFIXES):
            return True
    return False


# Stem pairs that express opposite meanings in this corpus.
ANTONYM_PAIRS: list[tuple[str, str]] = [
    ("открыт", "закрыт"),
    ("постоя", "обществен"),
    ("гласност", "тайн"),
    ("большинств", "единогласн"),
]


def _antonym_signal(claim: "_ClaimData", unit: EvidenceUnit) -> str | None:
    """Detect an antonym only when the rest of the claim is aligned with the norm.

    The antonym word itself is absent from the norm by definition, so it is
    excluded from the coverage check; the surrounding words of the claim must
    all occur in the window, and their word order must be close enough.
    """
    if unit.phrase_cov < ANTONYM_MIN_PHRASE:
        return None
    unit_stems = set(unique_stems(unit.quote))
    quote_roots = set(literal_content_roots(unit.quote))
    for left, right in ANTONYM_PAIRS:
        claim_left = any(s.startswith(left) for s in claim.stems)
        claim_right = any(s.startswith(right) for s in claim.stems)
        unit_left = any(s.startswith(left) for s in unit_stems)
        unit_right = any(s.startswith(right) for s in unit_stems)
        claim_prefix = unit_prefix = ""
        if claim_left and not claim_right and unit_right and not unit_left:
            claim_prefix, unit_prefix = left, right
        elif claim_right and not claim_left and unit_left and not unit_right:
            claim_prefix, unit_prefix = right, left
        else:
            continue
        excluded = root_key(claim_prefix)
        context_roots = [r for r in claim.content_roots if r != excluded]
        if len(context_roots) < 2:
            continue
        if not all(r in quote_roots for r in context_roots):
            continue
        return (
            f"в утверждении используется понятие «{claim_prefix}…», а в тексте статьи — "
            f"противоположное «{unit_prefix}…»"
        )
    return None


# ------------------------------------------------------------- claim analysis
@dataclass
class _ClaimData:
    text: str
    roots: list[str]                 # with query expansion (for retrieval)
    literal_bigrams: set[tuple[str, str]]
    content_bigrams: set[tuple[str, str]]
    content_roots: list[str]         # unique literal content roots, no expansion
    mentions: list[NumberMention]
    stems: set[str]


def _analyze(claim: str) -> _ClaimData:
    return _ClaimData(
        text=claim,
        roots=unique_roots(claim),
        literal_bigrams=literal_bigrams(claim),
        content_bigrams=text_bigrams(claim),
        content_roots=literal_content_roots(claim),
        mentions=number_mentions(claim),
        stems=set(unique_stems(claim)),
    )


def _base_result(law: Law) -> dict:
    return {
        "law_id": law.id,
        "law_slug": law.slug,
        "law_title": law.title,
        "law_short_title": law.short_title,
        "law_number": law.law_number,
        "status": "insufficient",
        "reasoning": "",
        "reference": None,
    }


def _make_reference(doc: IndexedDoc, unit: EvidenceUnit) -> dict:
    return {
        "article_id": doc.article_id,
        "article_number": doc.article_number,
        "article_title": doc.article_title,
        "chapter_title": doc.chapter_title,
        "quote": unit.quote,
    }


def _label(law: Law, doc: IndexedDoc) -> str:
    return (
        f"статья {doc.article_number} «{doc.article_title}» закона "
        f"«{law.short_title}» ({law.law_number})"
    )


def _contradicted(
    base: dict, law: Law, doc: IndexedDoc, unit: EvidenceUnit, signal: str
) -> dict:
    base["status"] = "contradicted"
    base["reference"] = _make_reference(doc, unit)
    base["reasoning"] = (
        f"Утверждение противоречит тексту ({_label(law, doc)}): {signal}. "
        f"Текст нормы: «{unit.quote}»"
    )
    return base


def _support_failure(claim: _ClaimData, unit: EvidenceUnit) -> str | None:
    """Return why the provision does not strictly confirm the claim, or None."""
    quote = unit.quote
    quote_content = literal_content_roots(quote)
    quote_set = set(quote_content)
    missing = [r for r in claim.content_roots if r not in quote_set]
    if missing:
        return "в подобранном фрагменте нормы присутствуют не все значимые слова утверждения"
    if unit.coverage < SUPPORT_MIN_COVERAGE or unit.idf_rel < SUPPORT_MIN_REL:
        return "лексическое совпадение с нормой недостаточно полное"
    if unit.phrase_cov < SUPPORT_MIN_PHRASE:
        return "порядок и сочетание слов в утверждении существенно отличаются от текста нормы"
    if has_negation(claim.text) != has_negation(quote):
        return "отрицание в утверждении не совпадает с формулировкой нормы"
    if claim.content_roots and claim.content_roots[0] not in quote_content[:FIRST_ROOT_GUARD]:
        return "начало утверждения не соответствует началу найденного положения нормы"
    numbers = check_numbers(claim.mentions, number_mentions(quote))
    if numbers.verdict != "ok":
        return numbers.reason or "числовые значения требуют дополнительной проверки"
    return None


def _check_law(law: Law, claim: _ClaimData, index: SearchIndex) -> dict:
    base = _base_result(law)
    ranked_all = rank_evidence(
        index, claim.roots, claim.literal_bigrams, claim.content_bigrams
    )
    ranked = [item for item in ranked_all if item["doc"].law_id == law.id]
    if not ranked:
        base["reasoning"] = (
            f"В законе «{law.short_title}» ({law.law_number}) не найдено статьи, "
            "содержащей ключевые слова утверждения."
        )
        return base

    top = ranked[0]
    doc: IndexedDoc = top["doc"]
    unit: EvidenceUnit = top["unit"]

    # 1a. Numbers: conflicting value in the same context, or the same counted
    #     object with a different number.
    base_aligned = (
        unit.idf_rel >= CONTRADICT_MIN_REL
        and unit.coverage >= CONTRADICT_MIN_COVERAGE
    )
    if base_aligned and claim.mentions:
        numbers = check_numbers(claim.mentions, number_mentions(unit.quote))
        if numbers.verdict == "mismatch":
            return _contradicted(base, law, doc, unit, numbers.reason)

    # 1b. Opposite negation polarity of a well-aligned provision.
    if base_aligned and unit.phrase_cov >= CONTRADICT_MIN_PHRASE:
        claim_neg = has_negation(claim.text)
        unit_neg = has_negation(unit.quote)
        if claim_neg != unit_neg:
            if claim_neg:
                signal = (
                    "в утверждении есть отрицание, которого нет в тексте закона: норма "
                    "сформулирована утвердительно"
                )
            else:
                signal = (
                    "в утверждении отсутствует отрицание, которое есть в тексте закона: "
                    "норма содержит запрет или отрицание"
                )
            return _contradicted(base, law, doc, unit, signal)

    # 1c. Antonyms: the antonym word is absent from the norm, so look through
    #     the closest provisions of this law for one with aligned context.
    for item in ranked[:ANTONYM_SCAN_DOCS]:
        other_doc: IndexedDoc = item["doc"]
        other_unit: EvidenceUnit = item["unit"]
        signal = _antonym_signal(claim, other_unit)
        if signal:
            return _contradicted(base, law, other_doc, other_unit, signal)

    # 2. Confirmation only with strict lexical alignment.
    failure = _support_failure(claim, unit)
    if failure is None:
        base["status"] = "supported"
        base["reference"] = _make_reference(doc, unit)
        base["reasoning"] = (
            f"Текст ({_label(law, doc)}) содержит положение, совпадающее с утверждением: "
            f"«{unit.quote}». Значимые слова, порядок слов, числовые значения и "
            "отрицания не противоречат утверждению."
        )
        return base

    # 3. Insufficient evidence: optionally show the nearest provision.
    if unit.coverage >= PARTIAL_MIN_COVERAGE:
        base["reference"] = _make_reference(doc, unit)
        base["reasoning"] = (
            f"Найдено лишь частичное совпадение с текстом ({_label(law, doc)}): "
            f"«{unit.quote}». {failure}. Лексического совпадения недостаточно для "
            "вывода о подтверждении или опровержении утверждения."
        )
    else:
        base["reasoning"] = (
            f"В законе «{law.short_title}» ({law.law_number}) не найдено положения, "
            "достаточно близкого к утверждению."
        )
    return base


def _summary(results: list[dict], overall: str) -> str:
    if overall == "insufficient":
        return INSUFFICIENT_PHRASE
    parts = []
    for res in results:
        if res["status"] == overall:
            label = f"«{res['law_short_title']}» ({res['law_number']})"
            if res["reference"]:
                label += f", статья {res['reference']['article_number']}"
            parts.append(label)
    if overall == "contradicted":
        return "Утверждение противоречит тексту: " + "; ".join(parts) + "."
    return "Утверждение подтверждается текстом: " + "; ".join(parts) + "."


def check_claim(db: Session, claim: str) -> dict:
    cleaned = re.sub(r"\s+", " ", claim or "").strip()
    laws = list(db.scalars(select(Law).order_by(Law.order_index)))
    data = _analyze(cleaned)
    letters = len(re.findall(r"[А-Яа-яЁёA-Za-z]", cleaned))
    if not data.roots or letters < 2:
        results = []
        for law in laws:
            base = _base_result(law)
            base["reasoning"] = (
                "В утверждении недостаточно значимых слов для сопоставления с текстом закона."
            )
            results.append(base)
        overall = "insufficient"
    else:
        index = build_index(db)
        results = [_check_law(law, data, index) for law in laws]
        statuses = {r["status"] for r in results}
        if "contradicted" in statuses:
            overall = "contradicted"
        elif "supported" in statuses:
            overall = "supported"
        else:
            overall = "insufficient"

    decisive = sum(1 for r in results if r["status"] != "insufficient")
    log_history(db, cleaned, "claim", None, decisive)
    return {
        "claim": cleaned,
        "overall_status": overall,
        "summary": _summary(results, overall),
        "results": results,
        "disclaimer": config.DISCLAIMER,
    }
