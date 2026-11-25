"""
Shape raw GitHub profile data (plus an optional existing resume) into a real,
editor-ready resume structure.

The AI is used for phrasing and organisation only. It is explicitly forbidden
from inventing employers, schools, dates, metrics or credentials. Sections that
cannot be derived are returned empty and listed in `sections_needing_input`.
"""

import json
from typing import Any, Dict, List

from app.services.ai_service import (
    _call_ai,
    GEMINI_AVAILABLE,
    GROQ_AVAILABLE,
    OPENROUTER_AVAILABLE,
)

SECTION_KEYS = [
    "professional_summary", "skills", "experience", "education",
    "projects", "certifications", "extracurricular", "links",
]


def _normalize(result: Dict[str, Any]) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    out["professional_summary"] = str(result.get("professional_summary") or "")

    skills = result.get("skills") or []
    out["skills"] = [str(s).strip() for s in skills if str(s).strip()] if isinstance(skills, list) else []

    for key in ("experience", "education", "projects", "certifications", "extracurricular"):
        value = result.get(key) or []
        out[key] = value if isinstance(value, list) else []

    links = result.get("links") or []
    if isinstance(links, list):
        cleaned = []
        for link in links:
            if isinstance(link, dict) and link.get("url"):
                cleaned.append({"label": str(link.get("label") or "Link"), "url": str(link["url"])})
            elif isinstance(link, str) and link.startswith("http"):
                cleaned.append({"label": "Link", "url": link})
        out["links"] = cleaned
    else:
        out["links"] = []

    # Deterministic "needs manual input" signal from the actual result.
    empty_map = {
        "education": "education",
        "certifications": "certifications",
        "extracurricular": "extracurricular",
        "experience": "experience",
    }
    out["sections_needing_input"] = [
        label for key, label in empty_map.items() if not out.get(key)
    ]
    return out


def _fallback(profile: Dict[str, Any], old: Dict[str, Any] | None) -> Dict[str, Any]:
    """Deterministic shaping when no AI provider is available."""
    old = old or {}
    skills = list(profile.get("skills") or [])
    for skill in old.get("skills") or []:
        if skill not in skills:
            skills.append(skill)

    projects = [
        {
            "name": p.get("name", ""),
            "description": p.get("description", ""),
            "link": p.get("link", ""),
            "technologies": [p["language"]] if p.get("language") else [],
        }
        for p in (profile.get("projects") or [])
    ]
    summary_parts = [s for s in [profile.get("headline", ""), profile.get("company", "")] if s]

    return _normalize({
        "professional_summary": " ".join(summary_parts),
        "skills": skills,
        "experience": old.get("experience") or [],
        "education": old.get("education") or [],
        "projects": projects,
        "certifications": old.get("certifications") or [],
        "extracurricular": [],
        "links": (profile.get("socials") or []) + (
            [{"label": "Portfolio", "url": profile["blog"]}] if profile.get("blog") else []
        ),
    })


async def build_resume_from_github(
    profile: Dict[str, Any],
    old_resume: Dict[str, Any] | None = None,
    target_job: str = "",
    job_description: str = "",
) -> Dict[str, Any]:
    """Produce a structured resume from real GitHub + optional real resume data."""
    old_resume = old_resume or {}

    if not (GEMINI_AVAILABLE or GROQ_AVAILABLE or OPENROUTER_AVAILABLE):
        return _fallback(profile, old_resume)

    payload = {
        "github_profile": {
            k: profile.get(k)
            for k in (
                "name", "username", "headline", "email", "company", "location",
                "blog", "socials", "skills", "projects", "readme_excerpt",
            )
        },
        "existing_resume_sections": {
            k: old_resume.get(k)
            for k in (
                "professional_summary", "skills", "experience", "education",
                "projects", "certifications", "extracurricular",
            )
        },
        "existing_resume_text": (old_resume.get("raw_text") or "")[:6000],
        "target_job": target_job,
        "job_description": job_description[:2000],
    }

    prompt = f"""You are a professional resume writer. Turn the REAL data below into a
well-structured resume JSON. You may rephrase and organise, but you MUST NOT invent
employers, schools, dates, metrics, certifications or facts that are not in the data.
If a section has no supporting data, return an empty array/string for it.

DATA (all fields are real user data):
{json.dumps(payload, ensure_ascii=False, indent=2)}

Return ONLY valid JSON with exactly these keys:
{{
  "professional_summary": "<2-3 sentence objective/summary, using only real facts>",
  "skills": ["skill", ...],
  "experience": [{{"position":"","company":"","start_date":"","end_date":"","description":""}}],
  "education": [{{"degree":"","school":"","start_date":"","end_date":""}}],
  "projects": [{{"name":"","description":"","technologies":[],"link":""}}],
  "certifications": [{{"name":"","issuer":""}}],
  "extracurricular": [{{"name":"","description":""}}],
  "links": [{{"label":"","url":""}}]
}}

Project descriptions should be outcome-oriented and technical, derived from the
real repo name, description, language, topics and README excerpt. Do not fabricate metrics.
Include all real profile links (LeetCode, LinkedIn, X, StackOverflow, portfolio) in "links".
If the target job or job description is given, emphasise genuinely matching skills only."""

    try:
        result = await _call_ai(prompt, expect_json=True)
        if isinstance(result, dict):
            return _normalize(result)
        if isinstance(result, str):
            parsed = json.loads(result)
            if isinstance(parsed, dict):
                return _normalize(parsed)
    except Exception:
        pass

    return _fallback(profile, old_resume)
