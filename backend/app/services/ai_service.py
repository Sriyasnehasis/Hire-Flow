"""
CareerZene AI Service — Multi-Provider AI Engine

Provider chain (all FREE, no credit card needed):
  1. Google Gemini  (primary)   — gemini-2.5-flash-lite / flash
  2. Groq           (fallback)  — gpt-oss-120b / qwen3.8-27b (current free plan)
  3. Cerebras       (fallback)  — qwen-3.8-27b (very fast free tier)
  4. Cloudflare     (fallback)  — gpt-oss-120b / llama-3.3-70b (10k Neurons/day free)
  5. OpenRouter     (fallback)  — gemma-3-27b:free etc. (50 req/day free)
  6. Rule-based fallback        — always works, no API needed

All AI features (ATS scoring, resume writing, cover letters, skill gap,
interview feedback) route through this unified _call_ai() function.
"""

import os
import re
import json
import logging
import asyncio
from typing import Any

logger = logging.getLogger(__name__)

# ─── 1. Gemini Setup ──────────────────────────────────────────────────────────
_GEMINI_MODELS = [
    "gemini-2.5-flash-lite",   # Primary: best daily quota on free tier
    "gemini-2.5-flash",        # Fallback: stronger reasoning
    "gemini-2.0-flash",        # Stable fallback
]

GEMINI_AVAILABLE = False
try:
    import google.generativeai as genai
    _gemini_key = os.getenv("GEMINI_API_KEY", "")
    if _gemini_key:
        genai.configure(api_key=_gemini_key)
        GEMINI_AVAILABLE = True
        logger.info("✅ Gemini API configured")
    else:
        logger.warning("⚠️  GEMINI_API_KEY not set")
except ImportError:
    logger.warning("⚠️  google-generativeai not installed")

# ─── 2. Groq Setup ────────────────────────────────────────────────────────────
# Sign up FREE at https://console.groq.com — no credit card needed
# Free limits: llama-4-scout → 1000 RPD | llama-3.1-8b → 14,400 RPD
_GROQ_MODELS = [
    # Current free plan (verified 2026) — the old llama-4/3.3 free IDs were retired.
    "openai/gpt-oss-120b",
    "qwen/qwen3.8-27b",
    "openai/gpt-oss-20b",
]

GROQ_AVAILABLE = False
_groq_client = None
try:
    from groq import Groq
    _groq_key = os.getenv("GROQ_API_KEY", "")
    if _groq_key:
        _groq_client = Groq(api_key=_groq_key)
        GROQ_AVAILABLE = True
        logger.info("✅ Groq API configured")
    else:
        logger.warning("⚠️  GROQ_API_KEY not set — Groq fallback disabled")
except ImportError:
    logger.warning("⚠️  groq package not installed. Run: pip install groq")
except TypeError as e:
    logger.warning(f"⚠️  Groq client failed to initialize (httpx version conflict): {e}. Groq fallback disabled.")

# ─── 3. OpenRouter Setup ──────────────────────────────────────────────────────
# Sign up FREE at https://openrouter.ai — free models available (no credit card)
# Free models: google/gemma-3-27b-it:free, mistralai/mistral-7b-instruct:free
_OPENROUTER_MODELS = [
    "google/gemma-3-27b-it:free",          # Google Gemma 3 27B — completely free
    "mistralai/mistral-7b-instruct:free",   # Mistral 7B — completely free
    "meta-llama/llama-3.2-3b-instruct:free", # Llama 3.2 3B — free
]
OPENROUTER_AVAILABLE = False
_openrouter_key = os.getenv("OPENROUTER_API_KEY", "")
if _openrouter_key:
    OPENROUTER_AVAILABLE = True
    logger.info("✅ OpenRouter API configured")
else:
    logger.warning("⚠️  OPENROUTER_API_KEY not set — OpenRouter fallback disabled")

# ─── 4. Cerebras Setup (free tier, fastest inference) ────────────────────
# Get a free key at https://cloud.cerebras.ai  → API Keys
_CEREBRAS_MODELS = ["qwen-3.8-27b"]  # free-tier model per Cerebras docs
CEREBRAS_AVAILABLE = False
_cerebras_key = os.getenv("CEREBRAS_API_KEY", "")
if _cerebras_key:
    CEREBRAS_AVAILABLE = True
    logger.info("✅ Cerebras API configured")
