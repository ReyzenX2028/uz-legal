"""Verification of legal claims: supported / contradicted / insufficient."""
from __future__ import annotations

import pytest

from app.models import Article

SUPPORTED = [
    "Правосудие в Республике Узбекистан осуществляется только судом.",
    "Высший судейский совет является органом судейского сообщества.",
    "Член Совета избирается сроком на пять лет.",
    "Судьи независимы и подчиняются только Конституции и законам РУз.",
    "Создание чрезвычайных судов не допускается.",
    "Пленум Верховного суда Республики Узбекистан созывается по мере необходимости, но не реже одного раза в четыре месяца.",
    "Совет формируется в количестве двадцати одного человека.",
    "Заседание Совета считается правомочным при участии не менее двух третей его членов.",
    "Предельный возраст пребывания в должности судьи Верховного суда Республики Узбекистан составляет семьдесят лет.",
    "Судьям предоставляются ежегодные трудовые отпуска продолжительностью тридцать календарных дней.",
    "Уголовное дело в отношении судьи может быть возбуждено только Генеральным прокурором РУз.",
    "Исполнительный аппарат Совета в своей деятельности подотчетен Совету.",
    "Кандидат, отклоненный по причине его несоответствия на должность судьи, по истечении одного года может повторно обратиться в Совет с заявлением об участии в объявленном конкурсе на замещение вакантной должности судьи.",
    "Голосование членов Совета проводится в закрытом заседании.",
]

CONTRADICTED = [
    "Создание чрезвычайных судов допускается.",
    "Член Совета избирается сроком на три года.",
    "Пленум Верховного суда Республики Узбекистан созывается по мере необходимости, но не реже одного раза в шесть месяцев.",
    "Предельный возраст пребывания в должности судьи Верховного суда Республики Узбекистан составляет шестьдесят пять лет.",
    "Совет состоит из 15 человек.",
    "Заседание Совета считается правомочным при участии не менее половины его членов.",
    "Решение Совета принимается единогласно.",
    "Судьям предоставляются ежегодные трудовые отпуска продолжительностью двадцать восемь календарных дней.",
]

INSUFFICIENT = [
    "Завтра в Ташкенте ожидается солнечная погода.",
    "За нарушение правил дорожного движения предусмотрен штраф.",
    "За кражу предусмотрена смертная казнь.",
    "Заседания Совета проводятся открыто.",
    "Судьи подчиняются Президенту.",
    "Судьи назначаются Президентом.",
    "Уголовное дело в отношении судьи может быть возбуждено любым прокурором района.",
    "Судьи Верховного суда назначаются Сенатом Олий Мажлиса Республики Узбекистан.",
]


def _check(client, claim: str) -> dict:
    r = client.post("/api/claims/check", json={"claim": claim})
    assert r.status_code == 200, r.text
    return r.json()


@pytest.mark.parametrize("claim", SUPPORTED)
def test_supported_claims(client, db_session, claim):
    data = _check(client, claim)
    assert data["overall_status"] == "supported", data["summary"]
    assert data["summary"].startswith("Утверждение подтверждается")
    backed = [res for res in data["results"] if res["status"] == "supported"]
    assert backed
    for res in data["results"]:
        if res["status"] == "supported":
            ref = res["reference"]
            assert ref is not None
            art = db_session.get(Article, ref["article_id"])
            assert ref["quote"] in art.text
            assert ref["article_number"] == art.article_number
            assert res["reasoning"]
    assert data["disclaimer"]


@pytest.mark.parametrize("claim", CONTRADICTED)
def test_contradicted_claims(client, db_session, claim):
    data = _check(client, claim)
    assert data["overall_status"] == "contradicted", data["summary"]
    assert data["summary"].startswith("Утверждение противоречит")
    assert "supported" not in [res["status"] for res in data["results"]]
    flagged = [res for res in data["results"] if res["status"] == "contradicted"]
    assert flagged
    for res in flagged:
        ref = res["reference"]
        assert ref is not None
        art = db_session.get(Article, ref["article_id"])
        assert ref["quote"] in art.text
        assert res["reasoning"].startswith("Утверждение противоречит тексту")


