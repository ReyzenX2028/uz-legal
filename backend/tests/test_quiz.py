"""Quiz flow: the 30-card game (check one card, complete, history) and legacy tests."""
from __future__ import annotations

import re

from sqlalchemy import select

from app.models import Article, Question

ARTICLE_REF_RE = re.compile(
    r"(?i)(?:\bстать[яиею]|\bст\.|\bглав[аеы]|\bчаст[ьией]|\bпункт[а-я]*|№)\s*\d"
)


def _correct_ids(db_session, question_id: int) -> list[int]:
    question = db_session.get(Question, question_id)
    return sorted(o.id for o in question.options if o.is_correct)


def _wrong_id(db_session, question_id: int) -> int:
    question = db_session.get(Question, question_id)
    return next(o.id for o in question.options if not o.is_correct)


def _game(client) -> list[dict]:
    data = client.get("/api/tests/game").json()
    assert data["total"] == 30
    return data["questions"]


def _all_correct_answers(client, db_session) -> list[dict]:
    return [
        {"question_id": q["id"], "option_id": _correct_ids(db_session, q["id"])[0]}
        for q in _game(client)
    ]


# ------------------------------------------------------------------ overview
def test_overview(client):
    data = client.get("/api/tests").json()
    assert data["total_questions"] == 150
    assert data["game_question_count"] == 30
    assert len(data["laws"]) == 2
    courts, council = data["laws"]
    assert courts["law_slug"] == "o-sudah" and courts["question_count"] == 75
    assert council["law_slug"] == "o-vss" and council["question_count"] == 75
    assert courts["single_count"] == 75 and courts["multiple_count"] == 0
    assert council["single_count"] == 75 and council["multiple_count"] == 0
    assert courts["available_counts"] == [5, 10, 75]
    assert council["available_counts"] == [5, 10, 75]


def test_game_overview_does_not_leak_answers(client):
    data = client.get("/api/tests/game").json()
    assert data["total"] == 30
    questions = data["questions"]
    assert len(questions) == 30
    assert [q["number"] for q in questions] == list(range(1, 31))
    assert len({q["id"] for q in questions}) == 30
    for q in questions:
        assert set(q) == {"id", "number", "prompt", "topic", "difficulty", "kind", "options"}
        assert q["topic"]
        assert len(q["options"]) == 4
        assert [o["label"] for o in q["options"]] == ["A", "B", "C", "D"]
        for o in q["options"]:
            assert set(o) == {"id", "label", "text"}
            assert o["text"].strip()
            assert not ARTICLE_REF_RE.search(o["text"]), o["text"]
        assert not ARTICLE_REF_RE.search(q["prompt"]), q["prompt"]
        assert "is_correct" not in str(q)


def test_game_deck_follows_difficulty_ladder(client, db_session):
    """Session order: 5 easy, 7 medium, 10 hard, 8 expert — never shuffled."""
    questions = _game(client)
    levels = [q["difficulty"] for q in questions]
    assert levels[:5] == ["easy"] * 5
    assert levels[5:12] == ["medium"] * 7
    assert levels[12:22] == ["hard"] * 10
    assert levels[22:] == ["expert"] * 8

    # Completing the game rotates the deck: the next session draws fresh cards.
    first_deck = {q["id"] for q in questions}
    answers = _all_correct_answers(client, db_session)
    r = client.post("/api/tests/game/complete", json={"answers": answers})
    assert r.status_code == 200, r.text
    second_deck = {q["id"] for q in _game(client)}
    assert first_deck.isdisjoint(second_deck)


# --------------------------------------------------------------- check answer
def test_check_correct_wrong_and_reveal(client, db_session):
    question = _game(client)[0]
    qid = question["id"]
    correct_id = _correct_ids(db_session, qid)[0]
    wrong_id = _wrong_id(db_session, qid)
    db_question = db_session.get(Question, qid)
    article = db_session.get(Article, db_question.article_id)

    # Correct answer
    r = client.post("/api/tests/check", json={"question_id": qid, "option_id": correct_id})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["is_correct"] is True
    assert data["revealed"] is False
    assert data["selected_option_id"] == correct_id
    assert data["correct_option_id"] == correct_id
    assert data["wrong_explanation"] is None
    assert data["explanation"] == db_question.explanation
    assert data["source_quote"] == db_question.source_quote
    assert data["source_quote"] in article.text
    assert data["article_id"] == article.id
    assert data["article_number"] == article.article_number
    assert data["article_title"] == article.title
    assert data["law_id"] == db_question.law_id
    assert data["law_short_title"] and data["law_number"] and data["law_title"]

    # Wrong answer: the feedback explains why the chosen option contradicts the norm.
    r = client.post("/api/tests/check", json={"question_id": qid, "option_id": wrong_id})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["is_correct"] is False
    assert data["revealed"] is False
    assert data["selected_option_id"] == wrong_id
    assert data["correct_option_id"] == correct_id
    assert data["wrong_explanation"]
    assert data["wrong_explanation"] != data["explanation"]

    # Reveal the correct answer without choosing an option.
    r = client.post("/api/tests/check", json={"question_id": qid})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["is_correct"] is None
    assert data["revealed"] is True
    assert data["selected_option_id"] is None
    assert data["correct_option_id"] == correct_id
    assert data["wrong_explanation"] is None
    assert data["source_quote"] in article.text