else:
    logger.warning("⚠️  CEREBRAS_API_KEY not set — Cerebras fallback disabled")

# ─── 5. Cloudflare Workers AI (10,000 Neurons/day free) ───────────────────
_CLOUDFLARE_MODELS = [
    "@cf/openai/gpt-oss-120b",
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    "@cf/qwen/qwen3-30b-a3b-fp8",
]
_CF_ACCOUNT_ID = os.getenv("CLOUDFLARE_ACCOUNT_ID", "")
_CF_TOKEN = os.getenv("CLOUDFLARE_API_TOKEN", "")
CLOUDFLARE_AVAILABLE = bool(_CF_ACCOUNT_ID and _CF_TOKEN)
if CLOUDFLARE_AVAILABLE:
    logger.info("✅ Cloudflare Workers AI configured")
else:
    logger.warning("⚠️  Cloudflare credentials not set — Workers AI fallback disabled")


# ─── Internal Helpers ─────────────────────────────────────────────────────────

def _clean_json_response(text: str) -> dict:
    """Strip markdown fences and parse JSON from AI response."""
    text = text.strip()
    text = re.sub(r"^```(?:json)?\s*", "", text)
    text = re.sub(r"\s*```$", "", text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        logger.error(f"Non-JSON AI response: {text[:300]}")
        return {}


async def _call_gemini(prompt: str, expect_json: bool = True) -> dict | str:
    """Try each Gemini model in sequence."""
    last_error = None
    for model_name in _GEMINI_MODELS:
        try:
            model = genai.GenerativeModel(model_name)
            loop = asyncio.get_event_loop()
            response = await loop.run_in_executor(
                None, lambda m=model: m.generate_content(prompt)
            )
            text = response.text.strip()
            logger.info(f"✅ Gemini success: {model_name}")
            return _clean_json_response(text) if expect_json else text
        except Exception as e:
            last_error = e
            logger.warning(f"⚠️  Gemini {model_name} failed: {e}")
    raise last_error or Exception("All Gemini models failed")


async def _call_groq(prompt: str, expect_json: bool = True) -> dict | str:
    """Try each Groq model in sequence (OpenAI-compatible)."""
    last_error = None
    for model_name in _GROQ_MODELS:
        try:
            loop = asyncio.get_event_loop()
            completion = await loop.run_in_executor(
                None,
                lambda m=model_name: _groq_client.chat.completions.create(
                    model=m,
                    messages=[{"role": "user", "content": prompt}],
                    temperature=0.3,
                    max_tokens=2048,
                )
            )
            text = completion.choices[0].message.content.strip()
            logger.info(f"✅ Groq success: {model_name}")
            return _clean_json_response(text) if expect_json else text
        except Exception as e:
            last_error = e
            logger.warning(f"⚠️  Groq {model_name} failed: {e}")
    raise last_error or Exception("All Groq models failed")


async def _call_openrouter(prompt: str, expect_json: bool = True) -> dict | str:
    """Try OpenRouter free models (OpenAI-compatible API)."""
    import httpx
    last_error = None
    for model_name in _OPENROUTER_MODELS:
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                response = await client.post(
                    "https://openrouter.ai/api/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {_openrouter_key}",
                        "HTTP-Referer": "https://careerzene.com",
                        "X-Title": "CareerZene",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": model_name,
                        "messages": [{"role": "user", "content": prompt}],
                        "temperature": 0.3,
                        "max_tokens": 2048,
                    }
                )
                response.raise_for_status()
                text = response.json()["choices"][0]["message"]["content"].strip()
                logger.info(f"✅ OpenRouter success: {model_name}")
                return _clean_json_response(text) if expect_json else text
        except Exception as e:
            last_error = e
            logger.warning(f"⚠️  OpenRouter {model_name} failed: {e}")
    raise last_error or Exception("All OpenRouter models failed")


