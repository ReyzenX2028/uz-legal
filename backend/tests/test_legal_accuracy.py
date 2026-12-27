"""Legal accuracy of the stored corpus and the 30-question game bank."""
from __future__ import annotations

import re
from collections import Counter

from sqlalchemy import select

from app.models import Article, Question, QuestionOption

ARTICLE_REF_RE = re.compile(
    r"(?i)(?:\bстать[яиею]|\bст\.|\bглав[аеы]|\bчаст[ьией]|\bпункт[а-я]*|№)\s*\d"
)
FORBIDDEN_PHRASES = (
    "все ответы правильные",
    "все перечисленное верно",
    "нет правильного ответа",
    "ни один из вариантов",
)


def _options(db_session, question_id: int) -> list[QuestionOption]:
    return list(
        db_session.scalars(
            select(QuestionOption)
            .where(QuestionOption.question_id == question_id)
            .order_by(QuestionOption.order_index)
        )
    )


def test_all_articles_have_text_and_no_placeholders(db_session):
    articles = list(db_session.scalars(select(Article)))
    assert len(articles) == 111
    for art in articles:
        assert len(art.text.strip()) > 40, (art.law_id, art.article_number)
        assert art.title.strip()
        assert art.revision_date is None
        lowered = art.text.lower()
        for marker in ("lorem ipsum", "todo", "tbd", "placeholder", "заполнить позже"):
            assert marker not in lowered, (art.article_number, marker)


def test_difficulty_bank_distribution(db_session):
    """Bank of 150: 35 easy / 40 medium / 40 hard / 35 expert questions."""
    from collections import Counter as _Counter

    questions = list(db_session.scalars(select(Question)))
    levels = _Counter(q.difficulty for q in questions)
    assert levels == {"easy": 35, "medium": 40, "hard": 40, "expert": 35}


def test_kind_distribution(db_session):
    """Task kinds: 52 standard / 45 find_true / 30 situation / 23 comparison."""
    from collections import Counter as _Counter

    questions = list(db_session.scalars(select(Question)))
    kinds = _Counter(q.kind for q in questions)
    assert kinds == {"standard": 52, "find_true": 45, "situation": 30, "comparison": 23}
    # "Найди верное утверждение" must occur at every difficulty level.
    find_true_levels = {q.difficulty for q in questions if q.kind == "find_true"}
    assert find_true_levels == {"easy", "medium", "hard", "expert"}


def test_no_length_cues_in_options(db_session):
    """The correct option must not stand out by length alone.

    For every question the correct option's word count stays within
    0.6–1.4x of the mean word count of the three wrong options, so the
    answer cannot be guessed from length or detail cues.
    """
    questions = list(db_session.scalars(select(Question)))
    for q in questions:
        options = _options(db_session, q.id)
        correct = next(o for o in options if o.is_correct)
        others = [len(o.text.split()) for o in options if not o.is_correct]
        mean_other = sum(others) / len(others)
        correct_len = len(correct.text.split())
        ratio = correct_len / mean_other if mean_other else 1.0
        assert 0.6 <= ratio <= 1.4, (q.code, round(ratio, 2), [len(o.text.split()) for o in options])


def test_questions_have_valid_structure(db_session):
    questions = list(db_session.scalars(select(Question).order_by(Question.id)))
    assert len(questions) == 150
    codes = set()
    for q in questions:
        assert q.code not in codes
        codes.add(q.code)
        assert q.is_active is True
        assert q.question_type == "single", q.code
        assert q.topic in {
            "Понимание содержания",
            "Полномочия и обязанности",
            "Условия и требования",
            "Практическая ситуация",
        }, q.code
        assert len(q.prompt.strip()) > 15
        assert len(q.explanation.strip()) > 20
        options = _options(db_session, q.id)
        assert len(options) == 4, q.code
        correct = [o for o in options if o.is_correct]
        assert len(correct) == 1, q.code
        assert len({o.text for o in options}) == 4, q.code
        for o in options:
            assert o.text.strip()
            lowered = o.text.lower()
            for phrase in FORBIDDEN_PHRASES:
                assert phrase not in lowered, (q.code, phrase)
            if o.is_correct:
                assert not (o.feedback or "").strip(), q.code
            else:
                # Every wrong option explains why it contradicts the norm.
                assert (o.feedback or "").strip(), (q.code, o.text)


def test_prompts_and_options_do_not_mention_article_numbers(db_session):
    questions = list(db_session.scalars(select(Question)))
    for q in questions:
        assert not ARTICLE_REF_RE.search(q.prompt), (q.code, q.prompt)
        assert "стать" not in q.prompt.lower(), (q.code, q.prompt)
        for o in _options(db_session, q.id):
            assert not ARTICLE_REF_RE.search(o.text), (q.code, o.text)


def test_question_quotes_are_exact_substrings(db_session):
    questions = list(db_session.scalars(select(Question)))
    for q in questions:
        article = db_session.get(Article, q.article_id)
        assert article is not None
        assert article.law_id == q.law_id
        assert q.source_quote and len(q.source_quote) > 20, q.code
        assert q.source_quote in article.text, (q.code, article.article_number)
        # The explanation is a self-contained text and does not rely on the
        # article number being known in advance.
        assert len(q.explanation) > 40, q.code


def test_both_laws_are_covered_by_quiz(db_session):
    questions = list(db_session.scalars(select(Question)))
    assert sum(1 for q in questions if q.law_id == 1) == 75
    assert sum(1 for q in questions if q.law_id == 2) == 75
    covered_articles = {q.article_id for q in questions}
    assert len(covered_articles) >= 90


def test_correct_answers_are_distributed_across_letters(db_session):
    questions = list(db_session.scalars(select(Question)))
    letters = Counter()
    for q in questions:
        options = _options(db_session, q.id)
        correct_index = next(i for i, o in enumerate(options) if o.is_correct)
        letters["ABCD"[correct_index]] += 1
    assert sum(letters.values()) == 150
    for letter in "ABCD":
        assert letters[letter] >= 30, (letter, dict(letters))
        assert letters[letter] <= 45, (letter, dict(letters))


def test_no_foreign_legislation_in_quiz(db_session):
    """Every cited article must exist in the two imported laws."""
    question_ids = list(db_session.scalars(select(Question.article_id)))
    existing = set(db_session.scalars(select(Article.id)))
    assert set(question_ids) <= existing
