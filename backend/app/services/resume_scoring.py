"""
Deterministic, explainable section-level resume scoring.

Why not LLM-based?  These checks are rule-based on purpose: they are instant,
free, reproducible, and every point can be traced back to a concrete issue the
user can fix in the editor.  The AI layer is used separately for rewrites and
tailoring.

Five dimensions (mirroring the recruiter-aligned pattern used by
InfyResume / Kickresume):
    expertise, education, structure, jd_compliance, overall
"""

import json
import re
from typing import Any, Dict, List

_QUANTIFIED = re.compile(
    r"(\d+\s?%|\$\s?\d|\b\d{2,}\b\s?(users|customers|clients|people|team|projects|"
    r"requests|revenue|hours|days|million|k\b))",
    re.IGNORECASE,
)
_ACTION_VERBS = re.compile(
    r"\b(led|built|designed|developed|optimized|improved|increased|reduced|"
    r"delivered|launched|managed|created|automated|architected|drove|scaled)\b",
    re.IGNORECASE,
)
_HEADINGS = ["summary", "experience", "education", "skills"]


def _as_list(raw: Any) -> List[Any]:
    """Safely parse a JSON text column into a list."""
    if isinstance(raw, list):
        return raw
    if not raw:
        return []
    try:
        value = json.loads(raw)
        return value if isinstance(value, list) else []
    except (ValueError, TypeError):
        return []


def _words(text: str) -> List[str]:
    return re.findall(r"\b\w+\b", text or "")


def _clamp(value: int) -> int:
    return max(0, min(100, int(value)))


def _entry_text(entry: Any) -> str:
    if isinstance(entry, str):
        return entry
    if isinstance(entry, dict):
        return " ".join(str(v) for v in entry.values() if isinstance(v, (str, int, float)))
    return str(entry)


def score_resume(resume: Any, job_description: str | None = None) -> Dict[str, Any]:
    """Score a Resume ORM object and return scores + actionable issues."""
    experiences = _as_list(resume.parsed_experience)
    education = _as_list(resume.parsed_education)
    skills = _as_list(resume.parsed_skills)
    projects = _as_list(resume.parsed_projects)
    certifications = _as_list(resume.parsed_certifications)
    summary = resume.summary or ""
    raw_text = resume.raw_text or ""

    exp_text = " ".join(_entry_text(e) for e in experiences)
    edu_text = " ".join(_entry_text(e) for e in education)
    all_text = " ".join([raw_text, summary, exp_text, edu_text, " ".join(map(str, skills))])

    issues: List[Dict[str, str]] = []

    # ── Expertise ────────────────────────────────────────────────────────
    expertise = 0
    if experiences:
        expertise += 25
    else:
        issues.append({"dimension": "expertise", "severity": "high",
                       "message": "No work experience entries found.",
                       "fix": "Add at least one role with responsibilities."})
    if len(experiences) >= 2:
        expertise += 15
    if len(_QUANTIFIED.findall(exp_text)) >= 2:
        expertise += 25
    else:
        issues.append({"dimension": "expertise", "severity": "medium",
                       "message": "Achievements are not quantified.",
                       "fix": "Add numbers (%, $, team size, volume) to your bullets."})
    if len(_ACTION_VERBS.findall(exp_text)) >= 3:
        expertise += 20
    else:
        issues.append({"dimension": "expertise", "severity": "medium",
                       "message": "Use stronger action verbs.",
                       "fix": "Start bullets with Led, Built, Improved, Reduced, etc."})
    if projects or certifications:
        expertise += 15
    expertise = _clamp(expertise)

    # ── Education ────────────────────────────────────────────────────────
    education_score = 0
    if education:
        education_score += 50
    else:
        issues.append({"dimension": "education", "severity": "high",
                       "message": "Education section is empty.",
                       "fix": "Add your degree, institution and graduation year."})
    if re.search(r"b\.?tech|b\.?e\.?|bachelor|master|m\.?tech|phd|diploma|degree", edu_text, re.I):
        education_score += 25
    if re.search(r"20\d{2}|19\d{2}", edu_text):
        education_score += 15
    else:
        issues.append({"dimension": "education", "severity": "low",
                       "message": "Education dates are missing.",
                       "fix": "Add start/end or graduation year."})
    if len(edu_text) > 30:
        education_score += 10
    education_score = _clamp(education_score)

    # ── Structure ────────────────────────────────────────────────────────
    structure = 0
    if len(_words(summary)) >= 20:
        structure += 20
    else:
        issues.append({"dimension": "structure", "severity": "medium",
                       "message": "Professional summary is missing or too short.",
                       "fix": "Write a 2–3 sentence summary (20+ words)."})
    if len(skills) >= 5:
        structure += 20
    else:
        issues.append({"dimension": "structure", "severity": "medium",
                       "message": "Skills section needs at least 5 skills.",
                       "fix": "Add role-relevant skills."})
    if experiences:
        structure += 20
    if education:
        structure += 20
    if re.search(r"[\w.+-]+@[\w-]+\.[\w.-]+", all_text):
        structure += 10
    else:
        issues.append({"dimension": "structure", "severity": "high",
                       "message": "No email address detected.",
                       "fix": "Add a professional email in contact details."})
    if len(_words(all_text)) >= 250:
        structure += 10
    structure = _clamp(structure)

    # ── JD compliance (ATS friendliness) ────────────────────────────────
    jd = 0
    lowered = all_text.lower()
    found_headings = sum(1 for h in _HEADINGS if h in lowered)
    jd += int(found_headings / len(_HEADINGS) * 35)
    if len(_words(all_text)) >= 300:
        jd += 15
    if len(_ACTION_VERBS.findall(all_text)) >= 5:
        jd += 15
    filename = (resume.original_filename or "").lower()
    if filename.endswith((".pdf", ".docx", ".doc")):
        jd += 10
    if not re.search(r"\|.*\|", all_text):  # no table-style columns
        jd += 10
    jd_match = None
    if job_description and job_description.strip():
        jd_terms = set(w.lower() for w in _words(job_description) if len(w) > 3)
        resume_terms = set(w.lower() for w in _words(all_text) if len(w) > 3)
        overlap = len(jd_terms & resume_terms) / max(1, len(jd_terms))
        jd_match = _clamp(round(overlap * 100))
        jd += 15
    if found_headings < len(_HEADINGS):
        issues.append({"dimension": "jd_compliance", "severity": "medium",
                       "message": "Some standard section headings are missing.",
                       "fix": "Use clear headings: Summary, Experience, Education, Skills."})
    jd = _clamp(jd)

    # ── Overall (weighted) ───────────────────────────────────────────────
    overall = _clamp(round(
        expertise * 0.30 + education_score * 0.15 + structure * 0.25 + jd * 0.30
    ))

    return {
        "resume_id": resume.id,
        "scores": {
            "expertise": expertise,
            "education": education_score,
            "structure": structure,
            "jd_compliance": jd,
            "overall": overall,
        },
        "jd_match": jd_match,
        "issues": issues,
        "suggestions": [i["fix"] for i in issues[:5]],
    }