async def _call_cerebras(prompt: str, expect_json: bool = True) -> dict | str:
    """Cerebras OpenAI-compatible API — very fast, free tier available."""
    import httpx
    last_error = None
    for model_name in _CEREBRAS_MODELS:
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                response = await client.post(
                    "https://api.cerebras.ai/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {_cerebras_key}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": model_name,
                        "messages": [{"role": "user", "content": prompt}],
                        "temperature": 0.3,
                        "max_tokens": 2048,
                    },
                )
                response.raise_for_status()
                text = response.json()["choices"][0]["message"]["content"].strip()
                logger.info(f"✅ Cerebras success: {model_name}")
                return _clean_json_response(text) if expect_json else text
        except Exception as e:
            last_error = e
            logger.warning(f"⚠️  Cerebras {model_name} failed: {e}")
    raise last_error or Exception("All Cerebras models failed")


async def _call_cloudflare(prompt: str, expect_json: bool = True) -> dict | str:
    """Cloudflare Workers AI — strong free models, OpenAI-style output."""
    import httpx
    last_error = None
    for model in _CLOUDFLARE_MODELS:
        try:
            url = (
                f"https://api.cloudflare.com/client/v4/accounts/"
                f"{_CF_ACCOUNT_ID}/ai/run/{model}"
            )
            async with httpx.AsyncClient(timeout=45.0) as client:
                response = await client.post(
                    url,
                    headers={"Authorization": f"Bearer {_CF_TOKEN}"},
                    json={
                        "messages": [{"role": "user", "content": prompt}],
                        "max_tokens": 2048,
                        "temperature": 0.3,
                    },
                )
                response.raise_for_status()
                payload = response.json()
                result = payload.get("result", {})
                text = result.get("response") or ""
                if not text:
                    choices = result.get("choices") or []
                    if choices:
                        text = (choices[0].get("message") or {}).get("content", "")
                if not text:
                    raise ValueError("Empty response from Workers AI")
                logger.info(f"✅ Cloudflare success: {model}")
                return _clean_json_response(text) if expect_json else text
        except Exception as e:
            last_error = e
            logger.warning(f"⚠️  Cloudflare {model} failed: {e}")
    raise last_error or Exception("All Cloudflare models failed")


async def _call_ai(prompt: str, expect_json: bool = True) -> dict | str:
    """
    Unified AI caller — tries providers in order:
    Gemini → Groq → Cerebras → Cloudflare → OpenRouter → raises Exception

    Usage: result = await _call_ai(prompt, expect_json=True)
    """
    # 1. Try Gemini (primary)
    if GEMINI_AVAILABLE:
        try:
            return await _call_gemini(prompt, expect_json)
        except Exception as e:
            logger.warning(f"🔄 Gemini exhausted, switching to Groq: {e}")

    # 2. Try Groq (secondary — fastest, 14400 req/day free)
    if GROQ_AVAILABLE:
        try:
            return await _call_groq(prompt, expect_json)
        except Exception as e:
            logger.warning(f"🔄 Groq exhausted, switching to Cerebras: {e}")

    # 3. Try Cerebras (fast free tier)
    if CEREBRAS_AVAILABLE:
        try:
            return await _call_cerebras(prompt, expect_json)
        except Exception as e:
            logger.warning(f"🔄 Cerebras exhausted, switching to Cloudflare: {e}")

    # 4. Try Cloudflare Workers AI (10k Neurons/day free, strong models)
    if CLOUDFLARE_AVAILABLE:
        try:
            return await _call_cloudflare(prompt, expect_json)
        except Exception as e:
            logger.warning(f"🔄 Cloudflare exhausted, switching to OpenRouter: {e}")

    # 5. Try OpenRouter (tertiary — free models)
    if OPENROUTER_AVAILABLE:
        try:
            return await _call_openrouter(prompt, expect_json)
        except Exception as e:
            logger.warning(f"🔄 OpenRouter failed: {e}")

    raise Exception("All AI providers exhausted. Check API keys.")


# ─── ATS Scorer ──────────────────────────────────────────────────────────────

