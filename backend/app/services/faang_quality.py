"""
FAANG/MAANG-oriented resume quality analysis.

Grounded in current (2025-2026) guidance from Google's careers advice and
recruiter/resume research: impact over duties, quantified results (XYZ/PAR),
strong action verbs, technical specificity, ATS-safe structure, and genuine
scope/leadership signals. This engine is deterministic and explainable —
every point maps to a concrete fix the user can apply in the editor.
"""

import re
from typing import Any, Dict, List

_ACTION_VERBS = {
    "achieved", "architected", "automated", "built", "created", "delivered",
    "designed", "developed", "drove", "engineered", "improved", "increased",
    "launched", "led", "managed", "mentored", "migrated", "optimized",
    "owned", "reduced", "scaled", "shipped", "spearheaded", "streamlined",
    "launched", "implemented", "introduced", "negotiated", "partnered",
}
_BUZZWORDS = [
    "hard working", "team player", "go-getter", "out of the box", "thinker",
    "passionate", "dynamic", "results oriented", "detail oriented", "guru",
    "ninja", "rockstar", "synergy", "best in class", "world class",
]
_LEADERSHIP = re.compile(
    r"\b(led|lead|mentored|managed|owned|drove|spearheaded|scaled|"
    r"cross.functional|stakeholders?|team of|directed)\b",
    re.I,
)
_QUANT = re.compile(r"(\d+\s?%|\$\s?\d|\b\d[\d,.]*\s*(k|m|b|x|users|customers|requests|qps|revenue|latency|ms|seconds|hours|days|team|engineers|services|nodes|tb|gb)\b)", re.I)
_TECH = re.compile(
    r"\b(python|java|c\+\+|golang|go|rust|typescript|javascript|react|node|"
    r"sql|postgres|mysql|redis|kafka|spark|aws|gcp|azure|kubernetes|docker|"
    r"terraform|graphql|api|microservices|distributed|system design|ml|llm|"
    r"ci/cd|linux|git|django|spring|flask|fastapi)\b",
    re.I,
)


def _bullets(sections: Dict[str, Any]) -> List[str]:
    out: List[str] = []
    for exp in sections.get("experience") or []:
        if not isinstance(exp, dict):
            continue
        desc = exp.get("description") or ""
        if isinstance(desc, list):
            out += [str(b) for b in desc if str(b).strip()]
        elif isinstance(desc, str):
            out += [line.strip("•- \t") for line in desc.split("\n") if line.strip()]
    for proj in sections.get("projects") or []:
        if not isinstance(proj, dict):
            continue
        desc = proj.get("description") or ""
        if isinstance(desc, list):
            out += [str(b) for b in desc if str(b).strip()]
        elif isinstance(desc, str):
            out += [line.strip("•- \t") for line in desc.split("\n") if line.strip()]
    return [b for b in out if len(b) > 10]


def analyze_faang_quality(sections: Dict[str, Any], job_description: str = "") -> Dict[str, Any]:
    bullets = _bullets(sections)
    issues: List[Dict[str, str]] = []

    # 1. Impact quantification (biggest signal for FAANG screening)
    quantified = sum(1 for b in bullets if _QUANT.search(b))
    impact = int((quantified / len(bullets)) * 100) if bullets else 0
    if bullets and impact < 60:
        issues.append({
            "dimension": "impact",
            "severity": "high",
            "message": f"Only {quantified}/{len(bullets)} bullets contain measurable results.",
            "fix": "Add numbers: % improvement, $ saved, QPS, users, latency, team size.",
        })

    # 2. Action verbs / PAR structure
    strong = sum(
        1 for b in bullets
        if re.match(r"\s*[A-Za-z]+", b) and b.split()[0].lower().strip(".,") in _ACTION_VERBS
    )
    verbs = int((strong / len(bullets)) * 100) if bullets else 0
    if bullets and verbs < 70:
        issues.append({
            "dimension": "action_verbs",
            "severity": "medium",
            "message": "Many bullets start with weak or passive phrasing.",
            "fix": "Start each bullet with a strong verb: Built, Scaled, Reduced, Led.",
        })

    # 3. Technical specificity
    text = " ".join(bullets) + " " + " ".join(str(s) for s in (sections.get("skills") or []))
    tech_hits = len(set(m.lower() for m in _TECH.findall(text)))
    specificity = min(100, tech_hits * 10)
    if tech_hits < 6:
        issues.append({
            "dimension": "specificity",
            "severity": "medium",
            "message": "Resume lacks concrete technology/system detail.",
            "fix": "Name the languages, systems, and scale you actually worked with.",
        })

    # 4. Buzzword discipline
    buzz_hits = [w for w in _BUZZWORDS if w in text.lower()]
    buzz = max(0, 100 - len(buzz_hits) * 20)
    if buzz_hits:
        issues.append({
            "dimension": "buzzwords",
            "severity": "low",
            "message": f"Generic buzzwords found: {', '.join(buzz_hits[:3])}.",
            "fix": "Replace adjectives with evidence and results.",
        })

    # 5. Scope / leadership signals (increasingly weighted for senior roles)
    scope_hits = len(_LEADERSHIP.findall(text))
    scope = min(100, scope_hits * 20)
    if scope_hits == 0:
        issues.append({
            "dimension": "scope",
            "severity": "info",
            "message": "No leadership or ownership signals detected.",
            "fix": "If true, mention ownership, mentoring, or cross-functional impact.",
        })

    # 6. JD terminology alignment (when JD supplied)
    jd_alignment = None
    if job_description and job_description.strip():
        jd_terms = set(w.lower() for w in re.findall(r"\b\w{4,}\b", job_description))
        resume_terms = set(w.lower() for w in re.findall(r"\b\w{4,}\b", text))
        overlap = len(jd_terms & resume_terms) / max(1, len(jd_terms))
        jd_alignment = min(100, int(overlap * 100))
        if jd_alignment < 45:
            issues.append({
                "dimension": "jd_alignment",
                "severity": "high",
                "message": f"Only {jd_alignment}% of job-description terminology appears in the resume.",
                "fix": "Mirror the JD's exact skill/keyword phrasing where truthful.",
            })

    dimensions = [impact, verbs, specificity, buzz, scope]
    if jd_alignment is not None:
        dimensions.append(jd_alignment)
    overall = int(sum(dimensions) / len(dimensions))

    return {
        "overall": overall,
        "dimensions": {
            "impact": impact,
            "action_verbs": verbs,
            "technical_specificity": specificity,
            "buzzword_discipline": buzz,
            "scope_leadership": scope,
            "jd_alignment": jd_alignment,
        },
        "bullets_analyzed": len(bullets),
        "quantified_bullets": quantified,
        "issues": issues,
        "benchmark": "FAANG/MAANG 2026: outcomes > duties, quantified impact, technical specificity, ATS-safe structure",
    }
