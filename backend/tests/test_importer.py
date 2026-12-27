"""Import integrity: corpus size, sources, idempotency, manifest."""
from __future__ import annotations

import hashlib

import pytest
from sqlalchemy import func, inspect, select

from app import config
from app.models import (
    Article,
    ArticleVersion,
    Chapter,
    Law,
    Question,
    QuestionOption,
)
from app.services.importer import import_laws, parse_doc1, parse_doc2


def _article_numbers(session, law_id: int) -> list[str]:
    return list(
        session.scalars(
            select(Article.article_number)
            .where(Article.law_id == law_id)
            .order_by(Article.order_index)
        )
    )


def test_source_files_unchanged(extracted_dir):
    for slug, meta in config.SOURCE_FILES.items():
        data = (extracted_dir / meta["file"]).read_bytes()
        digest = hashlib.sha256(data).hexdigest().upper()
        assert digest == meta["sha256"], slug


def test_table_set(db_session):
    tables = set(inspect(db_session.get_bind()).get_table_names())
    assert tables == {
        "laws",
        "chapters",
        "articles",
        "article_versions",
        "questions",
        "question_options",
        "test_sessions",
        "test_answers",
        "search_history",
    }


def test_corpus_counts(db_session):
    assert db_session.scalar(select(func.count(Law.id))) == 2
    assert db_session.scalar(select(func.count(Chapter.id))) == 16
    assert db_session.scalar(select(func.count(Article.id))) == 111
    assert db_session.scalar(select(func.count(Question.id))) == 150
    assert db_session.scalar(select(func.count(ArticleVersion.id))) == 111
    assert db_session.scalar(select(func.count(QuestionOption.id))) == 600


def test_law_metadata(db_session):
    laws = list(db_session.scalars(select(Law).order_by(Law.order_index)))
    assert [law.slug for law in laws] == ["o-sudah", "o-vss"]
    courts, council = laws
    assert courts.law_number == "ЗРУ-703"
    assert "О судах" in courts.title
    assert council.law_number == "ЗРУ-427"
    assert "Высшем судейском совете" in council.title
    for law in laws:
        # The revision date is not confirmed by the source files.
        assert law.revision_status == "unconfirmed"
        assert law.revision_note
        assert law.source_sha256 == config.SOURCE_FILES[law.slug]["sha256"]
        assert law.content_gaps
    for art in db_session.scalars(select(Article)):
        assert art.revision_date is None


def test_article_sets(db_session):
    courts = _article_numbers(db_session, 1)
    expected_courts = (
        [str(n) for n in range(1, 32)]
        + [str(n) for n in range(43, 47)]
        + [str(n) for n in range(58, 97)]
    )
    assert courts == expected_courts
    assert len(courts) == 74

    council = _article_numbers(db_session, 2)
    expected_council = (
        [str(n) for n in range(1, 20)]
        + [str(n) for n in range(21, 26)]
        + ["24¹"]
        + [str(n) for n in range(26, 38)]
    )
    # 24¹ sits inside chapter IV between articles 25 and 26 in reading order.
    assert sorted(council, key=lambda s: (int(s.rstrip("¹")), s.endswith("¹"))) == sorted(
        expected_council, key=lambda s: (int(s.rstrip("¹")), s.endswith("¹"))
    )
    assert len(council) == 37
    assert "20" not in council

    gaps = " ".join(db_session.get(Law, 1).content_gaps)
    assert "32–42" in gaps and "47–57" in gaps and "Приложение № 1" in gaps
    gaps2 = " ".join(db_session.get(Law, 2).content_gaps)
    assert "20" in gaps2


def test_chapters_have_articles(db_session):
    for law_id, chapters_expected in ((1, 10), (2, 6)):
        chapters = list(
            db_session.scalars(select(Chapter).where(Chapter.law_id == law_id))
        )
        assert len(chapters) == chapters_expected
        for chapter in chapters:
            count = db_session.scalar(
                select(func.count(Article.id)).where(Article.chapter_id == chapter.id)
            )
            assert count > 0, chapter.title
            assert chapter.title.isupper()


def test_key_normative_texts(db_session):
    def text_of(law_id: int, number: str) -> str:
        return db_session.scalar(
            select(Article.text).where(
                Article.law_id == law_id, Article.article_number == number
            )
        )

    assert "Правосудие в Республике Узбекистан осуществляется только судом." in text_of(1, "1")
    assert "Создание чрезвычайных судов не допускается." in text_of(1, "2")
    assert "Судьи независимы, подчиняются только Конституции и законам" in text_of(1, "9")
    assert "составляет семьдесят лет" in text_of(1, "71")
    assert "в количестве двадцати одного человека" in text_of(2, "5")
    assert "не менее двух третей его членов" in text_of(2, "14")
    assert "Голосование членов Совета проводится в закрытом заседании." in text_of(2, "15")
    assert "избирается сроком на пять лет" in text_of(2, "27")