def test_check_validation(client, db_session):
    question = _game(client)[0]
    other = _game(client)[1]
    foreign_option = other["options"][0]["id"]

    r = client.post("/api/tests/check", json={"question_id": 999999, "option_id": 1})
    assert r.status_code == 404
    assert r.json()["detail"] == "Вопрос не найден."

    r = client.post(
        "/api/tests/check", json={"question_id": question["id"], "option_id": foreign_option}
    )
    assert r.status_code == 400
    assert r.json()["detail"] == "Вариант ответа не относится к вопросу."

    for payload in (
        {"question_id": 0, "option_id": 1},
        {"question_id": question["id"], "option_id": 0},
        {"option_id": 1},
        {},
    ):
        r = client.post("/api/tests/check", json=payload)
        assert r.status_code == 422, payload
        assert r.json()["detail"] == "Некорректные данные запроса"


# ------------------------------------------------------------ complete a game
def test_complete_game_full_correct(client, db_session):
    answers = _all_correct_answers(client, db_session)
    r = client.post("/api/tests/game/complete", json={"answers": answers})
    assert r.status_code == 200, r.text
    result = r.json()
    assert result["status"] == "completed"
    assert result["law_id"] is None
    assert "О судах" in result["law_title"] and "Высшем судейском совете" in result["law_title"]
    assert result["score"] == 30 and result["max_score"] == 30
    assert result["percentage"] == 100
    assert result["completed_at"] and result["started_at"]
    assert len(result["questions"]) == 30
    assert [q["number"] for q in result["questions"]] == list(range(1, 31))
    for q in result["questions"]:
        assert q["is_correct"] is True
        assert q["revealed"] is False
        assert q["source_quote"] and q["explanation"] and q["topic"]
        art = db_session.get(Article, q["article_id"])
        assert q["source_quote"] in art.text
        assert q["article_number"] == art.article_number
        assert q["article_title"] == art.title
        assert q["law_id"] == art.law_id
        assert sorted(q["correct_option_ids"]) == sorted(q["selected_option_ids"])
        assert len(q["options"]) == 4
        assert [o["label"] for o in q["options"]] == ["A", "B", "C", "D"]
        assert sum(1 for o in q["options"] if o["is_correct"]) == 1
        assert any(o["is_correct"] and o["selected"] for o in q["options"])

    history = client.get("/api/tests/history").json()["items"]
    assert len(history) == 1
    assert history[0]["session_id"] == result["session_id"]
    assert history[0]["law_id"] is None
    assert history[0]["percentage"] == 100
    assert history[0]["question_count"] == 30
    assert history[0]["max_score"] == 30
    assert "О судах" in history[0]["law_short_title"]

    detail = client.get(f"/api/tests/history/{result['session_id']}")
    assert detail.status_code == 200
    assert detail.json()["score"] == 30
    assert len(detail.json()["questions"]) == 30

    stats = client.get("/api/stats").json()
    assert stats["completed_tests"] == 1
    assert stats["question_count"] == 150


def test_complete_game_with_wrong_and_revealed(client, db_session):
    questions = _game(client)
    answers = []
    for index, q in enumerate(questions):
        if index == 0:
            answers.append({"question_id": q["id"], "option_id": _wrong_id(db_session, q["id"])})
        elif index == 1:
            answers.append({"question_id": q["id"], "option_id": None, "revealed": True})
        else:
            answers.append(
                {"question_id": q["id"], "option_id": _correct_ids(db_session, q["id"])[0]}
            )
    r = client.post("/api/tests/game/complete", json={"answers": answers})
    assert r.status_code == 200, r.text
    result = r.json()
    assert result["score"] == 28 and result["max_score"] == 30
    assert result["percentage"] == 93
    by_id = {q["id"]: q for q in result["questions"]}

    wrong = by_id[questions[0]["id"]]
    assert wrong["is_correct"] is False and wrong["revealed"] is False
    assert len(wrong["selected_option_ids"]) == 1
    selected = next(o for o in wrong["options"] if o["selected"])
    assert selected["is_correct"] is False and selected["feedback"]

    revealed = by_id[questions[1]["id"]]
    assert revealed["is_correct"] is False and revealed["revealed"] is True
    assert revealed["selected_option_ids"] == []
    assert any(o["is_correct"] for o in revealed["options"])

    history = client.get("/api/tests/history").json()["items"]
    assert history[0]["score"] == 28 and history[0]["percentage"] == 93


