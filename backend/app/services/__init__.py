"""Text normalisation, tokenisation, stemming and query expansion helpers."""
from __future__ import annotations

import re

import snowballstemmer

_STEMMER = snowballstemmer.stemmer("russian")
_WORD_RE = re.compile(r"[a-zа-я0-9]+")

# Russian function words and generic words that appear in almost any question
# and therefore carry no discriminative meaning for retrieval.
STOPWORDS = set(
    """
    и в во не что он на я с со как а то все она так его но да ты к у же вы за бы по
    только ее мне было вот от меня еще нет о из ему теперь когда даже ну вдруг ли
    если уже или ни быть был него до вас нибудь опять уж вам ведь там потом себя
    ничего ей может они тут где есть надо ней для мы тебя их чем была сам чтоб без
    будто чего раз тоже себе под будет ж тогда кто этот того потому этого какой
    совсем ним здесь этом один почти мой тем чтобы нее сейчас были куда зачем всех
    никогда можно при наконец два об другой хоть после над больше тот через эти нас
    про всего них какая много разве три эту моя впрочем хорошо свою этой перед иногда
    лучше чуть том нельзя такой им более всегда конечно всю между это чтобы всё её
    которые который какое какие каких такое такая также либо чей чья чье чьи откуда
    почему сколько насколько согласно настоящий настоящего настоящем настоящим
    настоящая настоящее данные данный данная данное закона закон законе законом
    законы законов законам законами статья статьи статье статью статей статьям
    статьями республика республики республике республику республикой узбекистан
    узбекистана узбекистане вопрос вопросы пожалуйста скажите подскажите расскажите
    опишите объясните перечислите назовите кто кого кому кем каков какова каково
    каковы какой какая какое какие каким какими каких каком какую какою
    чему чем скольких скольким сколькими сколько скоко предусмотрен
    предусмотрена предусмотрено предусмотрены относится относятся отнести
    касается касаются руз
    """.split()
)

# Small Russian domain thesaurus used only for query expansion (never for
# generating text). Keys are lower-case surface forms.
RU_SYNONYMS: dict[str, tuple[str, ...]] = {
    "гарантия": ("обеспечение",),
    "гарантии": ("обеспечение",),
    "гарантию": ("обеспечение",),
    "гарантией": ("обеспечение",),
    "гарантий": ("обеспечение",),
    "гарантиям": ("обеспечение",),
    "гарантиями": ("обеспечение",),
    "гарантиях": ("обеспечение",),
    "запрет": ("запрещается",),
    "запрета": ("запрещается",),
    "запретом": ("запрещается",),
    "запреты": ("запрещается",),
    "численность": ("количество",),
    "численности": ("количество",),
    "количество": ("численность",),
    "количестве": ("численность",),
    "количества": ("численность",),
    "состоит": ("входит", "состав", "количество"),
    "состоят": ("входят", "состав", "количество"),
    "состоять": ("входить", "состав", "количество"),
    "состав": ("состоит", "входит"),
    "составе": ("состоит", "входит"),
    "состава": ("состоит", "входит"),
    "составу": ("состоит", "входит"),
    "входит": ("состав", "состоит"),
    "входят": ("состав", "состоят"),
}

# Interrogative quantity words are rewritten to "количество" so that a
# question like "из скольких человек состоит Совет?" retrieves the norm
# containing "в количестве двадцати одного человека".
QUESTION_REWRITES: dict[str, str] = {
    "сколько": "количество",
    "скольких": "количество",
    "скольким": "количество",
    "сколькими": "количество",
    "скоко": "количество",
}

# A small Uzbek (Latin) -> Russian legal glossary. It is used only for query
# expansion; source texts and answers always remain in the original Russian.
UZ_RU_GLOSSARY: dict[str, str] = {
    "sud": "суд",
    "sudlar": "суды",
    "sudya": "судья",
    "sudyalar": "судьи",
    "sudyalarning": "судей",
    "sudyalarga": "судьям",
    "sudyalarini": "судей",
    "sudlov": "судопроизводство",
    "sudlovda": "судопроизводстве",
    "mustaqil": "независимый",
    "mustaqillik": "независимость",
    "mustaqilligi": "независимость",
    "vakolat": "полномочия",
    "vakolati": "полномочия",
    "vakolatlari": "полномочия",
    "huquq": "право",
    "huquqlar": "права",
    "huquqlari": "права",
    "majburiyat": "обязанности",
    "majburiyatlari": "обязанности",
    "qonun": "закон",
    "qonunlar": "законы",
    "ish": "дело",
    "ishlar": "дела",
    "ishni": "дело",
    "tayinlash": "назначение",
    "tayinlanadi": "назначается",
    "saylash": "избрание",
    "saylanadi": "избирается",
    "sovet": "совет",
    "kengash": "совет",
    "oliy": "высший",
    "tarkibi": "состав",
    "tarkibida": "в составе",
    "muddat": "срок",
    "muddati": "срок",
    "yosh": "возраст",
    "chegarasi": "предельный",
    "majlisi": "заседание",
    "majlis": "заседание",
    "qaror": "решение",
    "qarorlari": "решения",
    "discipline": "дисциплинарная",
    "intizomiy": "дисциплинарная",
    "javobgarlik": "ответственность",
    "javobgarligi": "ответственность",
    "sudyalik": "судейский",
    "sudyolik": "судейский",
    "sudiya": "судья",
    "sudyolar": "судьи",
    "sudyolarning": "судей",
    "hokimiyat": "власть",
    "sudlov": "судопроизводство",
    "konstitutsiya": "конституция",
    "qasamyod": "присяга",
    "yalpi": "пленум",
    "plenum": "пленум",
    "rais": "председатель",
    "raisining": "председателя",
    "kotib": "секретарь",
    "a'zo": "член",
    "azo": "член",
    "azolari": "члены",
}


