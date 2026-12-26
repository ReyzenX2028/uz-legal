"""Full-text search, snippets, filters and search history."""
from __future__ import annotations

from app.models import Article


def test_relevant_search_results(client, db_session):
    r = client.get("/api/search", params={"q": "чрезвычайные суды"})
    assert r.status_code == 200
    data = r.json()
    assert data["total"] > 0
    assert data["notice"] is None
    top = data["items"][0]
    art = db_session.get(Article, top["article_id"])
    assert art.article_number == "2" and art.law_id == 1
    assert top["law_number"] == "ЗРУ-703"
    assert "чрезвычайных судов" in top["snippet"] or "чрезвычайные суды" in top["snippet"].lower()
    assert top["matched_terms"]
    for item in data["items"]:
        assert item["article_id"] in {a.id for a in db_session.query(Article).all()}
        assert item["score"] > 0
        # Snippet is an exact excerpt of the article text (modulo ellipsis and
        # whitespace normalisation).
        body = item["snippet"].strip("…")
        assert body in " ".join(db_session.get(Article, item["article_id"]).text.split())


def test_search_phrase_relevance(client):
    cases = {
        "независимость судей": ("o-sudah", "9"),
        "предельный возраст судьи": ("o-sudah", "71"),
        "состав Совета": ("o-vss", "5"),
        "закрытое заседание": ("o-vss", "15"),
        "порядок формирования Совета": ("o-vss", "5"),
        "чрезвычайные суды": ("o-sudah", "2"),
        "отпуск судей": ("o-sudah", "82"),
        "принципы деятельности Совета": ("o-vss", "4"),
    }
    for query, expected in cases.items():
        data = client.get("/api/search", params={"q": query}).json()
        assert data["total"] > 0, query
        if expected:
            assert (data["items"][0]["law_slug"], data["items"][0]["article_number"]) == expected, (
                query,
                data["items"][0]["article_number"],
            )


def test_search_filter_by_law(client):
    data = client.get("/api/search", params={"q": "судьи", "law_id": 2}).json()
    assert data["total"] > 0
    assert {i["law_slug"] for i in data["items"]} == {"o-vss"}
    r = client.get("/api/search", params={"q": "судьи", "law_id": 99})
    assert r.status_code == 404
    assert r.json()["detail"] == "Закон не найден"


def test_search_limit_and_validation(client):
    data = client.get("/api/search", params={"q": "суд", "limit": 3}).json()
    assert len(data["items"]) == 3
    assert client.get("/api/search", params={"q": "суд", "limit": 0}).status_code == 422
    assert client.get("/api/search", params={"q": "суд", "limit": 100}).status_code == 422
    assert client.get("/api/search", params={"q": "x" * 201}).status_code == 422
    assert client.get("/api/search", params={}).status_code == 422


def test_blank_and_meaningless_search(client):
    data = client.get("/api/search", params={"q": "   "}).json()
    assert data["total"] == 0 and data["items"] == []
    assert data["notice"] == "Введите поисковый запрос."

    data = client.get("/api/search", params={"q": "и в на"}).json()
    assert data["total"] == 0 and data["items"] == []
    assert "нет значимых слов" in data["notice"]


def test_search_nothing_found(client):
    data = client.get("/api/search", params={"q": "квантовая запутанность"}).json()
    assert data["total"] == 0 and data["items"] == []
    assert data["notice"].startswith("По вашему запросу ничего не найдено.")


def test_history_dedup_and_clear(client):
    for q in ("судьи", "Совет", "судьи", "независимость"):
        client.get("/api/search", params={"q": q})
    items = client.get("/api/search/history").json()
    assert [i["query"] for i in items] == ["независимость", "судьи", "Совет"]
    assert all(i["id"] > 0 and i["created_at"] for i in items)

    r = client.delete("/api/search/history")
    assert r.status_code == 200
    assert r.json() == {"cleared": 4}
    assert client.get("/api/search/history").json() == []
    assert client.delete("/api/search/history").json() == {"cleared": 0}
    stats = client.get("/api/stats").json()
    assert stats["search_count"] == 0