def test_parser_does_not_include_explanations(extracted_dir):
    parsed = parse_doc1(extracted_dir / "doc1.txt")
    text = " ".join(a.text for ch in parsed for a in ch.articles)
    assert "ОБЪЯСНЕНИЕ" not in text
    assert "ПРИМЕР" not in text
    assert "ГЛАВНОЕ" not in text
    assert sum(len(ch.articles) for ch in parsed) == 74
    parsed2 = parse_doc2(extracted_dir / "doc2.txt")
    text2 = " ".join(a.text for ch in parsed2 for a in ch.articles)
    assert "ОБЪЯСНЕНИЕ" not in text2
    assert "ПРИМЕР" not in text2
    assert sum(len(ch.articles) for ch in parsed2) == 37


def test_import_is_idempotent(db_session, extracted_dir):
    before = {
        "articles": db_session.scalar(select(func.count(Article.id))),
        "versions": db_session.scalar(select(func.count(ArticleVersion.id))),
        "questions": db_session.scalar(select(func.count(Question.id))),
        "options": db_session.scalar(select(func.count(QuestionOption.id))),
    }
    report = import_laws(db_session, extracted_dir)
    assert report["warnings"] == []
    for law_report in report["laws"]:
        assert law_report["articles_created"] == 0
        assert law_report["articles_updated"] == 0
        assert law_report["versions_added"] == 0
    assert report["questions"]["created"] == 0
    assert report["questions"]["updated"] == 150
    assert report["questions"]["deleted"] == 0
    assert report["questions"]["deactivated"] == 0
    after = {
        "articles": db_session.scalar(select(func.count(Article.id))),
        "versions": db_session.scalar(select(func.count(ArticleVersion.id))),
        "questions": db_session.scalar(select(func.count(Question.id))),
        "options": db_session.scalar(select(func.count(QuestionOption.id))),
    }
    assert before == after


def test_import_creates_version_history(db_session, extracted_dir):
    """Re-importing changed text must preserve the previous version."""
    art = db_session.scalar(
        select(Article).where(Article.law_id == 1, Article.article_number == "1")
    )
    original = art.text
    # Simulate that the previously imported snapshot was different from the
    # current source file.
    first_version = db_session.scalar(
        select(ArticleVersion).where(ArticleVersion.article_id == art.id)
    )
    first_version.text = original + " Старая редакция."
    art.text = original + " Старая редакция."
    db_session.commit()

    report = import_laws(db_session, extracted_dir)
    courts = next(r for r in report["laws"] if r["slug"] == "o-sudah")
    assert courts["articles_updated"] == 1
    assert courts["versions_added"] == 1

    versions = list(
        db_session.scalars(
            select(ArticleVersion)
            .where(ArticleVersion.article_id == art.id)
            .order_by(ArticleVersion.version_no)
        )
    )
    assert [v.version_no for v in versions] == [1, 2]
    assert versions[0].text == original + " Старая редакция."
    assert versions[1].text == original
    assert [v.is_current for v in versions] == [False, True]
    assert art.text == original

    # A repeated import of the same source changes nothing.
    report = import_laws(db_session, extracted_dir)
    courts = next(r for r in report["laws"] if r["slug"] == "o-sudah")
    assert courts["articles_updated"] == 0
    assert courts["versions_added"] == 0


def test_import_removes_stale_questions(db_session, extracted_dir):
    """Questions that are no longer in the seed bank must not stay in the game."""
    stale = Question(
        code="courts-old-99",
        law_id=1,
        article_id=db_session.scalar(
            select(Article.id).where(Article.law_id == 1, Article.article_number == "1")
        ),
        prompt="Устаревший вопрос, которого нет в новом банке?",
        explanation="Этот вопрос был удалён из банка и не должен задаваться игрокам.",
        question_type="single",
        topic="Понимание содержания",
        source_quote="Правосудие в Республике Узбекистан осуществляется только судом.",
        order_index=999,
        is_active=True,
    )
    db_session.add(stale)
    db_session.flush()
    db_session.add_all(
        [
            QuestionOption(question_id=stale.id, text="Вариант 1", is_correct=True, order_index=0),
            QuestionOption(question_id=stale.id, text="Вариант 2", is_correct=False, order_index=1),
        ]
    )
    db_session.commit()

    report = import_laws(db_session, extracted_dir)
    assert report["questions"]["deleted"] == 1
    assert db_session.scalar(select(func.count(Question.id))) == 150
    assert db_session.scalar(select(func.count(QuestionOption.id))) == 600
    assert db_session.scalar(select(Question).where(Question.code == "courts-old-99")) is None
