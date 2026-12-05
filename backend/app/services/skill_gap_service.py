"""Shared, memoised skill-gap analysis.

The analyzer is AI-backed and can return slightly different numbers on every
call. That is fine for a one-off report but confusing when the same tracked
application shows a different match each time it is opened. Reports are cached
by user + resume text + job description so they stay stable until the resume
changes.
"""

import hashlib
import json
import time
from typing import Any

from app.services.ats_analyzer import ats_analyzer

_SKILL_GAP_CACHE_TTL = 3600
_SKILL_GAP_CACHE_MAX = 512
_skill_gap_cache: dict[str, tuple[float, dict]] = {}


def _skill_gap_cache_key(
    user_id: int, resume_text: str, job_description: str
) -> str:
    digest = hashlib.sha256(
        f"{resume_text or ''}\n---\n{job_description or ''}".encode("utf-8")
    ).hexdigest()
    return f"skillgap:{user_id}:{digest}"


async def get_cached_skill_gap_report(
    user: Any, resume_text: str, job_description: str
) -> dict:
    key = _skill_gap_cache_key(user.id, resume_text, job_description)
    now = time.time()
    entry = _skill_gap_cache.get(key)
    if entry and now - entry[0] < _SKILL_GAP_CACHE_TTL:
        return entry[1]

    # Shared cache across workers when Redis is available.
    from app.core.redis_client import redis_client

    cached_raw = redis_client.get(key)
    if cached_raw:
        try:
            cached = json.loads(cached_raw)
            if isinstance(cached, dict) and "overall_match_percentage" in cached:
                _skill_gap_cache[key] = (now, cached)
                return cached
        except (ValueError, TypeError):
            pass

    report = await ats_analyzer.analyze_resume_dynamic(
        resume_text,
        job_description,
        years_of_experience=user.years_of_experience,
        preferred_roles=user.preferred_roles,
    )

    _skill_gap_cache[key] = (now, report)
    redis_client.set(key, json.dumps(report), ex=_SKILL_GAP_CACHE_TTL)
    if len(_skill_gap_cache) > _SKILL_GAP_CACHE_MAX:
        oldest = sorted(_skill_gap_cache.items(), key=lambda item: item[1][0])
        for old_key, _ in oldest[: len(_skill_gap_cache) - _SKILL_GAP_CACHE_MAX]:
            _skill_gap_cache.pop(old_key, None)
    return report