@pytest.mark.parametrize("claim", INSUFFICIENT)
def test_insufficient_claims(client, claim):
    data = _check(client, claim)
    assert data["overall_status"] == "insufficient", data["summary"]
    assert data["summary"].startswith("В двух нормативных актах")
    assert "supported" not in [res["status"] for res in data["results"]]
    assert "contradicted" not in [res["status"] for res in data["results"]]


def test_contradicted_specific_articles(client):
    cases = {
        "Создание чрезвычайных судов допускается.": ("ЗРУ-703", "2"),
        "Член Совета избирается сроком на три года.": ("ЗРУ-427", "27"),
        "Пленум Верховного суда Республики Узбекистан созывается по мере необходимости, но не реже одного раза в шесть месяцев.": ("ЗРУ-703", "21"),
        "Предельный возраст пребывания в должности судьи Верховного суда Республики Узбекистан составляет шестьдесят пять лет.": ("ЗРУ-703", "71"),
        "Заседание Совета считается правомочным при участии не менее половины его членов.": ("ЗРУ-427", "14"),
        "Судьям предоставляются ежегодные трудовые отпуска продолжительностью двадцать восемь календарных дней.": ("ЗРУ-703", "82"),
    }
    for claim, (law_number, article_number) in cases.items():
        data = _check(client, claim)
        flagged = [r for r in data["results"] if r["status"] == "contradicted"]
        assert len(flagged) == 1, (claim, [(r["law_slug"], r["status"]) for r in data["results"]])
        assert flagged[0]["law_number"] == law_number
        assert flagged[0]["reference"]["article_number"] == article_number


def test_supported_specific_articles(client):
    cases = {
        "Правосудие в Республике Узбекистан осуществляется только судом.": ("ЗРУ-703", "1"),
        "Высший судейский совет является органом судейского сообщества.": ("ЗРУ-427", "2"),
        "Совет формируется в количестве двадцати одного человека.": ("ЗРУ-427", "5"),
        "Исполнительный аппарат Совета в своей деятельности подотчетен Совету.": ("ЗРУ-427", "8"),
        "Голосование членов Совета проводится в закрытом заседании.": ("ЗРУ-427", "15"),
    }
    for claim, (law_number, article_number) in cases.items():
        data = _check(client, claim)
        backed = [r for r in data["results"] if r["status"] == "supported"]
        assert len(backed) == 1, (claim, [(r["law_slug"], r["status"]) for r in data["results"]])
        assert backed[0]["law_number"] == law_number
        assert backed[0]["reference"]["article_number"] == article_number


def test_numeric_and_negation_probes(client):
    assert _check(client, "Член Совета избирается сроком на 5 лет.")["overall_status"] == "supported"
    assert _check(client, "Совет формируется в количестве 21 человека.")["overall_status"] == "supported"
    assert _check(client, "Совет формируется в количестве 15 человек.")["overall_status"] == "contradicted"
    assert _check(client, "Член Совета может быть избран более двух сроков подряд.")["overall_status"] == "contradicted"
    assert _check(client, "Член Совета не может быть избран более двух сроков подряд.")["overall_status"] == "supported"
    assert _check(client, "Совет осуществляет свою деятельность открыто.")["overall_status"] == "supported"


def test_claim_validation(client):
    for payload in ({"claim": "abc"}, {"claim": "     "}, {"claim": "x" * 1001}, {}):
        r = client.post("/api/claims/check", json=payload)
        assert r.status_code == 422, payload
        assert r.json()["detail"] == "Некорректные данные запроса"


def test_claim_response_shape(client):
    data = _check(client, "Судьи независимы.")
    assert set(data) == {"claim", "overall_status", "summary", "results", "disclaimer"}
    assert [r["law_slug"] for r in data["results"]] == ["o-sudah", "o-vss"]
    for res in data["results"]:
        assert set(res) == {
            "law_id",
            "law_slug",
            "law_title",
            "law_short_title",
            "law_number",
            "status",
            "reasoning",
            "reference",
        }
        assert res["reasoning"]
    data = _check(client, "Завтра в Ташкенте ожидается солнечная погода.")
    for res in data["results"]:
        assert res["status"] == "insufficient"
        assert res["reference"] is None