_SKILL_CATEGORIES = {
    "Frontend": ["react", "javascript", "js", "next.js", "nextjs", "html", "css", "tailwind", "typescript", "ts", "vue", "angular", "svelte"],
    "Backend": ["fastapi", "python", "docker", "node", "nodejs", "django", "flask", "golang", "rust", "java", "spring", "express"],
    "Database": ["postgresql", "postgres", "mongodb", "mongo", "sql", "redis", "firebase", "mysql", "nosql", "dynamodb", "sqlite"],
    "Cloud": ["aws", "docker", "kubernetes", "k8s", "azure", "gcp", "terraform", "devops", "ci/cd", "github actions", "jenkins"],
    "AI_ML": ["machine learning", "ml", "ai", "pytorch", "tensorflow", "nlp", "scikit-learn", "pandas", "numpy", "llm", "langchain"],
}


def _rule_based_ats(resume_text: str, job_description: str) -> dict:
    """Fallback ATS scorer when Gemini is unavailable."""
    resume_lower = resume_text.lower()
    jd_lower = job_description.lower()

    all_keywords = [s for skills in _SKILL_CATEGORIES.values() for s in skills]
    chart_data = {}
    for cat, skills in _SKILL_CATEGORIES.items():
        found = [s for s in skills if s in resume_lower]
        chart_data[cat] = int((len(set(found)) / len(skills)) * 100) if skills else 0

    required_in_jd = list(set([w for w in all_keywords if w in jd_lower]))
    matched_skills = [s for s in required_in_jd if s in resume_lower]
    missing_skills = [s for s in required_in_jd if s not in resume_lower]

    if required_in_jd:
        # Real keyword overlap against a supplied job description.
        score_val = (len(matched_skills) / len(required_in_jd)) * 100
        feedback = f"You match {len(matched_skills)} key skills. "
        if missing_skills:
            feedback += f"Add {' and '.join(missing_skills[:2])} to improve your chances."
        else:
            feedback += "Your profile is an excellent match for this role!"
    else:
        # No JD supplied — never invent a match score. Report a content-coverage
        # signal from the resume itself and say plainly that a JD is needed.
        found = [s for s in all_keywords if s in resume_lower]
        score_val = min(100, len(found) * 4)
        feedback = (
            "Add a job description to get a real JD Match score. "
            f"Your resume currently covers {len(found)} recognised skill keywords."
        )

    return {
        "score": int(score_val),
        "matched_skills": matched_skills[:15],
        "missing_skills": missing_skills[:10],
        "chart_data": chart_data,
        "feedback": feedback,
    }


async def get_ats_score(resume_text: str, job_description: str) -> dict:
    """Score resume against job description using Gemini AI."""
    if not (GEMINI_AVAILABLE or GROQ_AVAILABLE or OPENROUTER_AVAILABLE):
        return _rule_based_ats(resume_text or "", job_description or "")

    prompt = f"""You are an expert ATS (Applicant Tracking System) analyzer.

Analyze this resume against the job description and return a detailed compatibility report.

RESUME:
{resume_text[:3000]}

JOB DESCRIPTION:
{job_description[:2000]}

Return a JSON object with exactly these fields:
{{
  "score": <integer 0-100>,
  "matched_skills": ["skill1", "skill2", ...],
  "missing_skills": ["skill1", "skill2", ...],
  "chart_data": {{
    "Frontend": <0-100>,
    "Backend": <0-100>,
    "Database": <0-100>,
    "Cloud": <0-100>,
    "AI_ML": <0-100>
  }},
  "feedback": "<2-3 sentence actionable feedback>"
}}

Rules:
- Score must reflect true keyword + skill match density
- matched_skills: skills present in BOTH resume and job description (max 15)
- missing_skills: skills in job description NOT in resume (max 10)  
- chart_data: estimate category strength from resume content (0-100 each)
- feedback: specific, actionable improvement tips

Return ONLY valid JSON, no markdown."""

    try:
        result = await _call_ai(prompt, expect_json=True)
        if result and "score" in result:
            result["score"] = max(0, min(100, int(result.get("score", 50))))
            return result
    except Exception as e:
        logger.error(f"Gemini ATS error: {e}")

    return _rule_based_ats(resume_text, job_description)