def normalize(text: str) -> str:
    text = text.lower().replace("ё", "е")
    for ch in ("’", "ʻ", "ʼ", "`", "‘"):
        text = text.replace(ch, "'")
    return re.sub(r"\s+", " ", text).strip()


def raw_tokens(text: str) -> list[str]:
    return _WORD_RE.findall(normalize(text))


def stem_word(word: str) -> str:
    if not re.search(r"[а-я]", word):
        return word
    return _STEMMER.stemWord(word)


def _is_stopword(token: str) -> bool:
    return token in STOPWORDS or len(token) < 2 or token.isdigit()


def expand_tokens(text: str) -> list[str]:
    """Raw tokens plus Russian translations for known Uzbek query words."""
    tokens = raw_tokens(text)
    expanded: list[str] = []
    for token in tokens:
        expanded.append(token)
        translation = UZ_RU_GLOSSARY.get(token)
        if translation:
            expanded.extend(raw_tokens(translation))
    return expanded


# Snowball does not reunite some verb/noun families of the same root
# ("создавать" -> "создава" vs "создание" -> "создан"). These aliases map the
# irregular stems to one canonical key. Keys are exact stems or their first six
# letters; values are canonical keys.
ROOT_ALIASES: dict[str, str] = {
    "созда": "созда", "создав": "созда", "создан": "созда", "создава": "созда",
    "возбуд": "возбуд", "возбуж": "возбуд", "возбужд": "возбуд", "возбужда": "возбуд",
    "избра": "избир", "избира": "избир", "избран": "избир", "избира": "избир",
    "образ": "образу", "образо": "образу", "образу": "образу", "образова": "образу",
    "обжал": "обжал", "обжало": "обжал", "обжалова": "обжал",
    "рассмо": "рассмо", "рассма": "рассмо", "рассмотрет": "рассмо",
    "устано": "устано", "устана": "устано", "установ": "устано",
    "утверж": "утверж", "утверд": "утверж", "утвержда": "утверж",
    "превыш": "превыш", "превыс": "превыш", "превыша": "превыш",
    "приним": "приним", "приня": "приним", "принят": "приним", "прин": "приним",
    "надел": "надел", "наделя": "надел",
    "обращ": "обращ", "обрат": "обращ", "обраща": "обращ", "обраще": "обращ",
    "лиш": "лиш", "лиша": "лиш", "лишен": "лиш",
    "внес": "внес", "внест": "внес", "внос": "внес", "внесен": "внес",
    "запрещ": "запрещ", "запрет": "запрещ",
    "допуск": "допуск", "допуст": "допуск",
    "соблюд": "соблюд", "соблюс": "соблюд",
    "участ": "участ", "участв": "участ",
    "защит": "защит", "защища": "защит", "защище": "защит",
    "владен": "владен", "владе": "владен",
    "наказа": "наказа", "наказан": "наказа", "наказыв": "наказа",
    # Snowball strips the final "в" of the nominative "состав" only, while
    # oblique forms ("составе") keep it: reunite both under "состав".
    "соста": "состав",
    # Suppletive plural of "год" ("пять лет").
    "лет": "год",
}


def root_key(stem: str) -> str:
    """Cheap derivational key: the first six letters of a Russian stem.

    Snowball separates verb and noun forms of the same family
    ("формируется" -> "формир" vs "формирования" -> "формирован"). Truncating
    long Russian stems to six letters reunites such families while keeping
    unrelated short words apart. Irregular families are listed in
    :data:`ROOT_ALIASES`.
    """
    alias = ROOT_ALIASES.get(stem)
    if alias:
        return alias
    if len(stem) > 6 and re.search(r"[а-я]", stem):
        short = stem[:6]
        return ROOT_ALIASES.get(short, short)
    return stem


