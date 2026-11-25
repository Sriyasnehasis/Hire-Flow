"""Tests for deterministic section-level resume scoring."""

from types import SimpleNamespace

from app.services.resume_scoring import score_resume


def _resume(**overrides):
    base = dict(
        id=1,
        parsed_experience=(
            '[{"company":"Acme","position":"Engineer",'
            '"description":"Led a team of 12 and improved performance by 35%"}]'
        ),
        parsed_education='[{"degree":"B.Tech","institution":"MIT","year":"2020"}]',
        parsed_skills='["Python","FastAPI","React","AWS","SQL"]',
        parsed_projects="[]",
        parsed_certifications="[]",
        summary=(
            "Experienced engineer with a strong background in building scalable "
            "web applications and leading cross functional teams."
        ),
        raw_text="Summary Experience Education Skills john@example.com",
        original_filename="resume.pdf",
    )
    base.update(overrides)
    return SimpleNamespace(**base)


def test_scores_are_in_range_and_explainable():
    result = score_resume(_resume())
    scores = result["scores"]
    assert set(scores) == {"expertise", "education", "structure", "jd_compliance", "overall"}
    assert all(0 <= v <= 100 for v in scores.values())
    assert isinstance(result["issues"], list)
    assert isinstance(result["suggestions"], list)


def test_empty_resume_scores_low_and_lists_issues():
    result = score_resume(
        _resume(
            parsed_experience="[]",
            parsed_education="[]",
            parsed_skills="[]",
            summary="",
            raw_text="",
            original_filename="resume.png",
        )
    )
    assert result["scores"]["overall"] < 40
    assert any(i["dimension"] == "expertise" for i in result["issues"])
    assert any(i["dimension"] == "education" for i in result["issues"])


def test_job_description_returns_match_score():
    result = score_resume(_resume(), job_description="We need Python FastAPI React engineers.")
    assert result["jd_match"] is not None
    assert 0 <= result["jd_match"] <= 100