# ─── AI Resume Writer ─────────────────────────────────────────────────────────

async def generate_resume_content(
    full_name: str,
    profession: str,
    experience: list[dict],
    skills: list[str],
    education: list[dict],
    target_job: str = "",
    template_style: str = "professional",
) -> dict:
    """Generate a complete resume using Gemini AI."""
    if not (GEMINI_AVAILABLE or GROQ_AVAILABLE or OPENROUTER_AVAILABLE):
        return {"error": "Gemini API not configured. Set GEMINI_API_KEY in .env"}

    exp_text = "\n".join(
        f"- {e.get('title', '')} at {e.get('company', '')} ({e.get('duration', '')}): {e.get('description', '')}"
        for e in (experience or [])
    )
    edu_text = "\n".join(
        f"- {e.get('degree', '')} from {e.get('institution', '')} ({e.get('year', '')})"
        for e in (education or [])
    )

    prompt = f"""You are an expert resume writer specializing in ATS-optimized, impactful resumes.

Create a compelling, professional resume for:
- Name: {full_name}
- Target Role: {target_job or profession}
- Style: {template_style}

EXPERIENCE:
{exp_text or "Not provided"}

SKILLS: {', '.join(skills or [])}

EDUCATION:
{edu_text or "Not provided"}

Return a JSON object with these fields:
{{
  "professional_summary": "<3-4 compelling sentences highlighting value proposition>",
  "enhanced_skills": ["skill1", "skill2", ...],
  "experience_bullets": [
    {{
      "company": "...",
      "title": "...",
      "bullets": ["• Achievement 1 with metrics", "• Achievement 2", "• Achievement 3"]
    }}
  ],
  "key_achievements": ["Achievement 1 with metric", "Achievement 2"],
  "ats_keywords": ["keyword1", "keyword2", ...]
}}

Rules:
- Use strong action verbs (Led, Built, Optimized, Delivered, Increased)
- Include quantifiable metrics where possible (improved X by Y%)
- Make it ATS-friendly with relevant keywords
- Keep professional summary punchy and results-focused
- Return ONLY valid JSON"""

    try:
        return await _call_ai(prompt, expect_json=True)
    except Exception as e:
        logger.error(f"Resume generation error: {e}")
        return {"error": str(e)}


# ─── Cover Letter Generator ───────────────────────────────────────────────────

async def generate_cover_letter(
    full_name: str,
    profession: str,
    skills: list[str],
    company_name: str,
    job_title: str,
    job_description: str = "",
    tone: str = "professional",
) -> str:
    """Generate a personalized cover letter using Gemini AI."""
    if not (GEMINI_AVAILABLE or GROQ_AVAILABLE or OPENROUTER_AVAILABLE):
        return f"""Dear Hiring Manager,

I am writing to express my strong interest in the {job_title} position at {company_name}. With my background in {profession} and expertise in {', '.join((skills or [])[:5])}, I am confident in my ability to make a meaningful contribution to your team.

Throughout my career, I have developed strong technical and collaborative skills that align well with your requirements. I am particularly drawn to {company_name}'s mission and believe my experience would allow me to hit the ground running.

I would welcome the opportunity to discuss how my background aligns with your needs. Thank you for considering my application.

Sincerely,
{full_name}"""

    prompt = f"""You are an expert career coach writing a compelling, personalized cover letter.

Write a {tone} cover letter for:
- Applicant: {full_name} ({profession})
- Company: {company_name}
- Role: {job_title}
- Skills: {', '.join(skills or [])}

{f'Job Description Highlights: {job_description[:500]}' if job_description else ''}

Requirements:
- 3-4 paragraphs, 250-350 words total
- Opening: Hook with specific reason for applying to THIS company
- Body: Connect 2-3 specific skills/experiences to role requirements
- Closing: Confident call to action
- Tone: {tone}
- Do NOT use generic phrases like "I am writing to apply"
- Include company name naturally in the letter
- Return ONLY the letter text, no subject line or metadata"""

    try:
        return await _call_ai(prompt, expect_json=False)
    except Exception as e:
        logger.error(f"Cover letter error: {e}")
        return f"Error generating cover letter: {e}"


