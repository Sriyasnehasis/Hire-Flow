"""
Resume parsing service - extracts text and data from PDF/DOCX files
"""
import io
import json
import re
from typing import Dict, List, Any, Optional

try:
    import pdfplumber
except ImportError:
    pdfplumber = None

try:
    from docx import Document
except ImportError:
    Document = None


class ResumeParsing:
    """Service to parse resume files and extract information"""
    
    @staticmethod
    async def parse_pdf(file_content: bytes) -> str:
        """
        Parse PDF resume and extract raw text
        """
        if not pdfplumber:
            raise ImportError("pdfplumber not available. Install with: pip install pdfplumber")
        
        try:
            text = ""
            with pdfplumber.open(io.BytesIO(file_content)) as pdf:
                for page in pdf.pages:
                    text += page.extract_text() + "\n"
            return text.strip()
        except Exception as e:
            raise ValueError(f"Failed to parse PDF: {str(e)}")
    
    @staticmethod
    async def parse_docx(file_content: bytes) -> str:
        """
        Parse DOCX resume and extract raw text
        """
        if not Document:
            raise ImportError("python-docx not available. Install with: pip install python-docx")
        
        try:
            text = ""
            doc = Document(io.BytesIO(file_content))
            for paragraph in doc.paragraphs:
                text += paragraph.text + "\n"
            return text.strip()
        except Exception as e:
            raise ValueError(f"Failed to parse DOCX: {str(e)}")
    
    @staticmethod
    def extract_structured_data(text: str) -> Dict[str, Any]:
        """
        Extract structured information from resume text using regex patterns
        """
        parsed = {
            "education": [],
            "experience": [],
            "skills": [],
            "certifications": []
        }
        
        lines = text.split('\n')
        
        # Extract skills (look for common patterns like "Skills:", "Technical Skills:", etc.)
        skills_section = ResumeParsing._extract_section(text, ['skills', 'technical skills', 'competencies', 'expertise'])
        if skills_section:
            # Split by comma, semicolon, or newline and clean
            skill_items = re.split('[,;\n]', skills_section)
            parsed["skills"] = [s.strip() for s in skill_items if s.strip() and len(s.strip()) > 2]
        
        # Extract education (look for degree keywords)
        education_section = ResumeParsing._extract_section(text, ['education', 'academic', 'degree', 'qualification'])
        if education_section:
            # Extract degree names
            degree_pattern = r'(Bachelor|Master|PhD|B\.S\.|M\.S\.|B\.A\.|M\.A\.|MBA|B\.Tech|M\.Tech|BSc|MSc|BS|MS|BA|MA)[\s\w\s\.,&()]+'
            degrees = re.findall(degree_pattern, text, re.IGNORECASE)
            parsed["education"] = list(set(degrees)) if degrees else [education_section[:100]]
        
        # Extract certifications
        cert_section = ResumeParsing._extract_section(text, ['certification', 'certificates', 'certified'])
        if cert_section:
            cert_items = re.split('[,;\n]', cert_section)
            parsed["certifications"] = [c.strip() for c in cert_items if c.strip() and len(c.strip()) > 2]
        
        # Extract work experience (look for years/dates patterns)
        exp_section = ResumeParsing._extract_section(text, ['experience', 'work history', 'employment', 'professional'])
        if exp_section:
            # Extract company names and roles (simple heuristic)
            parsed["experience"] = ResumeParsing._extract_experience_entries(text)
        
        return parsed
    
    @staticmethod
    def _extract_section(text: str, keywords: List[str]) -> Optional[str]:
        """
        Extract a section of text based on keywords
        """
        text_lower = text.lower()
        for keyword in keywords:
            idx = text_lower.find(keyword)
            if idx != -1:
                # Get next 500 characters or until next major section
                section_start = idx + len(keyword)
                section_end = min(section_start + 800, len(text))
                
                # Stop at next section header (all caps line or line with colon)
                remaining = text[section_start:section_end]
                lines = remaining.split('\n')
                section_text = ""
                for line in lines:
                    if line.strip() and (line.isupper() or ':' in line) and section_text:
                        break
                    section_text += line + "\n"
                
                return section_text.strip()
        return None
    
    @staticmethod
    def _extract_experience_entries(text: str) -> List[str]:
        """
        Extract work experience entries (simple pattern matching)
        """
        # Look for job title patterns like "Software Engineer at Company" or "Senior Developer (2020-2023)"
        patterns = [
            r'(?:as\s+)?(?:a\s+)?(\w+(?:\s+\w+)*)\s+(?:at|with|for|in)\s+([^\n.,]+)',  # Role at Company
            r'(\w+(?:\s+\w+)*)\s+[-–]\s+([^\n.,]+)',  # Role - Company
        ]
        
        experience = []
        for pattern in patterns:
            matches = re.findall(pattern, text, re.IGNORECASE)
            for match in matches:
                if len(str(match[0])) > 2 and len(str(match[1])) > 2:
                    exp = f"{match[0]} at {match[1]}"
                    if exp not in experience:
                        experience.append(exp)
        
        return experience[:5]  # Return top 5 entries


    # ── AI-powered structured extraction ────────────────────────────────
    @staticmethod
    def _normalize(parsed: Dict[str, Any]) -> Dict[str, Any]:
        """Coerce whatever the model returns into the shapes the editor expects."""
        def as_dict_list(value: Any, text_keys: tuple) -> list:
            if not isinstance(value, list):
                return []
            out = []
            for item in value:
                if isinstance(item, dict):
                    out.append({k: str(item.get(k, "") or "") for k in text_keys})
                elif isinstance(item, str) and item.strip():
                    out.append({text_keys[0]: item.strip()})
            return out

        return {
            "name": str(parsed.get("name") or ""),
            "contact": {
                key: str(
                    (parsed.get("contact") or {}).get(key)
                    or parsed.get(key)
                    or ""
                )
                for key in ("email", "phone", "location", "linkedin", "github", "website")
            },
            "summary": str(parsed.get("summary") or ""),
            "skills": [str(s).strip() for s in (parsed.get("skills") or []) if str(s).strip()],
            "experience": as_dict_list(
                parsed.get("experience"),
                ("position", "company", "start_date", "end_date", "description"),
            ),
            "education": as_dict_list(
                parsed.get("education"),
                ("degree", "school", "start_date", "end_date"),
            ),
            "projects": as_dict_list(
                parsed.get("projects"),
                ("name", "description", "link"),
            ),
            "certifications": as_dict_list(
                parsed.get("certifications"),
                ("name", "issuer"),
            ),
        }

    @staticmethod
    async def extract_structured_data_async(
        text: str, target_role: str = ""
    ) -> Dict[str, Any]:
        """Parse raw resume text into editor-ready sections using the AI gateway.

        Falls back to the legacy regex extractor when no provider is configured.
        """
        from app.services.ai_service import (
            _call_ai,
            GEMINI_AVAILABLE,
            GROQ_AVAILABLE,
            OPENROUTER_AVAILABLE,
        )

        if GEMINI_AVAILABLE or GROQ_AVAILABLE or OPENROUTER_AVAILABLE:
            role_hint = f"\nThe candidate is targeting this role: {target_role}\n" if target_role else ""
            prompt = f"""You are a precise resume parser. Extract structured data from the resume text below.
{role_hint}
RESUME TEXT:
{text[:12000]}

Return ONLY valid JSON with exactly this structure:
{{
  "name": "<person's full name as written in the resume>",
  "contact": {{"email": "email or empty", "phone": "phone or empty", "location": "city, country or empty", "linkedin": "LinkedIn URL or empty", "github": "GitHub URL or empty", "website": "portfolio URL or empty"}},
  "summary": "<professional summary, or empty string>",
  "skills": ["skill1", "skill2"],
  "experience": [
    {{"position": "Job title", "company": "Company", "start_date": "YYYY-MM", "end_date": "YYYY-MM or Present", "description": "responsibilities and achievements"}}
  ],
  "education": [
    {{"degree": "Degree name", "school": "Institution", "start_date": "YYYY", "end_date": "YYYY"}}
  ],
  "projects": [
    {{"name": "Project name", "description": "what it does", "link": "URL or empty"}}
  ],
  "certifications": [
    {{"name": "Certification", "issuer": "Issuing body"}}
  ]
}}

Rules:
- Use ONLY information present in the resume. Never invent employers, schools, dates or metrics.
- If a field is not present, use an empty string or empty array.
- Keep description text concise but preserve numbers and keywords.
- Return ONLY valid JSON, no markdown, no explanation."""
            try:
                result = await _call_ai(prompt, expect_json=True)
                if isinstance(result, dict) and any(
                    k in result for k in ("summary", "experience", "education", "skills")
                ):
                    return ResumeParsing._normalize(result)
            except Exception:
                pass  # fall through to regex fallback

        legacy = ResumeParsing.extract_structured_data(text)
        legacy["summary"] = ""
        legacy["name"] = ""
        legacy["projects"] = []
        return ResumeParsing._normalize(legacy)


# Initialize instance
resume_parser = ResumeParsing()
