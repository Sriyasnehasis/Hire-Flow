"""
Real profile import from public URLs.

GitHub: uses the public GitHub REST API (no scraping, no invented data).
LinkedIn: reads public profile metadata where available. LinkedIn frequently
blocks automated access — in that case we raise a clear error instead of
returning fabricated data, and the user can paste their profile text instead.
"""

import html
import os
import re

import httpx

_GITHUB_RE = re.compile(r"^https?://(?:www\.)?github\.com/([A-Za-z0-9_.-]+)/?$")
_LINKEDIN_RE = re.compile(r"^https?://(?:www\.)?linkedin\.com/in/([^/?#]+)/?")


def _github_username(url: str) -> str:
    match = _GITHUB_RE.match(url.strip().rstrip("/"))
    if not match:
        raise ValueError("Enter a valid GitHub profile URL, e.g. https://github.com/username")
    return match.group(1)


def _linkedin_slug(url: str) -> str:
    match = _LINKEDIN_RE.match(url.strip())
    if not match:
        raise ValueError("Enter a valid LinkedIn profile URL, e.g. https://www.linkedin.com/in/username")
    return match.group(1)


async def fetch_github_profile(url: str) -> dict:
    """Fetch a real public GitHub profile and its repositories."""
    username = _github_username(url)
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "CareerZene-App",
    }
    token = os.getenv("GITHUB_TOKEN", "")
    if token:
        headers["Authorization"] = f"Bearer {token}"

    async with httpx.AsyncClient(timeout=25, headers=headers, follow_redirects=True) as client:
        profile_res = await client.get(f"https://api.github.com/users/{username}")
        if profile_res.status_code == 404:
            raise ValueError("GitHub user not found. Check the URL.")
        if not profile_res.is_success:
            raise ValueError(f"GitHub returned {profile_res.status_code}. Try again later.")
        profile = profile_res.json()

        repos_res = await client.get(
            f"https://api.github.com/users/{username}/repos",
            params={"sort": "updated", "per_page": 12},
        )
        repos = repos_res.json() if repos_res.is_success and isinstance(repos_res.json(), list) else []

    languages: list[str] = []
    projects = []
    for repo in repos:
        lang = (repo.get("language") or "").strip()
        if lang and lang not in languages:
            languages.append(lang)
        topics = repo.get("topics") or []
        projects.append(
            {
                "name": repo.get("name", ""),
                "description": repo.get("description") or "",
                "link": repo.get("html_url", ""),
                "language": lang,
                "topics": topics[:8],
                "stars": repo.get("stargazers_count", 0),
            }
        )

    # Read READMEs of the most relevant repos to learn real technologies and
    # find profile links the user published (LeetCode, LinkedIn, X, etc.).
    readme_texts: list[str] = []
    for repo in repos[:5]:
        branch = repo.get("default_branch") or "main"
        raw_url = (
            f"https://raw.githubusercontent.com/{username}/{repo['name']}/{branch}/README.md"
        )
        try:
            readme_res = await client.get(raw_url, timeout=10)
            if readme_res.is_success and readme_res.text:
                readme_texts.append(readme_res.text[:3000])
        except Exception:
            continue

    combined_text = " ".join(
        [profile.get("bio") or "", profile.get("blog") or ""]
        + readme_texts
    )
    socials = _extract_socials(combined_text, username)

    return {
        "source": "github",
        "profile_url": profile.get("html_url", ""),
        "username": username,
        "name": profile.get("name") or username,
        "headline": profile.get("bio") or "",
        "email": profile.get("email") or "",
        "company": profile.get("company") or "",
        "location": profile.get("location") or "",
        "blog": profile.get("blog") or "",
        "twitter_username": profile.get("twitter_username") or "",
        "avatar_url": profile.get("avatar_url") or "",
        "followers": profile.get("followers", 0),
        "public_repos": profile.get("public_repos", 0),
        "skills": languages,
        "projects": projects,
        "socials": socials,
        "readme_excerpt": " ".join(readme_texts)[:5000],
    }


def _extract_socials(text: str, username: str) -> list[dict]:
    """Find profile links the user actually published on GitHub."""
    patterns = {
        "LeetCode": r"https?://(?:www\.)?leetcode\.com/[^\s)\]\"'>]+",
        "LinkedIn": r"https?://(?:www\.)?linkedin\.com/in/[^\s)\]\"'>]+",
        "X / Twitter": r"https?://(?:www\.)?(?:twitter|x)\.com/[^\s)\]\"'>]+",
        "StackOverflow": r"https?://(?:www\.)?stackoverflow\.com/users/[^\s)\]\"'>]+",
        "Portfolio": r"https?://[^\s)\]\"'>]*" + re.escape(username) + r"[^\s)\]\"'>]*\.dev",
    }
    found = []
    seen = set()
    for label, pattern in patterns.items():
        for match in re.findall(pattern, text, re.IGNORECASE):
            url = match.rstrip(".,;)")
            if url not in seen:
                seen.add(url)
                found.append({"label": label, "url": url})
    return found[:10]


async def fetch_linkedin_profile(url: str) -> dict:
    """Fetch public LinkedIn profile metadata — never invent details."""
    slug = _linkedin_slug(url)
    profile_url = f"https://www.linkedin.com/in/{slug}/"
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/122.0 Safari/537.36"
        ),
        "Accept-Language": "en-US,en;q=0.9",
    }
    try:
        async with httpx.AsyncClient(timeout=20, headers=headers, follow_redirects=True) as client:
            response = await client.get(profile_url)
    except Exception as exc:
        raise ValueError(f"Could not reach LinkedIn: {exc}")

    final_url = str(response.url)
    blocked = (
        response.status_code != 200
        or "authwall" in final_url
        or "checkpoint" in final_url
        or "/login" in final_url
    )
    if blocked:
        raise ValueError(
            "LinkedIn blocks automated profile access from this server. "
            "Use 'Paste profile text' on the same screen — we'll parse it exactly."
        )

    page = response.text
    title_match = re.search(r'<meta[^>]+property="og:title"[^>]+content="([^"]+)"', page)
    desc_match = re.search(r'<meta[^>]+property="og:description"[^>]+content="([^"]+)"', page)
    name = html.unescape(title_match.group(1)).split(" | ")[0].split(" - ")[0] if title_match else ""
    headline = html.unescape(desc_match.group(1)) if desc_match else ""

    if not name:
        raise ValueError(
            "Could not read this profile's public details. Use 'Paste profile text' instead."
        )

    return {
        "source": "linkedin",
        "profile_url": profile_url,
        "name": name,
        "headline": headline,
        "email": "",
        "location": "",
        "skills": [],
        "experience": [],
        "education": [],
        "projects": [],
    }