# ─── Skill Gap Analyzer ───────────────────────────────────────────────────────

async def analyze_skill_gap(
    current_skills: list[str],
    target_role: str,
    experience_years: float = 0,
) -> dict:
    """Analyze skill gaps for a target role using Gemini AI."""
    if not (GEMINI_AVAILABLE or GROQ_AVAILABLE or OPENROUTER_AVAILABLE):
        return {
            "missing_critical": ["Communication", "Problem Solving"],
            "missing_nice_to_have": ["Cloud Experience"],
            "learning_path": [
                {"skill": "Communication", "resources": ["Coursera", "LinkedIn Learning"], "timeline": "1 month"},
            ],
            "market_demand": "High",
            "salary_range": "Not available without API",
            "readiness_score": 65,
        }

    prompt = f"""You are a career advisor with deep knowledge of tech job markets.

Analyze the skill gap for someone transitioning to: {target_role}
Current skills: {', '.join(current_skills or ['None listed'])}
Years of experience: {experience_years}

Return JSON:
{{
  "missing_critical": ["skill1", ...],
  "missing_nice_to_have": ["skill1", ...],
  "learning_path": [
    {{
      "skill": "...",
      "resources": ["Resource 1", "Resource 2"],
      "timeline": "X weeks/months"
    }}
  ],
  "market_demand": "High/Medium/Low",
  "salary_range": "$X - $Y",
  "readiness_score": <0-100>,
  "recommendation": "<2-3 sentence career advice>"
}}

Return ONLY valid JSON."""

    try:
        return await _call_ai(prompt, expect_json=True)
    except Exception as e:
        logger.error(f"Skill gap error: {e}")
        return {"error": str(e)}


# ─── LinkedIn Summary Generator ───────────────────────────────────────────────

async def generate_linkedin_summary(
    full_name: str,
    profession: str,
    skills: list[str],
    experience_years: float = 0,
    achievements: str = "",
) -> str:
    """Generate an optimized LinkedIn About section."""
    if not (GEMINI_AVAILABLE or GROQ_AVAILABLE or OPENROUTER_AVAILABLE):
        return f"{full_name} is a {profession} with {experience_years} years of experience specializing in {', '.join((skills or [])[:5])}."

    prompt = f"""Write an optimized LinkedIn About section for:
- Name: {full_name}
- Role: {profession}
- Experience: {experience_years} years
- Key Skills: {', '.join(skills or [])}
- Achievements: {achievements or 'Not specified'}

Requirements:
- 150-200 words
- First person, conversational but professional
- Hook in first sentence (don't start with "I am")
- Highlight 2-3 key value propositions
- Include a call-to-action at the end
- Include relevant keywords for LinkedIn search
- Return ONLY the summary text"""

    try:
        return await _call_ai(prompt, expect_json=False)
    except Exception as e:
        logger.error(f"LinkedIn summary error: {e}")
        return f"Error: {e}"


