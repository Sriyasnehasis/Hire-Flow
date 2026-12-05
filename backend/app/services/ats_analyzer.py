"""
ATS Analyzer - Enhanced skill gap analysis and ATS scoring
"""
from typing import List, Dict, Any
from urllib.parse import quote, urlparse
import json
import re

class ATSAnalyzer:
    """Service to analyze resumes for ATS compatibility and skill gaps"""
    
    # Skill categories for comprehensive analysis
    SKILL_CATEGORIES = {
        "Frontend": ["react", "javascript", "js", "next.js", "nextjs", "html", "css", "tailwind", "typescript", "ts", "vue", "angular", "svelte"],
        "Backend": ["fastapi", "python", "docker", "node", "nodejs", "django", "flask", "golang", "rust", "java", "spring", "express"],
        "Database": ["postgresql", "postgres", "mongodb", "mongo", "sql", "redis", "firebase", "mysql", "nosql", "elasticsearch"],
        "Cloud": ["aws", "docker", "kubernetes", "k8s", "azure", "gcp", "terraform", "devops", "ci/cd"],
        "AI_ML": ["machine learning", "ml", "ai", "pytorch", "tensorflow", "nlp", "scikit-learn", "pandas", "numpy", "openai"],
        "DevOps": ["docker", "kubernetes", "jenkins", "gitlab", "github", "ansible", "terraform", "aws", "ci/cd"],
        "Mobile": ["react native", "flutter", "swift", "kotlin", "ios", "android"],
    }
    
    @classmethod
    async def analyze_resume_dynamic(
        cls,
        resume_text: str,
        job_description: str,
        years_of_experience: float = None,
        preferred_roles: List[str] = None
    ) -> Dict[str, Any]:
        """
        Dynamically analyze resume against a job description using Gemini AI.
        Groups skills into context-aware categories and matches them.
        """
        from app.services.ai_service import _call_ai, GEMINI_AVAILABLE, GROQ_AVAILABLE, OPENROUTER_AVAILABLE
        from app.services.ai_service import _rule_based_ats
        
        if not resume_text or not job_description:
            return {
                "overall_match_percentage": 0,
                "matched_keywords": [],
                "missing_keywords": [],
                "category_gaps": {},
                "priority_skills": [],
                "learning_path": {"resources": {}, "total_hours": 0, "estimated_weeks": 0, "recommendation": ""}
            }
            
        # Fallback to rule-based analysis if AI APIs are offline
        if not (GEMINI_AVAILABLE or GROQ_AVAILABLE or OPENROUTER_AVAILABLE):
            rule_based = _rule_based_ats(resume_text, job_description)
            # Adapt schema to match
            category_gaps = {}
            for cat, pct in rule_based.get("chart_data", {}).items():
                category_gaps[cat] = {
                    "job_requires": [cat.lower()],
                    "you_have": [cat.lower()] if pct > 0 else [],
                    "you_need": [] if pct > 0 else [cat.lower()],
                    "gap_percentage": 100 - pct,
                    "match_percentage": pct
                }
            missing = rule_based["missing_skills"]
            return {
                "overall_match_percentage": rule_based["score"],
                "matched_keywords": rule_based["matched_skills"],
                "missing_keywords": missing,
                "category_gaps": category_gaps,
                "priority_skills": missing[:5],
                "learning_path": ATSAnalyzer.generate_learning_path(missing[:5])
            }
            
        experience_info = ""
        if years_of_experience is not None:
            level = "Junior (0-2 years)"
            if years_of_experience >= 6.0:
                level = "Senior (6+ years)"
            elif years_of_experience >= 3.0:
                level = "Mid-Level (3-5 years)"
            experience_info = f"\nCandidate's Target Seniority Level: {level} ({years_of_experience} years of experience)\n"

        roles_info = ""
        if preferred_roles:
            roles_info = f"Candidate's Preferred Roles: {', '.join(preferred_roles)}\n"

        prompt = f"""You are an expert technical recruiter and resume parser.
Analyze the candidate's resume against the job description below.
{experience_info}{roles_info}
JOB DESCRIPTION:
{job_description}

CANDIDATE RESUME:
{resume_text}

CRITICAL INSTRUCTION FOR SCORING & RECOMMENDATION:
Tailor the evaluation, scoring, gap analysis, and recommendations specifically to the candidate's Target Seniority Level.
- If the Target Seniority Level is Junior: Evaluate them relative to entry-level/junior expectations. Do not penalize them for lacking advanced leadership, complex system architecture design, or extensive years of specialization. Focus on their core foundational skills, quick learning ability, hands-on coding, and matching the baseline requirements.
- If the Target Seniority Level is Senior: Evaluate them strictly. Check for senior-level responsibilities like system design, architecture, project leading, mentorship, and high-level domain expertise.
- Adjust the `overall_match_percentage` to reflect how well their resume qualifies them *for their experience level* for this job.

Analyze the skills required for the job and match them against the candidate's resume.
1. Group the extracted skills into 3-5 logical categories (e.g. Core Domain Skills, Software & Tools, Soft Skills, Leadership & Management, etc.) that are contextual and highly relevant to this specific job.
2. For each category:
   - Identify the skills required by the job.
   - Identify which of those skills the candidate already has in their resume.
   - Identify which of those skills the candidate is missing.
   - Compute the gap percentage (missing count / required count * 100).
3. Compute an overall match percentage (0-100) based on all matched vs required skills.
4. List the top 3-5 priority skills the candidate needs to learn to bridge the gaps.
5. Create a mini learning path with estimated learning hours and online course recommendation.

Format the response in JSON with exactly this structure:
{{
  "overall_match_percentage": <int 0-100>,
  "matched_keywords": ["skill1", "skill2", ...],
  "missing_keywords": ["skill3", "skill4", ...],
  "category_gaps": {{
    "Category Name (e.g., Domain Expertise)": {{
      "job_requires": ["skill1", "skill3"],
      "you_have": ["skill1"],
      "you_need": ["skill3"],
      "gap_percentage": 50,
      "match_percentage": 50
    }},
    ...
  }},
  "priority_skills": ["skill3", ...],
  "learning_path": {{
    "resources": {{
      "skill3": {{
        "platform": "<specific provider, e.g. Coursera, edX, Udemy>",
        "hours": 10,
        "url": "<direct course page URL, not a homepage>"
      }}
    }},
    "total_hours": <int hours>,
    "estimated_weeks": <int weeks>,
    "recommendation": "<1 sentence overall recommendation>"
  }}
}}

Return ONLY valid JSON. Do not write any markdown blocks (like ```json) or extra text.
For every learning resource, use a specific course platform and a direct course URL.
Never use placeholders such as "Online Course" or a homepage URL.
"""
        try:
            result = await _call_ai(prompt, expect_json=True)
            if isinstance(result, dict) and "overall_match_percentage" in result:
                # The model sometimes returns placeholder courses ("Online
                # Course" with a homepage URL) or omits the learning path.
                # Normalise to concrete catalog resources so the "what to
                # learn next" panel always has a real, clickable course.
                return ATSAnalyzer._ensure_concrete_learning_path(result)
        except Exception as e:
            print(f"[AI ATS ANALYZER ERROR] Dynamic analysis failed: {e}")
            
        # Graceful fallback to rule-based if anything goes wrong
        rule_based = _rule_based_ats(resume_text, job_description)
        category_gaps = {}
        for cat, pct in rule_based.get("chart_data", {}).items():
            category_gaps[cat] = {
                "job_requires": [cat.lower()],
                "you_have": [cat.lower()] if pct > 0 else [],
                "you_need": [] if pct > 0 else [cat.lower()],
                "gap_percentage": 100 - pct,
                "match_percentage": pct
            }
        missing = rule_based["missing_skills"]
        return {
            "overall_match_percentage": rule_based["score"],
            "matched_keywords": rule_based["matched_skills"],
            "missing_keywords": missing,
            "category_gaps": category_gaps,
            "priority_skills": missing[:5],
            "learning_path": ATSAnalyzer.generate_learning_path(missing[:5])
        }

    @staticmethod
    def analyze_resume(
        resume_text: str,
        job_description: str = None
    ) -> Dict[str, Any]:
        """
        Comprehensive resume analysis with skill gaps
        """
        if not resume_text:
            return {"ats_score": 0, "feedback": [], "keywords_found": [], "keywords_missing": [], "formatting_issues": [], "suggestions": []}
        
        # Normalize text
        resume_lower = resume_text.lower()
        job_lower = job_description.lower() if job_description else ""
        
        # Extract skills from resume
        resume_skills = ATSAnalyzer._extract_skills(resume_lower)
        
        # If we have job description, compare
        if job_description:
            job_skills = ATSAnalyzer._extract_skills(job_lower)
            matched = [s for s in job_skills if s in resume_skills]
            missing = [s for s in job_skills if s not in resume_skills]
            match_score = int((len(matched) / len(job_skills) * 100)) if job_skills else 0
        else:
            matched = []
            missing = []
            match_score = 50
        
        # Check formatting compliance
        formatting_issues = ATSAnalyzer.check_formatting_compliance(resume_text)
        
        # Generate suggestions
        suggestions = ATSAnalyzer.generate_ats_improvement_suggestions(missing, match_score)
        
        return {
            "ats_score": match_score,
            "feedback": [f"Found {len(matched)} matching skills"] if matched else ["No skill matches found"],
            "keywords_found": matched,
            "keywords_missing": missing,
            "formatting_issues": formatting_issues["issues"],
            "suggestions": suggestions
        }
    
    @staticmethod
    def extract_keywords_from_job(job_description: str) -> List[str]:
        """Extract important keywords from job description"""
        if not job_description:
            return []
        
        keywords = []
        job_lower = job_description.lower()
        
        # Extract all skills mentioned
        for category, skills in ATSAnalyzer.SKILL_CATEGORIES.items():
            for skill in skills:
                if skill in job_lower:
                    keywords.append(skill)
        
        # Extract educational requirements
        edu_keywords = ["bachelor", "master", "phd", "degree", "certification"]
        for edu in edu_keywords:
            if edu in job_lower:
                keywords.append(edu)
        
        return list(set(keywords))  # Remove duplicates
    
    @staticmethod
    def check_formatting_compliance(resume_text: str) -> Dict[str, Any]:
        """
        Check if resume meets ATS formatting requirements
        """
        issues = []
        compliance_score = 100
        
        # Check for proper sections
        required_sections = ["education", "experience", "about", "skills"]
        for section in required_sections:
            if section not in resume_text.lower():
                issues.append(f"Missing '{section}' section")
                compliance_score -= 10
        
        # Check for problematic characters
        if any(char in resume_text for char in ["📌", "🎯", "✨"]):
            issues.append("Remove emoji - ATS systems may not parse them")
            compliance_score -= 5
        
        # Check length
        if len(resume_text.strip()) < 300:
            issues.append("Resume seems too short - add more details")
            compliance_score -= 10
        elif len(resume_text.strip()) > 5000:
            issues.append("Resume seems too long - try to condense")
            compliance_score -= 5
        
        return {
            "is_ats_compliant": compliance_score >= 80,
            "issues": issues,
            "compliance_score": max(0, compliance_score)
        }
    
    @staticmethod
    def calculate_keyword_match(
        resume_text: str,
        job_description: str
    ) -> Dict[str, Any]:
        """Calculate keyword match percentage between resume and job"""
        if not resume_text or not job_description:
            return {"match_percentage": 0, "matched_keywords": [], "missing_keywords": []}
        
        resume_lower = resume_text.lower()
        job_lower = job_description.lower()
        
        # Extract skills from job
        job_skills = ATSAnalyzer._extract_skills(job_lower)
        
        # Check which are in resume
        matched = [skill for skill in job_skills if skill in resume_lower]
        missing = [skill for skill in job_skills if skill not in resume_lower]
        
        match_percentage = int((len(matched) / len(job_skills) * 100)) if job_skills else 0
        
        return {
            "match_percentage": match_percentage,
            "matched_keywords": matched,
            "missing_keywords": missing,
            "total_required_skills": len(job_skills),
            "matched_count": len(matched)
        }
    
    @staticmethod
    def calculate_skill_gaps(
        resume_text: str,
        job_description: str
    ) -> Dict[str, Any]:
        """
        Calculate detailed skill gaps per category
        """
        resume_lower = resume_text.lower()
        job_lower = job_description.lower()
        
        gaps = {}
        
        for category, skills in ATSAnalyzer.SKILL_CATEGORIES.items():
            resume_skills_in_cat = [s for s in skills if s in resume_lower]
            job_skills_in_cat = [s for s in skills if s in job_lower]
            
            missing_in_cat = [s for s in job_skills_in_cat if s not in resume_lower]
            
            gap_percentage = 0
            if job_skills_in_cat:
                gap_percentage = int((len(missing_in_cat) / len(job_skills_in_cat)) * 100)
            
            gaps[category] = {
                "job_requires": job_skills_in_cat,
                "you_have": resume_skills_in_cat,
                "you_need": missing_in_cat,
                "gap_percentage": gap_percentage,
                "match_percentage": 100 - gap_percentage if job_skills_in_cat else 0
            }
        
        return {
            "category_gaps": gaps,
            "priority_skills": ATSAnalyzer._identify_priority_skills(gaps),
            "ats_score": ATSAnalyzer._calculate_overall_score(gaps)
        }
    
    @staticmethod
    def generate_ats_improvement_suggestions(
        missing_keywords: List[str] = None,
        match_score: int = 0
    ) -> List[str]:
        """Generate specific suggestions to improve ATS score"""
        suggestions = []
        
        if match_score < 50:
            suggestions.append("⚠️ Major skill gap detected. Consider adding key required skills.")
        elif match_score < 75:
            suggestions.append("Your skills are moderately aligned. Add missing technologies to improve match.")
        
        if missing_keywords:
            if len(missing_keywords) > 0:
                suggestions.append(f"Priority: Add '{missing_keywords[0]}' to your resume")
            if len(missing_keywords) > 1:
                suggestions.append(f"Also mention: '{missing_keywords[1]}' if you have experience")
        
        suggestions.append("✅ Use keywords from job description in your resume")
        suggestions.append("✅ Replace bullet points with specific metric results")
        
        return suggestions
    
    @staticmethod
    def _is_generic_resource(resource: Any) -> bool:
        """True when a resource is a placeholder rather than a real course."""
        if not isinstance(resource, dict):
            return True
        platform = str(resource.get("platform") or "").strip().lower()
        url = str(resource.get("url") or "").strip()
        if not url:
            return True
        try:
            parsed = urlparse(url)
        except ValueError:
            return True
        if parsed.scheme not in {"http", "https"}:
            return True
        # A bare domain (path "" or "/") is a homepage, not a course.
        if parsed.path in {"", "/"}:
            return True
        generic_platforms = {
            "online course",
            "online courses",
            "course",
            "courses",
            "mooc",
            "moocs",
            "online learning",
            "e-learning",
            "elearning",
            "self-paced course",
            "video course",
        }
        return platform in generic_platforms

    @staticmethod
    def _ensure_concrete_learning_path(result: Dict[str, Any]) -> Dict[str, Any]:
        """
        Replace placeholder AI resources with curated, specific courses.

        Models often copy the prompt's example verbatim ("Online Course" plus a
        homepage URL). Swapping those for the deterministic catalog keeps every
        priority skill actionable while preserving genuinely specific links.
        """
        learning = result.get("learning_path") or {}
        priorities = [
            str(skill).strip()
            for skill in (
                result.get("priority_skills")
                or result.get("missing_keywords")
                or []
            )
            if str(skill).strip()
        ][:5]
        catalog = ATSAnalyzer.generate_learning_path(priorities)["resources"]
        catalog_by_lower = {key.lower(): value for key, value in catalog.items()}

        merged: Dict[str, Any] = {}
        for skill, resource in (learning.get("resources") or {}).items():
            key = str(skill).strip()
            if ATSAnalyzer._is_generic_resource(resource):
                merged[key] = (
                    catalog.get(key)
                    or catalog_by_lower.get(key.lower())
                    or resource
                )
            else:
                merged[key] = resource

        # Guarantee a resource for every priority skill even when the model
        # omitted one from its learning path.
        for skill in priorities:
            if skill not in merged:
                merged[skill] = catalog.get(skill) or catalog_by_lower.get(
                    skill.lower()
                )

        merged = {key: value for key, value in merged.items() if value}
        if not merged:
            result["learning_path"] = ATSAnalyzer.generate_learning_path(priorities)
            return result

        total_hours = sum(
            int((resource or {}).get("hours") or 0)
            for resource in merged.values()
        )
        result["learning_path"] = {
            **learning,
            "resources": merged,
            "total_hours": total_hours,
            "estimated_weeks": max(1, round(total_hours / 10)) if total_hours else 0,
        }
        if not result["learning_path"].get("recommendation"):
            weeks = result["learning_path"]["estimated_weeks"]
            result["learning_path"]["recommendation"] = (
                f"Start with {', '.join(priorities[:3])} — about {weeks} "
                "week(s) at 10 hours per week."
            )
        return result

    @staticmethod
    def generate_learning_path(missing_skills: List[str]) -> Dict[str, Any]:
        """
        Build a concrete, prioritized learning plan for the missing skills.

        Every skill gets a resource: a curated course where we know a good one,
        otherwise a search link on Coursera. That keeps the plan useful for any
        industry instead of only the handful of tech skills we hardcoded before.
        """
        skill_resources = {
            # Languages
            "python": {"platform": "Codecademy", "hours": 10, "url": "https://www.codecademy.com/learn/learn-python-3"},
            "java": {"platform": "Codecademy", "hours": 12, "url": "https://www.codecademy.com/learn/learn-java"},
            "javascript": {"platform": "freeCodeCamp", "hours": 12, "url": "https://www.freecodecamp.org/learn/javascript-algorithms-and-data-structures/"},
            "typescript": {"platform": "TypeScript Docs", "hours": 8, "url": "https://www.typescriptlang.org/docs/handbook/intro.html"},
            "golang": {"platform": "Go Tour", "hours": 10, "url": "https://go.dev/tour/"},
            "rust": {"platform": "Rust Book", "hours": 14, "url": "https://doc.rust-lang.org/book/"},
            "sql": {"platform": "SQLBolt", "hours": 6, "url": "https://sqlbolt.com/"},
            # Frontend
            "react": {"platform": "freeCodeCamp", "hours": 15, "url": "https://www.freecodecamp.org/learn/front-end-development-libraries/react/"},
            "next.js": {"platform": "Next.js Learn", "hours": 10, "url": "https://nextjs.org/learn"},
            "html": {"platform": "freeCodeCamp", "hours": 6, "url": "https://www.freecodecamp.org/learn/responsive-web-design/"},
            "css": {"platform": "freeCodeCamp", "hours": 8, "url": "https://www.freecodecamp.org/learn/responsive-web-design/"},
            "tailwind": {"platform": "Tailwind Docs", "hours": 5, "url": "https://tailwindcss.com/docs"},
            "figma": {"platform": "Figma Learn", "hours": 8, "url": "https://help.figma.com/hc/en-us/categories/360002051613-Getting-started"},
            # Backend / data
            "fastapi": {"platform": "FastAPI Docs", "hours": 12, "url": "https://fastapi.tiangolo.com/"},
            "django": {"platform": "Django Tutorial", "hours": 14, "url": "https://docs.djangoproject.com/en/stable/intro/tutorial01/"},
            "flask": {"platform": "Flask Docs", "hours": 8, "url": "https://flask.palletsprojects.com/"},
            "node.js": {"platform": "Node.js Learn", "hours": 10, "url": "https://nodejs.org/en/learn"},
            "graphql": {"platform": "GraphQL Learn", "hours": 8, "url": "https://graphql.org/learn/"},
            "postgresql": {"platform": "PostgreSQL Docs", "hours": 8, "url": "https://www.postgresql.org/docs/"},
            "mysql": {"platform": "MySQL Tutorial", "hours": 6, "url": "https://dev.mysql.com/doc/refman/8.0/en/tutorial.html"},
            "mongodb": {"platform": "MongoDB University", "hours": 6, "url": "https://university.mongodb.com/"},
            "redis": {"platform": "Redis University", "hours": 6, "url": "https://university.redis.com/"},
            # Cloud / DevOps
            "docker": {"platform": "Docker Docs", "hours": 8, "url": "https://docs.docker.com/get-started/"},
            "kubernetes": {"platform": "Kubernetes Tutorials", "hours": 20, "url": "https://kubernetes.io/docs/tutorials/"},
            "aws": {"platform": "AWS Skill Builder", "hours": 16, "url": "https://skillbuilder.aws/"},
            "azure": {"platform": "Microsoft Learn", "hours": 14, "url": "https://learn.microsoft.com/en-us/training/azure/"},
            "gcp": {"platform": "Google Cloud Training", "hours": 14, "url": "https://cloud.google.com/training"},
            "terraform": {"platform": "HashiCorp Learn", "hours": 10, "url": "https://developer.hashicorp.com/terraform/tutorials"},
            "ci/cd": {"platform": "GitHub Actions Docs", "hours": 6, "url": "https://docs.github.com/en/actions"},
            "linux": {"platform": "Linux Journey", "hours": 10, "url": "https://linuxjourney.com/"},
            "git": {"platform": "Git Docs", "hours": 5, "url": "https://git-scm.com/book/en/v2"},
            # Data / AI
            "machine learning": {"platform": "Coursera", "hours": 24, "url": "https://www.coursera.org/learn/machine-learning"},
            "deep learning": {"platform": "DeepLearning.AI", "hours": 24, "url": "https://www.coursera.org/specializations/deep-learning"},
            "pytorch": {"platform": "PyTorch Tutorials", "hours": 12, "url": "https://pytorch.org/tutorials/"},
            "tensorflow": {"platform": "TensorFlow Learn", "hours": 12, "url": "https://www.tensorflow.org/learn"},
            "pandas": {"platform": "Pandas Docs", "hours": 8, "url": "https://pandas.pydata.org/docs/user_guide/10min.html"},
            "numpy": {"platform": "NumPy Learn", "hours": 6, "url": "https://numpy.org/learn/"},
            "data analysis": {"platform": "Google Data Analytics", "hours": 20, "url": "https://www.coursera.org/professional-certificates/google-data-analytics"},
            "power bi": {"platform": "Microsoft Learn", "hours": 10, "url": "https://learn.microsoft.com/en-us/training/powerplatform/power-bi/"},
            "tableau": {"platform": "Tableau Training", "hours": 10, "url": "https://www.tableau.com/learn/training"},
            "excel": {"platform": "Excel Easy", "hours": 8, "url": "https://www.excel-easy.com/"},
            # Business / product / marketing / finance
            "product management": {"platform": "Coursera", "hours": 16, "url": "https://www.coursera.org/learn/uva-darden-digital-product-management"},
            "project management": {"platform": "Google Project Management", "hours": 18, "url": "https://www.coursera.org/professional-certificates/google-project-management"},
            "agile": {"platform": "Atlassian Agile Coach", "hours": 8, "url": "https://www.atlassian.com/agile"},
            "scrum": {"platform": "Scrum.org", "hours": 8, "url": "https://www.scrum.org/resources/what-is-scrum"},
            "seo": {"platform": "Google SEO Guide", "hours": 8, "url": "https://developers.google.com/search/docs/fundamentals/seo-starter-guide"},
            "digital marketing": {"platform": "Google Digital Garage", "hours": 12, "url": "https://learndigital.withgoogle.com/digitalgarage"},
            "content marketing": {"platform": "HubSpot Academy", "hours": 10, "url": "https://academy.hubspot.com/courses/content-marketing"},
            "salesforce": {"platform": "Trailhead", "hours": 12, "url": "https://trailhead.salesforce.com/"},
            "accounting": {"platform": "Coursera", "hours": 16, "url": "https://www.coursera.org/learn/accounting-finance"},
            "financial modeling": {"platform": "CFI", "hours": 18, "url": "https://corporatefinanceinstitute.com/collections/financial-modeling-valuation/"},
            # Soft skills
            "communication": {"platform": "Coursera", "hours": 8, "url": "https://www.coursera.org/learn/communication-skills"},
            "leadership": {"platform": "Coursera", "hours": 10, "url": "https://www.coursera.org/learn/leadership-skills"},
            "public speaking": {"platform": "Toastmasters", "hours": 8, "url": "https://www.toastmasters.org/resources/public-speaking-tips"},
            "negotiation": {"platform": "Coursera", "hours": 8, "url": "https://www.coursera.org/learn/negotiation"},
        }

        resources = {}
        total_hours = 0
        ordered_skills = [s for s in missing_skills if s and s.strip()][:5]
        for skill in ordered_skills:
            key = skill.lower().strip()
            resource = skill_resources.get(key)
            if not resource:
                # Unknown skill: still give a real, clickable way to start.
                resource = {
                    "platform": "Coursera search",
                    "hours": 8,
                    "url": f"https://www.coursera.org/search?query={quote(skill)}",
                }
            resources[skill] = resource
            total_hours += resource["hours"]

        # Estimate weeks (assuming ~10 hours/week of study).
        estimated_weeks = max(1, round(total_hours / 10)) if total_hours else 0

        if ordered_skills:
            recommendation = (
                f"Learn {', '.join(ordered_skills[:3])} first — about "
                f"{estimated_weeks} week(s) at 10 hours per week."
            )
        else:
            recommendation = "No priority skills missing for this role — keep your resume current."

        return {
            "resources": resources,
            "total_hours": total_hours,
            "estimated_weeks": estimated_weeks,
            "recommendation": recommendation,
        }
    
    @staticmethod
    def _extract_skills(text: str) -> List[str]:
        """Helper to extract all skills from text"""
        skills = []
        text_lower = text.lower()
        
        for category, skill_list in ATSAnalyzer.SKILL_CATEGORIES.items():
            for skill in skill_list:
                if skill in text_lower:
                    skills.append(skill)
        
        return list(set(skills))  # Remove duplicates
    
    @staticmethod
    def _identify_priority_skills(gaps: Dict) -> List[str]:
        """Identify which skills to prioritize learning"""
        priority = []
        
        for category, gap_info in gaps.items():
            if gap_info["gap_percentage"] > 50 and gap_info["you_need"]:
                # High gap in this category
                priority.extend(gap_info["you_need"][:2])  # Top 2 skills per category
        
        return priority[:5]  # Return top 5 priorities
    
    @staticmethod
    def _calculate_overall_score(gaps: Dict) -> int:
        """Calculate overall ATS score from category gaps"""
        if not gaps:
            return 0
        
        total_match = sum(gap_info["match_percentage"] for gap_info in gaps.values())
        return int(total_match / len(gaps))


# Singleton instance
ats_analyzer = ATSAnalyzer()