def test_complete_game_validation(client, db_session):
    questions = _game(client)
    answers = _all_correct_answers(client, db_session)

    # Missing cards
    r = client.post("/api/tests/game/complete", json={"answers": answers[:-1]})
    assert r.status_code == 400
    assert "на все вопросы" in r.json()["detail"]

    # Question that is not part of the game
    bad = answers[:-1] + [{"question_id": 999999, "option_id": answers[0]["option_id"]}]
    r = client.post("/api/tests/game/complete", json={"answers": bad})
    assert r.status_code == 400
    assert "не относится к игре" in r.json()["detail"]

    # Option from another question
    foreign = questions[1]["options"][0]["id"]
    bad = [dict(a) for a in answers]
    bad[0] = {"question_id": questions[0]["id"], "option_id": foreign}
    r = client.post("/api/tests/game/complete", json={"answers": bad})
    assert r.status_code == 400
    assert "не относится к вопросу" in r.json()["detail"]

    # No option and not revealed
    bad = [dict(a) for a in answers]
    bad[0] = {"question_id": questions[0]["id"], "option_id": None, "revealed": False}
    r = client.post("/api/tests/game/complete", json={"answers": bad})
    assert r.status_code == 400
    assert "выберите вариант ответа" in r.json()["detail"].lower()

    # Duplicate question ids / empty list
    r = client.post(
        "/api/tests/game/complete",
        json={"answers": [answers[0], answers[0]]},
    )
    assert r.status_code == 422
    r = client.post("/api/tests/game/complete", json={"answers": []})
    assert r.status_code == 422

    # Nothing was stored by the failed attempts.
    assert client.get("/api/tests/history").json()["items"] == []
    assert client.get("/api/stats").json()["completed_tests"] == 0

    # Unknown session in history detail
    r = client.get("/api/tests/history/999999")
    assert r.status_code == 404
    assert r.json()["detail"] == "Тестовая сессия не найдена."


# --------------------------------------------------------- legacy test flow
def test_start_does_not_leak_answers(client):
    r = client.post("/api/tests/start", json={"law_id": 1, "question_count": 5})
    assert r.status_code == 200
    data = r.json()
    assert data["session_id"] > 0
    assert data["question_count"] == 5
    assert len(data["questions"]) == 5
    assert len({q["id"] for q in data["questions"]}) == 5
    allowed = {"id", "prompt", "topic", "difficulty", "kind", "question_type", "options"}
    for q in data["questions"]:
        assert set(q) == allowed
        for o in q["options"]:
            assert set(o) == {"id", "text"}
        assert q["question_type"] == "single"
        assert len(q["options"]) == 4


def test_full_correct_submission(client, db_session):
    start = client.post("/api/tests/start", json={"law_id": 2, "question_count": 10}).json()
    answers = [
        {"question_id": q["id"], "option_ids": _correct_ids(db_session, q["id"])}
        for q in start["questions"]
    ]
    r = client.post("/api/tests/submit", json={"session_id": start["session_id"], "answers": answers})
    assert r.status_code == 200, r.text
    result = r.json()
    assert result["status"] == "completed"
    assert result["score"] == 10 and result["max_score"] == 10
    assert result["percentage"] == 100
    assert result["law_id"] == 2
    assert result["completed_at"] and result["started_at"]
    assert len(result["questions"]) == 10
    for q in result["questions"]:
        assert q["is_correct"] is True
        assert q["source_quote"]
        assert q["explanation"]
        art = db_session.get(Article, q["article_id"])
        assert q["source_quote"] in art.text
        assert q["article_number"] == art.article_number
        assert sorted(q["correct_option_ids"]) == sorted(q["selected_option_ids"])
        assert any(o["is_correct"] and o["selected"] for o in q["options"])

    # Repeat submission is rejected with 409.
    again = client.post("/api/tests/submit", json={"session_id": start["session_id"], "answers": answers})
    assert again.status_code == 409
    assert again.json()["detail"] == "Тест уже завершён. Повторная отправка ответов не допускается."

    history = client.get("/api/tests/history").json()["items"]
    assert len(history) == 1
    assert history[0]["session_id"] == start["session_id"]
    assert history[0]["percentage"] == 100
    assert history[0]["question_count"] == 10
    assert history[0]["law_id"] == 2

    stats = client.get("/api/stats").json()
    assert stats["completed_tests"] == 1


