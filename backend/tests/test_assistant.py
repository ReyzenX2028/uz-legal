"""Legal assistant: grounded answers, refusals and exact quotes."""
from __future__ import annotations

import pytest

from app.models import Article
from app.services.assistant import (
    CLARIFY_TEXT,
    INSUFFICIENT_PHRASE,
    SUGGESTED_QUESTIONS,
    answer_question,
)


def test_every_suggested_question_is_answered_and_grounded(client, db_session):
    expected_first = {
        "Кто осуществляет правосудие в Республике Узбекистан?": ("o-sudah", "1"),
        "Кто формирует судейский корпус?": ("o-sudah", "5"),
        "Каков предельный возраст судьи Верховного суда?": ("o-sudah", "71"),
        "Из скольких человек формируется Высший судейский совет?": ("o-vss", "5"),
    }
    for question in SUGGESTED_QUESTIONS:
        r = client.post("/api/assistant/ask", json={"question": question})
        assert r.status_code == 200
        data = r.json()
        assert data["status"] == "answered", (question, data["answer"])
        assert data["sources"], question
        first = data["sources"][0]
        assert (first["law_slug"], first["article_number"]) == expected_first[question]
        for src in data["sources"]:
            art = db_session.get(Article, src["article_id"])
            assert art is not None
            assert src["quote"] and src["quote"] in art.text
            assert src["quote"] in data["answer"]
            assert src["law_number"] == art.law.law_number
        assert data["disclaimer"]
        assert data["suggestions"] == SUGGESTED_QUESTIONS


@pytest.mark.parametrize(
    "question,slug,number",
    [
        ("Кто осуществляет правосудие в Республике Узбекистан?", "o-sudah", "1"),
        ("Кто формирует судейский корпус?", "o-sudah", "5"),
        ("Каков предельный возраст судьи Верховного суда?", "o-sudah", "71"),
        ("Из скольких человек формируется Высший судейский совет?", "o-vss", "5"),
        ("Можно ли создавать чрезвычайные суды?", "o-sudah", "2"),
        ("Кто назначает председателя Верховного суда?", "o-sudah", "70"),
        ("На какой срок избирается член Совета?", "o-vss", "27"),
        ("Кому подотчетен исполнительный аппарат Совета?", "o-vss", "8"),
        ("На каком языке ведется судопроизводство?", "o-sudah", "13"),
        ("Как часто созывается Пленум Верховного суда?", "o-sudah", "21"),
        ("Какова продолжительность отпуска судей?", "o-sudah", "82"),
        ("Какие принципы деятельности Совета?", "o-vss", "4"),
        ("Кто входит в состав Совета?", "o-vss", "5"),
        ("Может ли судья заниматься предпринимательской деятельностью?", "o-sudah", "62"),
        ("Обязательны ли судебные акты для граждан?", "o-sudah", "10"),
    ],
)
def test_relevant_question_gets_correct_article(client, question, slug, number):
    r = client.post("/api/assistant/ask", json={"question": question})
    assert r.status_code == 200
    data = r.json()
    assert data["status"] == "answered", data["answer"]
    first = data["sources"][0]
    assert (first["law_slug"], first["article_number"]) == (slug, number), [
        (s["law_slug"], s["article_number"]) for s in data["sources"]
    ]


@pytest.mark.parametrize(
    "question",
    [
        "Какая погода завтра в Ташкенте?",
        "Какая ответственность за нарушение правил дорожного движения?",
        "Что говорится о космических кораблях и марсианах?",
        "Сколько стоит билет на поезд до Самарканда?",
    ],
)
def test_out_of_scope_question_is_refused(client, question):
    r = client.post("/api/assistant/ask", json={"question": question})
    assert r.status_code == 200
    data = r.json()
    assert data["status"] == "insufficient"
    assert data["answer"] == INSUFFICIENT_PHRASE
    assert data["sources"] == []


@pytest.mark.parametrize("question", ["И ?", "???", "в и на", "ну и ?"])
def test_question_without_significant_words_asks_to_clarify(client, question):
    r = client.post("/api/assistant/ask", json={"question": question})
    assert r.status_code == 200
    data = r.json()
    assert data["status"] == "clarify"
    assert data["answer"] == CLARIFY_TEXT
    assert data["sources"] == []


def test_short_and_empty_question_rejected(client):
    for payload in ({"question": ""}, {"question": " "}, {"question": "а"}, {"question": "x" * 1001}, {}):
        r = client.post("/api/assistant/ask", json=payload)
        assert r.status_code == 422, payload
        assert r.json()["detail"] == "Некорректные данные запроса"


def test_every_source_is_exact_substring_for_many_questions(client, db_session):
    questions = [
        "Кто может возбудить уголовное дело в отношении судьи?",
        "Какие требования предъявляются к кандидату на должность судьи?",
        "Какие гарантии независимости судей предусмотрены?",
        "Кто осуществляет материально-техническое обеспечение судов?",
        "В каком случае полномочия судьи прекращаются досрочно?",
        "Кто выдает удостоверение судьи?",
        "Что такое судебная власть?",
    ]
    for question in questions:
        data = client.post("/api/assistant/ask", json={"question": question}).json()
        assert data["status"] == "answered", question
        for src in data["sources"]:
            art = db_session.get(Article, src["article_id"])
            assert src["quote"] in art.text, (question, src["article_number"])
            assert "…" not in src["quote"] or "…" in art.text


def test_history_is_logged(db_session):
    answer_question(db_session, "Кто осуществляет правосудие в Республике Узбекистан?")
    answer_question(db_session, "Какая погода завтра?")
    from sqlalchemy import func, select

    from app.models import SearchHistory

    rows = list(
        db_session.scalars(
            select(SearchHistory).where(SearchHistory.query_type == "assistant")
        )
    )
    assert [r.result_count for r in rows] == [1, 0]
    assert db_session.scalar(select(func.count(SearchHistory.id))) == 2