async def generate_outreach_email(
    user_name: str,
    user_profession: str,
    user_skills: list[str],
    user_resume_snippet: str,
    contact_name: str,
    contact_company: str,
    contact_title: str,
    past_examples: list[dict] = None
) -> dict:
    """Generate an outreach email using Gemini, learning from past template styles."""
    if not (GEMINI_AVAILABLE or GROQ_AVAILABLE or OPENROUTER_AVAILABLE):
        subject = f"Inquiry regarding open roles at {contact_company} - {user_name}"
        body = (
            f"Dear {contact_name},\n\n"
            f"I hope this email finds you well.\n\n"
            f"My name is {user_name}, and I am a {user_profession} specializing in {', '.join(user_skills[:4])}. "
            f"I have been following {contact_company}'s growth and would love to discuss how my skillset could support your team.\n\n"
            f"Looking forward to hearing from you.\n\n"
            f"Best regards,\n"
            f"{user_name}"
        )
        return {"subject": subject, "body": body}

    few_shot_prompt = ""
    if past_examples:
        few_shot_prompt = "\nHere are examples of previous successful outreach emails for style reference:\n"
        for idx, ex in enumerate(past_examples[:3]):
            few_shot_prompt += f"Example {idx+1}:\nSubject: {ex.get('subject')}\nBody: {ex.get('body')}\n---\n"

    prompt = f"""You are an AI assistant helping a job seeker write a professional outreach email to a recruiter or hiring manager.

Context:
- Job Seeker Name: {user_name}
- Profession: {user_profession}
- Core Skills: {', '.join(user_skills)}
- Resume highlights: {user_resume_snippet[:1000]}

Recipient:
- Name: {contact_name}
- Company: {contact_company}
- Job Title: {contact_title or 'Hiring Coordinator'}
{few_shot_prompt}
Write a concise, compelling email that makes a clear pitch and requests a short intro chat.

Return a JSON object with exactly these fields:
{{
  "subject": "<Compelling, professional email subject line>",
  "body": "<Email body content with proper paragraphs, greetings, and signature>"
}}

Return ONLY valid JSON, no markdown code fences."""

    try:
        result = await _call_ai(prompt, expect_json=True)
        if result and "subject" in result and "body" in result:
            return result
    except Exception as e:
        logger.error(f"Outreach email generation error: {e}")

    return {
        "subject": f"Inquiry regarding open roles at {contact_company} - {user_name}",
        "body": f"Dear {contact_name},\n\nI hope this email finds you well. My name is {user_name}, and I am a {user_profession} interested in opportunities at {contact_company}.\n\nBest regards,\n{user_name}"
    }


async def generate_cover_letter(
    full_name: str,
    profession: str,
    skills: list,
    company_name: str,
    job_title: str,
    job_description: str = "",
    tone: str = "professional",
    resume_context: dict | None = None,
) -> str:
    """Write a specific, evidence-based cover letter from the candidate's real resume."""
    context = resume_context or {}
    real_experience = context.get("experience") or []
    real_projects = context.get("projects") or []
    real_summary = context.get("summary") or ""

    prompt = f"""You are an expert resume and cover-letter writer for top-tier technology companies. Write a tailored cover letter using ONLY the real facts below.

CANDIDATE
- Name: {full_name}
- Profession: {profession}
- Skills: {', '.join(skills or [])}
- Summary: {real_summary}
- Experience: {json.dumps(real_experience[:4], ensure_ascii=False)}
- Projects: {json.dumps(real_projects[:3], ensure_ascii=False)}

TARGET
- Company: {company_name}
- Role: {job_title}
- Job description: {(job_description or '')[:2500]}
- Tone: {tone}

RULES
- 3 short paragraphs, roughly 200-280 words total.
- Paragraph 1: a specific hook about THIS role/company — what about the role or company genuinely interests the candidate. Never start with "I am writing to apply".
- Paragraph 2: pick 2 REAL achievements from the experience/projects above that map to the job description. Include their real metrics where present. Never invent employers, numbers, dates or facts.
- Paragraph 3: concise, confident close with a clear interview call to action.
- Mirror a few exact keywords from the job description where truthful.
- Avoid clichés and buzzwords ("hard working", "team player", "passionate", "go-getter", "world class").
- Do NOT claim the candidate "has followed", "has been inspired by" or "admires" the company unless that is stated in the resume — it is an invented personal claim.
- Address "Dear Hiring Team," and sign off with the candidate's name.
- Return ONLY the letter text as plain text (no markdown, no subject line, no extra commentary)."""

    if GEMINI_AVAILABLE or GROQ_AVAILABLE or OPENROUTER_AVAILABLE:
        try:
            result = await _call_ai(prompt, expect_json=False)
            if result and len(result.strip()) > 50:
                return result.strip()
        except Exception as e:
            logger.error(f"Failed to generate cover letter: {e}")

    # Honest fallback — uses only provided facts, no invented achievements.
    skills_text = ", ".join(skills or []) or "the skills listed in my resume"
    highlight = ""
    if real_experience:
        first = real_experience[0]
        if isinstance(first, dict):
            highlight = f" In my role as {first.get('position', 'a professional')} at {first.get('company', 'my previous company')}, I worked on {first.get('description', 'relevant projects')}." 
    return f"""Dear Hiring Team,

I am interested in the {job_title} position at {company_name}. My background as a {profession} includes {skills_text}.{highlight}

I would welcome the chance to discuss how this experience relates to the requirements for the role.

Thank you for your time and consideration.

Sincerely,
{full_name}"""


