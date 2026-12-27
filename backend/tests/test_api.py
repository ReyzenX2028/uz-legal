"""REST API behaviour: status codes, response shapes, Russian error messages."""
from __future__ import annotations

import pytest


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    data = r.json()
    assert data["status"] == "ok"
    assert data["database"] == "ok"
    assert data["laws"] == 2
    assert data["articles"] == 111


def test_root(client):
    r = client.get("/")
    assert r.status_code == 200
    assert r.json()["health"] == "/api/health"


def test_openapi_available(client):
    r = client.get("/api/openapi.json")
    assert r.status_code == 200
    paths = r.json()["paths"]
    for path in (
        "/api/health",
        "/api/laws",
        "/api/laws/{law_id}",
        "/api/laws/{law_id}/articles",
        "/api/articles/{article_id}",
        "/api/search",
        "/api/assistant/ask",
        "/api/claims/check",
        "/api/tests",
        "/api/tests/game",
        "/api/tests/check",
        "/api/tests/game/complete",
        "/api/tests/start",
        "/api/tests/submit",
        "/api/tests/history",
        "/api/tests/history/{session_id}",
    ):
        assert path in paths, path


def test_list_laws(client):
    r = client.get("/api/laws")
    assert r.status_code == 200
    laws = r.json()
    assert len(laws) == 2
    courts, council = laws
    assert courts["slug"] == "o-sudah"
    assert courts["chapter_count"] == 10 and courts["article_count"] == 74
    assert council["slug"] == "o-vss"
    assert council["chapter_count"] == 6 and council["article_count"] == 37
    for law in laws:
        assert law["revision_status"] == "unconfirmed"
        assert law["content_gaps"]
        assert law["question_count"] > 0


def test_law_detail(client):
    r = client.get("/api/laws/1")
    assert r.status_code == 200
    data = r.json()
    assert len(data["chapters"]) == 10
    numbers = [a["article_number"] for ch in data["chapters"] for a in ch["articles"]]
    assert len(numbers) == 74
    assert numbers[0] == "1"
    assert "24¹" in [a["article_number"] for ch in client.get("/api/laws/2").json()["chapters"] for a in ch["articles"]]


def test_law_articles_and_chapter_filter(client):
    r = client.get("/api/laws/2/articles")
    assert r.status_code == 200
    articles = r.json()
    assert len(articles) == 37
    assert [a["order_index"] for a in articles] == sorted(a["order_index"] for a in articles)

    detail = client.get("/api/laws/2").json()
    first_chapter = detail["chapters"][0]
    r = client.get("/api/laws/2/articles", params={"chapter_id": first_chapter["id"]})
    assert r.status_code == 200
    assert [a["id"] for a in r.json()] == [a["id"] for a in first_chapter["articles"]]


def test_article_detail(client):
    r = client.get("/api/articles/1")
    assert r.status_code == 200
    art = r.json()
    assert art["article_number"] == "1"
    assert art["law_slug"] == "o-sudah"
    assert art["law_number"] == "ЗРУ-703"
    assert art["chapter_number"] == "1"
    assert art["revision_date"] is None
    assert isinstance(art["paragraphs"], list) and len(art["paragraphs"]) >= 1
    assert art["prev_article"] is None
    assert art["next_article"]["article_number"] == "2"

    second = client.get(f"/api/articles/{art['next_article']['id']}").json()
    assert second["prev_article"]["article_number"] == "1"
    assert second["next_article"]["article_number"] == "3"


def test_last_article_has_no_next(client):
    articles = client.get("/api/laws/1/articles").json()
    last = client.get(f"/api/articles/{articles[-1]['id']}").json()
    assert last["next_article"] is None
    assert last["prev_article"] is not None


@pytest.mark.parametrize(
    "url,expected_detail",
    [
        ("/api/laws/999", "Закон не найден"),
        ("/api/laws/999/articles", "Закон не найден"),
        ("/api/articles/999999", "Статья не найдена"),
        ("/api/nonexistent", "Ресурс не найден"),
    ],
)
def test_not_found_russian(client, url, expected_detail):
    r = client.get(url)
    assert r.status_code == 404
    assert r.json() == {"detail": expected_detail}


def test_validation_errors_russian(client):
    r = client.get("/api/laws/abc")
    assert r.status_code == 422
    body = r.json()
    assert body["detail"] == "Некорректные данные запроса"
    assert body["errors"][0]["loc"] == ["law_id"]

    r = client.post("/api/assistant/ask", json={"question": " "})
    assert r.status_code == 422
    assert r.json()["detail"] == "Некорректные данные запроса"

    r = client.get("/api/search")
    assert r.status_code == 422
    assert r.json()["detail"] == "Некорректные данные запроса"


def test_method_not_allowed_russian(client):
    r = client.post("/api/laws")
    assert r.status_code == 405
    assert r.json() == {"detail": "Метод не поддерживается"}


def test_cors_headers(client):
    origin = "http://127.0.0.1:5173"
    r = client.get("/api/laws", headers={"Origin": origin})
    assert r.status_code == 200
    assert r.headers.get("access-control-allow-origin") == origin

    r = client.options(
        "/api/assistant/ask",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert r.status_code == 200
    assert r.headers.get("access-control-allow-origin") == origin

    r = client.get("/api/laws", headers={"Origin": "http://evil.example"})
    assert "access-control-allow-origin" not in r.headers


def test_stats_initial_and_after_activity(client):
    stats = client.get("/api/stats").json()
    assert stats["law_count"] == 2
    assert stats["chapter_count"] == 16
    assert stats["article_count"] == 111
    assert stats["question_count"] == 150
    assert stats["completed_tests"] == 0
    assert stats["search_count"] == 0
    by_slug = {law["slug"]: law for law in stats["laws"]}
    assert by_slug["o-sudah"]["question_count"] == 75
    assert by_slug["o-vss"]["question_count"] == 75

    client.get("/api/search", params={"q": "независимость судей"})
    client.post("/api/assistant/ask", json={"question": "Кто осуществляет правосудие?"})
    client.post("/api/claims/check", json={"claim": "Судьи независимы."})
    stats = client.get("/api/stats").json()
    assert stats["search_count"] == 1
    assert stats["assistant_count"] == 1
    assert stats["claim_count"] == 1