def content_tokens(text: str) -> list[str]:
    """Stemmed content tokens (stopwords and numbers removed), with expansion."""
    tokens = raw_tokens(text)
    result: list[str] = []
    for token in tokens:
        rewrite = QUESTION_REWRITES.get(token)
        if rewrite:
            for part in raw_tokens(rewrite):
                if not _is_stopword(part):
                    result.append(stem_word(part))
            continue
        if _is_stopword(token):
            continue
        result.append(stem_word(token))
        translation = UZ_RU_GLOSSARY.get(token)
        if translation:
            for part in raw_tokens(translation):
                if not _is_stopword(part):
                    result.append(stem_word(part))
        for synonym in RU_SYNONYMS.get(token, ()):
            for part in raw_tokens(synonym):
                if not _is_stopword(part):
                    result.append(stem_word(part))
    return result


def root_tokens(text: str) -> list[str]:
    """Ordered derivational keys of content tokens."""
    return [root_key(t) for t in content_tokens(text)]


def unique_roots(text: str) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for root in root_tokens(text):
        if root not in seen:
            seen.add(root)
            result.append(root)
    return result


def literal_roots(text: str) -> list[str]:
    """Every word token of ``text`` in derivational-key form, stopwords included.

    Unlike :func:`root_tokens` this performs no stopword removal and no
    query expansion, so the sequence can be used for phrase (bigram) matching
    where short function words such as "не", "в", "на" are legally meaningful.
    """
    result: list[str] = []
    for token in raw_tokens(text):
        if re.search(r"[а-я]", token):
            result.append(root_key(stem_word(token)))
        else:
            result.append(token)
    return result


def literal_bigrams(text: str) -> set[tuple[str, str]]:
    return bigrams_from_roots(literal_roots(text))


def literal_content_roots(text: str) -> list[str]:
    """Unique content roots without query expansions (used for strict checks)."""
    seen: set[str] = set()
    result: list[str] = []
    for token in raw_tokens(text):
        rewrite = QUESTION_REWRITES.get(token)
        if rewrite:
            words = raw_tokens(rewrite)
        elif _is_stopword(token):
            continue
        else:
            words = [token]
        for word in words:
            if _is_stopword(word):
                continue
            root = root_key(stem_word(word))
            if root not in seen:
                seen.add(root)
                result.append(root)
    return result


def bigrams_from_roots(roots: list[str]) -> set[tuple[str, str]]:
    return {(a, b) for a, b in zip(roots, roots[1:]) if a != b}


def text_bigrams(text: str) -> set[tuple[str, str]]:
    return bigrams_from_roots(root_tokens(text))


def token_roots(token: str) -> set[str]:
    """All roots contributed by one raw token (itself, translation, synonyms)."""
    normalized = normalize(token)
    if not normalized:
        return set()
    if normalized in QUESTION_REWRITES:
        words = raw_tokens(QUESTION_REWRITES[normalized])
    else:
        words = [normalized]
        words.extend(raw_tokens(UZ_RU_GLOSSARY.get(normalized, "")))
        words.extend(RU_SYNONYMS.get(normalized, ()))
    roots: set[str] = set()
    for word in words:
        if _is_stopword(word):
            continue
        roots.add(root_key(stem_word(word)))
    return roots


def surface_content_words(text: str) -> list[str]:
    """Original surface forms of content words for highlighting."""
    seen: set[str] = set()
    result: list[str] = []
    for token in raw_tokens(text):
        if _is_stopword(token) or token in seen:
            continue
        seen.add(token)
        result.append(token)
    return result


def unique_stems(text: str) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for token in raw_tokens(text):
        if _is_stopword(token):
            continue
        stemmed = stem_word(token)
        if stemmed not in seen:
            seen.add(stemmed)
            result.append(stemmed)
    return result


def split_sentences(text: str) -> list[str]:
    """Split a paragraph into sentences while keeping exact wording."""
    text = text.strip()
    if not text:
        return []
    pattern = re.compile(r"(?<=[.!?])\s+(?=[А-ЯЁA-Z0-9«\"(•])|(?<=[.!?][»\"])\s+(?=[А-ЯЁA-Z0-9«\"(•])")
    parts = [p.strip() for p in pattern.split(text) if p.strip()]
    return parts or [text]


def make_snippet(text: str, surface_terms: list[str], max_len: int = 260) -> str:
    clean = re.sub(r"\s+", " ", text).strip()
    if len(clean) <= max_len:
        return clean
    low = normalize(clean)
    pos = -1
    for term in surface_terms:
        idx = low.find(normalize(term))
        if idx != -1 and (pos == -1 or idx < pos):
            pos = idx
    if pos == -1:
        return clean[:max_len].rsplit(" ", 1)[0] + "…"
    start = max(0, pos - max_len // 3)
    end = min(len(clean), start + max_len)
    if end - start < max_len:
        start = max(0, end - max_len)
    snippet = clean[start:end].strip()
    if start > 0:
        snippet = "…" + snippet
    if end < len(clean):
        snippet = snippet + "…"
    return snippet