async def rewrite_bullet_point(bullet_text: str, role: str) -> list[str]:
    """Rewrite a resume bullet point to make it more professional, ATS-optimized, and metrics-driven."""
    prompt = f"""You are an elite professional resume writer.
Optimize this resume bullet point to make it highly professional, impact-driven, and ATS-optimized.

Original Bullet: \"{bullet_text}\"
Target Role: \"{role}\"

Generate exactly 3 professional variations. Each variation must:
1. Start with a strong action verb (e.g., Architected, Spearheaded, Optimized, Quantified).
2. Incorporate a realistic quantifiable metric (e.g., improved efficiency by 25%, reduced cost by $12K, increased user engagement by 18%).
3. Be concise (1 sentence).

Return a JSON array containing exactly 3 strings:
[
  \"Variation 1...\",
  \"Variation 2...\",
  \"Variation 3...\"
]

Return ONLY valid JSON."""

    if not (GEMINI_AVAILABLE or GROQ_AVAILABLE or OPENROUTER_AVAILABLE):
        return [
            f"Optimized {bullet_text} to improve system efficiency and user satisfaction.",
            f"Spearheaded development of {bullet_text}, leading to improved performance metrics.",
            f"Led team efforts on {bullet_text} and successfully delivered project objectives ahead of schedule."
        ]

    try:
        result = await _call_ai(prompt, expect_json=True)
        if isinstance(result, list) and len(result) >= 3:
            return result[:3]
    except Exception as e:
        logger.error(f"Bullet rewriter error: {e}")

    return [
        f"Optimized {bullet_text} to improve system efficiency and user satisfaction.",
        f"Spearheaded development of {bullet_text}, leading to improved performance metrics.",
        f"Led team efforts on {bullet_text} and successfully delivered project objectives ahead of schedule."
    ]


async def rewrite_resume_section(
    section: str,
    data: Any,
    role: str = "Professional",
    job_description: str | None = None,
) -> dict:
    """
    Rewrite one resume section while preserving its exact structure.

    Returns a dict with a single key matching the section name, e.g.
    {"summary": "..."} or {"experience": [...]} so the editor can apply it
    wholesale. Falls back to the original data when the AI is unavailable.
    """
    key = {
        "summary": "summary",
        "skills": "skills",
        "experience": "experience",
        "projects": "projects",
        "education": "education",
    }.get(section)
    if not key:
        raise ValueError(f"Unsupported section: {section}")

    original = {key: data}
    jd_hint = f"\nTarget job description:\n{job_description[:1500]}\n" if job_description else ""

    prompt = f"""You are an expert resume editor rewriting ONE section of a resume.

Section: {section}
Target role: {role}
{jd_hint}
Current section data (valid JSON):
{json.dumps(original, ensure_ascii=False)}

Rules:
- Keep the EXACT same JSON structure and all keys. Only improve the text values.
- Use strong action verbs, concrete metrics where truthful, and concise professional language.
- For skills: keep it a flat array of skill strings, add role-relevant skills if missing.
- For experience/projects: rewrite only the description/bullets; keep company, dates, titles unchanged.
- Do NOT invent employers, degrees, dates or facts that are not already present.
- Mirror keywords from the job description where they truthfully apply.
- Return ONLY valid JSON with a single key "{key}"; no markdown, no explanation."""

    if not (GEMINI_AVAILABLE or GROQ_AVAILABLE or OPENROUTER_AVAILABLE):
        return original

    try:
        result = await _call_ai(prompt, expect_json=True)
        if isinstance(result, dict) and key in result and result[key]:
            return {key: result[key]}
    except Exception as e:
        logger.error(f"Section rewriter error for {section}: {e}")

    return original