def test_partial_and_empty_answers(client, db_session):
    start = client.post("/api/tests/start", json={"law_id": 1, "question_count": 5}).json()
    questions = start["questions"]
    answers = [
        {"question_id": questions[0]["id"], "option_ids": _correct_ids(db_session, questions[0]["id"])},
        {"question_id": questions[1]["id"], "option_ids": []},
    ]
    r = client.post("/api/tests/submit", json={"session_id": start["session_id"], "answers": answers})
    assert r.status_code == 200, r.text
    result = r.json()
    assert result["score"] == 1 and result["max_score"] == 5
    assert result["percentage"] == 20
    by_id = {q["id"]: q for q in result["questions"]}
    assert by_id[questions[0]["id"]]["is_correct"] is True
    assert by_id[questions[1]["id"]]["is_correct"] is False
    # Unanswered questions are counted as incorrect.
    assert by_id[questions[2]["id"]]["is_correct"] is False
    assert by_id[questions[2]["id"]]["selected_option_ids"] == []


def test_invalid_submissions(client, db_session):
    start = client.post("/api/tests/start", json={"law_id": 1, "question_count": 5}).json()
    sid = start["session_id"]
    q0 = start["questions"][0]

    # Unknown session
    r = client.post(
        "/api/tests/submit",
        json={"session_id": 99999, "answers": [{"question_id": q0["id"], "option_ids": []}]},
    )
    assert r.status_code == 404

    # Question from another session / law
    other = db_session.scalar(select(Question).where(Question.law_id == 2))
    r = client.post(
        "/api/tests/submit",
        json={"session_id": sid, "answers": [{"question_id": other.id, "option_ids": []}]},
    )
    assert r.status_code == 400
    assert "не относится к данной тестовой сессии" in r.json()["detail"]

    # Option that does not belong to the question
    r = client.post(
        "/api/tests/submit",
        json={"session_id": sid, "answers": [{"question_id": q0["id"], "option_ids": [999999]}]},
    )
    assert r.status_code == 400
    assert "не относится к вопросу" in r.json()["detail"]

    # Two options for a single-choice question
    r = client.post(
        "/api/tests/submit",
        json={
            "session_id": sid,
            "answers": [
                {"question_id": q0["id"], "option_ids": [o["id"] for o in q0["options"][:2]]}
            ],
        },
    )
    assert r.status_code == 400
    assert "только один вариант" in r.json()["detail"]

    # Nothing was committed: the session can still be submitted correctly.
    r = client.post(
        "/api/tests/submit",
        json={"session_id": sid, "answers": [{"question_id": q0["id"], "option_ids": []}]},
    )
    assert r.status_code == 200
    assert r.json()["status"] == "completed"


def test_invalid_start_requests(client):
    r = client.post("/api/tests/start", json={"law_id": 99, "question_count": 5})
    assert r.status_code == 404
    assert r.json()["detail"] == "Закон не найден."

    r = client.post("/api/tests/start", json={"law_id": 1, "question_count": 76})
    assert r.status_code == 400
    assert "доступно только 75 вопросов" in r.json()["detail"]

    for payload in (
        {"law_id": 1, "question_count": 0},
        {"law_id": 1, "question_count": -3},
        {"law_id": 0, "question_count": 5},
        {"law_id": 1},
        {},
    ):
        r = client.post("/api/tests/start", json=payload)
        assert r.status_code == 422, payload
        assert r.json()["detail"] == "Некорректные данные запроса"


def test_submit_validation(client):
    for payload in (
        {"session_id": 1, "answers": []},
        {"session_id": 1, "answers": [{"question_id": 1, "option_ids": [1, 1]}]},
        {"session_id": 0, "answers": [{"question_id": 1, "option_ids": []}]},
        {"answers": [{"question_id": 1, "option_ids": []}]},
    ):
        r = client.post("/api/tests/submit", json=payload)
        assert r.status_code == 422, payload
        assert r.json()["detail"] == "Некорректные данные запроса"


def test_history_limit_and_order(client, db_session):
    ids = []
    for law_id in (1, 2, 1):
        start = client.post("/api/tests/start", json={"law_id": law_id, "question_count": 5}).json()
        client.post(
            "/api/tests/submit",
            json={
                "session_id": start["session_id"],
                "answers": [{"question_id": start["questions"][0]["id"], "option_ids": []}],
            },
        )
        ids.append(start["session_id"])
    items = client.get("/api/tests/history").json()["items"]
    assert [i["session_id"] for i in items] == list(reversed(ids))
    limited = client.get("/api/tests/history", params={"limit": 2}).json()["items"]
    assert len(limited) == 2
    assert client.get("/api/tests/history", params={"limit": 0}).status_code == 422
