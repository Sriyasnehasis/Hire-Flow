from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, status
from fastapi.responses import Response
from sqlalchemy.orm import Session
from typing import List, Optional, Dict, Any
from app.core.db import get_db
from app.core.security import security_service
from app.models.user import User
from app.models.resume import Resume
from app.services.resume_parser import ResumeParsing
from app.services import ai_service
from app.utils.pdf_gen import generate_pdf_resume
from pydantic import BaseModel
import json
from datetime import datetime
import io
from docx import Document
from docx.shared import Pt, RGBColor, Inches
from docx.enum.text import WD_ALIGN_PARAGRAPH

router = APIRouter(prefix="/resumes", tags=["Resume Management"])

_BAD_NAME_WORDS = (
    "resume", "curriculum", "summary", "experience", "education", "skills",
    "profile", "objective", "http", "www", "@", "linkedin", "github",
)


def _clean_name(value: str) -> str:
    """Strip document/filename noise so only the person's name remains."""
    import re as _re
    text = (value or "").strip()
    text = _re.sub(r"\.(pdf|docx?)$", "", text, flags=_re.I)
    for token in ("_Resume", "AI_Synthesized_", "LinkedIn Profile", "Resume"):
        text = text.replace(token, "")
    text = _re.sub(r"[_-]+", " ", text).strip()
    return text


def ensure_candidate_name(resume, db: Session) -> str:
    """Backfill a real candidate name for resumes saved before this field existed."""
    if resume.candidate_name and resume.candidate_name.strip():
        return _clean_name(resume.candidate_name)

    guess = ""
    for line in (resume.raw_text or "").split("\n")[:20]:
        line = line.strip()
        words = line.split()
        if not (2 <= len(words) <= 4):
            continue
        lowered = line.lower()
        if any(bad in lowered for bad in _BAD_NAME_WORDS):
            continue
        if sum(c.isdigit() for c in line) > 0:
            continue
        guess = line.title() if line.isupper() else line
        break

    if not guess:
        guess = _clean_name(resume.title or resume.original_filename or "")
    resume.candidate_name = guess
    try:
        db.commit()
    except Exception:
        db.rollback()
    return guess


class ResumeResponse(BaseModel):
    id: int
    user_id: int
    original_filename: str
    ats_score: Optional[float] = None
    is_current: bool
    uploaded_at: datetime

    class Config:
        from_attributes = True


class AutoFillResponse(BaseModel):
    message: str
    updated_fields: dict


# Resume Builder Schemas
class EducationEntry(BaseModel):
    school: str
    degree: str
    field_of_study: str
    start_date: str
    end_date: str
    grade: Optional[str] = None
    description: Optional[str] = None


class ExperienceEntry(BaseModel):
    company: str
    position: str
    start_date: str
    end_date: str
    is_current: bool = False
    description: Optional[str] = None


class ProjectEntry(BaseModel):
    title: str
    description: str
    technologies: List[str] = []
    link: Optional[str] = None


class CertificationEntry(BaseModel):
    name: str
    issuer: str
    issue_date: str
    credential_url: Optional[str] = None


class ContactInfo(BaseModel):
    email: Optional[str] = ""
    phone: Optional[str] = ""
    location: Optional[str] = ""
    linkedin: Optional[str] = ""
    github: Optional[str] = ""
    website: Optional[str] = ""


class ResumeGenerateRequest(BaseModel):
    target_job: str
    template_style: str = "professional"


class CoverLetterGenerateRequest(BaseModel):
    company_name: str
    job_title: str
    job_description: Optional[str] = ""
    tone: Optional[str] = "professional"


class ResumeBuildRequest(BaseModel):
    template: str  # "modern", "professional", "creative", "minimal"
    title: str
    candidate_name: Optional[str] = None
    target_role: Optional[str] = None
    contact: Optional[ContactInfo] = None
    summary: Optional[str] = None
    skills: List[str] = []
    education: List[EducationEntry] = []
    experience: List[ExperienceEntry] = []
    projects: List[ProjectEntry] = []
    certifications: List[CertificationEntry] = []


class ResumeUpdateRequest(BaseModel):
    title: Optional[str] = None
    candidate_name: Optional[str] = None
    target_role: Optional[str] = None
    contact: Optional[ContactInfo] = None
    summary: Optional[str] = None
    template: Optional[str] = None
    skills: Optional[List[str]] = None
    education: Optional[List[Dict[str, Any]]] = None
    experience: Optional[List[Dict[str, Any]]] = None
    projects: Optional[List[Dict[str, Any]]] = None
    certifications: Optional[List[Dict[str, Any]]] = None
    extracurricular: Optional[List[Dict[str, Any]]] = None


@router.post("/upload")
async def upload_resume(
    file: UploadFile = File(...),
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """
    Upload and parse resume (PDF or DOCX)
    Returns parsed data and saves to database
    """
    # Validate file type
    if not file.filename:
        raise HTTPException(status_code=400, detail="Filename required")
    
    allowed_extensions = {'.pdf', '.docx', '.doc'}
    file_ext = '.' + file.filename.split('.')[-1].lower()
    
    if file_ext not in allowed_extensions:
        raise HTTPException(
            status_code=400, 
            detail=f"File type not supported. Allowed: {allowed_extensions}"
        )
    
    try:
        # Read file content
        content = await file.read()
        
        # Parse based on file type
        if file_ext == '.pdf':
            raw_text = await ResumeParsing.parse_pdf(content)
        elif file_ext in ['.docx', '.doc']:
            raw_text = await ResumeParsing.parse_docx(content)
        
        # Extract structured data with the AI parser (editor-ready shapes)
        parsed_data = await ResumeParsing.extract_structured_data_async(raw_text)
        
        # Mark previous resumes as not current
        db.query(Resume).filter(
            Resume.user_id == current_user_id,
            Resume.is_current == True
        ).update({"is_current": False})
        
        # Create new resume record
        resume = Resume(
            user_id=current_user_id,
            original_filename=file.filename,
            raw_text=raw_text,
            title=file.filename.rsplit(".", 1)[0],
            candidate_name=(
                parsed_data.get("name")
                or file.filename.rsplit(".", 1)[0].replace("_Resume", "")
            ),
            target_role="",
            summary=parsed_data.get("summary", ""),
            parsed_contact=json.dumps(
                parsed_data.get("contact")
                or {
                    k: parsed_data.get(k, "")
                    for k in ("email", "phone", "location", "linkedin", "github", "website")
                }
            ),
            parsed_education=json.dumps(parsed_data.get("education", [])),
            parsed_experience=json.dumps(parsed_data.get("experience", [])),
            parsed_skills=json.dumps(parsed_data.get("skills", [])),
            parsed_projects=json.dumps(parsed_data.get("projects", [])),
            parsed_certifications=json.dumps(parsed_data.get("certifications", [])),
            parsed_extracurricular=json.dumps(parsed_data.get("extracurricular", [])),
            is_current=True,
            version_number=1
        )
        
        db.add(resume)
        
        # Sync resume text to user model for quick access in recommendations and applications
        user = db.query(User).filter(User.id == current_user_id).first()
        if user:
            user.resume_text = raw_text
            
        db.commit()
        db.refresh(resume)
        
        return {
            "message": "Resume uploaded and parsed successfully",
            "resume_id": resume.id,
            "filename": file.filename,
            "parsed_data": parsed_data,
            "raw_text_length": len(raw_text)
        }
    
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Error processing resume: {str(e)}")


@router.post("/auto-fill-profile")
async def auto_fill_profile(
    resume_id: int,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """
    Auto-fill user profile fields from parsed resume data
    """
    # Get resume
    resume = db.query(Resume).filter(
        Resume.id == resume_id,
        Resume.user_id == current_user_id
    ).first()
    
    if not resume:
        raise HTTPException(status_code=404, detail="Resume not found")
    
    # Get user
    user = db.query(User).filter(User.id == current_user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    try:
        # Parse JSON fields
        skills = json.loads(resume.parsed_skills or '[]')
        experience = json.loads(resume.parsed_experience or '[]')
        education = json.loads(resume.parsed_education or '[]')
        
        # Update user profile
        updated_fields = {}
        
        # Auto-fill skills
        if skills:
            user.primary_skills = skills
            updated_fields["primary_skills"] = skills
        
        # Auto-fill education (take first degree if available)
        if education:
            user.educational_qualification = education[0]
            updated_fields["educational_qualification"] = education[0]
        
        # Update resume text
        user.resume_text = resume.raw_text
        
        db.commit()
        db.refresh(user)
        
        return AutoFillResponse(
            message="Profile auto-filled from resume",
            updated_fields=updated_fields
        )
    
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Error auto-filling profile: {str(e)}")


@router.get("")
async def list_resumes(
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
) -> List[ResumeResponse]:
    """Get all resumes for current user"""
    resumes = db.query(Resume).filter(Resume.user_id == current_user_id).order_by(Resume.uploaded_at.desc()).all()
    return resumes


@router.get("/{resume_id}")
async def get_resume(
    resume_id: int,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Get detailed resume information and parsed data"""
    resume = db.query(Resume).filter(
        Resume.id == resume_id,
        Resume.user_id == current_user_id
    ).first()
    
    if not resume:
        raise HTTPException(status_code=404, detail="Resume not found")

    name = ensure_candidate_name(resume, db)
    try:
        contact = json.loads(resume.parsed_contact or "{}")
    except (ValueError, TypeError):
        contact = {}
    return {
        "id": resume.id,
        "title": resume.title or resume.original_filename,
        "candidate_name": name,
        "target_role": resume.target_role or "",
        "contact": contact,
        "filename": resume.original_filename,
        "uploaded_at": resume.uploaded_at,
        "is_current": resume.is_current,
        "summary": resume.summary,
        "parsed_data": {
            "skills": json.loads(resume.parsed_skills or '[]'),
            "education": json.loads(resume.parsed_education or '[]'),
            "experience": json.loads(resume.parsed_experience or '[]'),
            "projects": json.loads(resume.parsed_projects or '[]'),
            "certifications": json.loads(resume.parsed_certifications or '[]'),
            "extracurricular": json.loads(resume.parsed_extracurricular or '[]')
        },
        "ats_score": resume.ats_score,
        "template": resume.template_id,
        "version": resume.version_number,
        "raw_text": resume.raw_text or "",
        "raw_text_preview": resume.raw_text[:500] if resume.raw_text else None
    }


# ============================================================
# RESUME BUILDER ENDPOINTS (Feature 1)
# ============================================================

@router.get("/templates")
async def list_templates():
    """List available resume templates"""
    templates = [
        {
            "id": "modern",
            "name": "Modern",
            "description": "Clean, contemporary design with bold sections",
            "color_scheme": "blue",
            "preview_url": "/templates/modern.png"
        },
        {
            "id": "professional",
            "name": "Professional",
            "description": "Classic format preferred by traditional industries",
            "color_scheme": "gray",
            "preview_url": "/templates/professional.png"
        },
        {
            "id": "creative",
            "name": "Creative",
            "description": "Standout design for creative professionals",
            "color_scheme": "purple",
            "preview_url": "/templates/creative.png"
        },
        {
            "id": "minimal",
            "name": "Minimal",
            "description": "Simple, elegant design focusing on content",
            "color_scheme": "black",
            "preview_url": "/templates/minimal.png"
        }
    ]
    return {"templates": templates}


@router.post("/create")
async def create_resume(
    request: ResumeBuildRequest,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Create new resume from builder"""
    try:
        # Mark previous resumes as not current
        db.query(Resume).filter(
            Resume.user_id == current_user_id,
            Resume.is_current == True
        ).update({"is_current": False})
        
        # Create resume record
        resume = Resume(
            user_id=current_user_id,
            original_filename=f"{request.title}_Resume",
            created_from="built",
            template_id=request.template,
            title=request.title,
            candidate_name=request.candidate_name or None,
            target_role=request.target_role or None,
            summary=request.summary,
            parsed_contact=json.dumps(request.contact.dict() if request.contact else {}),
            parsed_skills=json.dumps(request.skills),
            parsed_education=json.dumps([e.dict() for e in request.education]),
            parsed_experience=json.dumps([e.dict() for e in request.experience]),
            parsed_projects=json.dumps([p.dict() for p in request.projects]),
            parsed_certifications=json.dumps([c.dict() for c in request.certifications]),
            parsed_extracurricular=json.dumps([]),
            is_current=True,
            version_number=1
        )
        
        db.add(resume)
        
        # Compile plain text representation and sync to user profile for quick access
        from app.utils.resume_helpers import compile_resume_text
        compiled_text = compile_resume_text(resume)
        resume.raw_text = compiled_text
        
        user = db.query(User).filter(User.id == current_user_id).first()
        if user:
            user.resume_text = compiled_text
            
        db.commit()
        db.refresh(resume)
        
        return {
            "status": "success",
            "resume_id": resume.id,
            "message": f"Resume '{request.title}' created successfully",
            "template": request.template
        }
    
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Error creating resume: {str(e)}")


@router.put("/{resume_id}")
async def update_resume(
    resume_id: int,
    request: ResumeUpdateRequest,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Update resume sections"""
    # Get resume
    resume = db.query(Resume).filter(
        Resume.id == resume_id,
        Resume.user_id == current_user_id
    ).first()
    
    if not resume:
        raise HTTPException(status_code=404, detail="Resume not found")
    
    try:
        # Update fields if provided
        if request.title:
            resume.title = request.title
        if request.candidate_name is not None:
            resume.candidate_name = request.candidate_name
        if request.target_role is not None:
            resume.target_role = request.target_role
        if request.contact is not None:
            resume.parsed_contact = json.dumps(request.contact.dict())
        if request.summary:
            resume.summary = request.summary
        if request.template:
            resume.template_id = request.template
        if request.skills is not None:
            resume.parsed_skills = json.dumps(request.skills)
        if request.education is not None:
            resume.parsed_education = json.dumps(request.education)
        if request.experience is not None:
            resume.parsed_experience = json.dumps(request.experience)
        if request.projects is not None:
            resume.parsed_projects = json.dumps(request.projects)
        if request.certifications is not None:
            resume.parsed_certifications = json.dumps(request.certifications)
        if request.extracurricular is not None:
            resume.parsed_extracurricular = json.dumps(request.extracurricular)
        
        resume.updated_at = datetime.utcnow()
        resume.version_number += 1
        
        # Compile plain text representation and sync to user profile for quick access
        from app.utils.resume_helpers import compile_resume_text
        compiled_text = compile_resume_text(resume)
        resume.raw_text = compiled_text
        
        # Sync if this resume is marked current
        if resume.is_current:
            user = db.query(User).filter(User.id == current_user_id).first()
            if user:
                user.resume_text = compiled_text
        
        db.commit()
        db.refresh(resume)
        
        return {
            "status": "success",
            "resume_id": resume.id,
            "message": "Resume updated successfully",
            "version": resume.version_number
        }
    
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Error updating resume: {str(e)}")


@router.get("/{resume_id}/preview")
async def get_resume_preview(
    resume_id: int,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Get resume preview with all sections"""
    resume = db.query(Resume).filter(
        Resume.id == resume_id,
        Resume.user_id == current_user_id
    ).first()
    
    if not resume:
        raise HTTPException(status_code=404, detail="Resume not found")
    
    return {
        "id": resume.id,
        "title": resume.title,
        "template": resume.template_id,
        "created_from": resume.created_from,
        "candidate_name": resume.candidate_name or "",
        "target_role": resume.target_role or "",
        "contact": json.loads(resume.parsed_contact or "{}"),
        "summary": resume.summary,
        "skills": json.loads(resume.parsed_skills or '[]'),
        "education": json.loads(resume.parsed_education or '[]'),
        "experience": json.loads(resume.parsed_experience or '[]'),
        "projects": json.loads(resume.parsed_projects or '[]'),
        "certifications": json.loads(resume.parsed_certifications or '[]'),
        "extracurricular": json.loads(resume.parsed_extracurricular or '[]'),
        "ats_score": resume.ats_score,
        "version": resume.version_number
    }


@router.delete("/{resume_id}")
async def delete_resume(
    resume_id: int,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Delete a resume"""
    resume = db.query(Resume).filter(
        Resume.id == resume_id,
        Resume.user_id == current_user_id
    ).first()
    
    if not resume:
        raise HTTPException(status_code=404, detail="Resume not found")
    
    try:
        db.delete(resume)
        db.commit()
        return {"status": "success", "message": "Resume deleted successfully"}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Error deleting resume: {str(e)}")


@router.get("/{resume_id}/ats-analysis")
async def get_ats_analysis(
    resume_id: int,
    job_title: Optional[str] = None,
    job_description: Optional[str] = None,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Get ATS analysis for a resume using Gemini AI"""
    resume = db.query(Resume).filter(
        Resume.id == resume_id,
        Resume.user_id == current_user_id
    ).first()
    
    if not resume:
        raise HTTPException(status_code=404, detail="Resume not found")
    
    try:
        # Get resume text
        resume_text = resume.raw_text or ""
        if not resume_text:
            # Reconstruct from structured data
            parts = []
            parts.append(resume.title or "")
            parts.append(resume.summary or "")
            parts.extend(json.loads(resume.parsed_skills or '[]'))
            for exp in json.loads(resume.parsed_experience or '[]'):
                if isinstance(exp, dict):
                    parts.append(exp.get('company', '') + ' ' + exp.get('position', ''))
            resume_text = " ".join(parts)
        
        # Analyze resume using Gemini AI Service
        analysis = await ai_service.get_ats_score(resume_text, job_description or job_title or "")
        
        # Update ATS score in database
        resume.ats_score = analysis.get("score", 0)
        resume.ats_last_checked = datetime.utcnow()
        db.commit()
        
        return {
            "resume_id": resume.id,
            "ats_score": analysis.get("score", 0),
            "feedback": analysis.get("feedback", ""),
            "matched_skills": analysis.get("matched_skills", []),
            "missing_skills": analysis.get("missing_skills", []),
            "chart_data": analysis.get("chart_data", {}),
            "last_checked": resume.ats_last_checked
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error analyzing resume: {str(e)}")


@router.post("/{resume_id}/scores")
async def get_resume_scores(
    resume_id: int,
    job_description: Optional[str] = None,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """
    Fast, explainable section-level JD Match scores.

    Returns per-dimension scores (expertise, education, structure,
    jd_compliance, overall) plus a concrete issue list the editor can show.
    Optionally accepts a job_description to compute keyword overlap.
    """
    from app.services.resume_scoring import score_resume

    resume = db.query(Resume).filter(
        Resume.id == resume_id,
        Resume.user_id == current_user_id
    ).first()
    if not resume:
        raise HTTPException(status_code=404, detail="Resume not found")

    try:
        result = score_resume(resume, job_description)
        # FAANG/MAANG-oriented quality layer on top of the structural score.
        from app.services.faang_quality import analyze_faang_quality
        result["faang_quality"] = analyze_faang_quality(
            {
                "experience": json.loads(resume.parsed_experience or "[]"),
                "education": json.loads(resume.parsed_education or "[]"),
                "skills": json.loads(resume.parsed_skills or "[]"),
                "projects": json.loads(resume.parsed_projects or "[]"),
                "certifications": json.loads(resume.parsed_certifications or "[]"),
                "extracurricular": json.loads(getattr(resume, "parsed_extracurricular", None) or "[]"),
            },
            job_description or "",
        )
        # Keep the legacy overall score in sync for dashboards / cards.
        resume.ats_score = result["scores"]["overall"]
        resume.ats_last_checked = datetime.utcnow()
        db.commit()
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error scoring resume: {str(e)}")


@router.post("/{resume_id}/optimize")
async def optimize_resume_ai(
    resume_id: int,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """
    Optimizes the resume content using Gemini:
    - Automatically injects missing keywords and improves formatting
    - Updates the resume sections in the database
    """
    resume = db.query(Resume).filter(
        Resume.id == resume_id,
        Resume.user_id == current_user_id
    ).first()
    
    if not resume:
        raise HTTPException(status_code=404, detail="Resume not found")
        
    try:
        # Get current sections
        current_skills = json.loads(resume.parsed_skills or '[]')
        current_summary = resume.summary or ""
        
        # Run ATS analysis to identify missing items dynamically
        resume_text = f"{resume.title or ''} {current_summary} " + " ".join(current_skills)
        analysis = await ai_service.get_ats_score(resume_text, resume.title or "Software Engineer")
        missing_skills = analysis.get("missing_skills", [])
        
        if not missing_skills:
            missing_skills = ["AWS", "Docker", "CI/CD", "System Design", "Kubernetes"]

        prompt = f"""You are an expert resume writer. Optimize this candidate's resume sections to include missing skills and make it highly ATS-compatible.
        
CURRENT SUMMARY:
{current_summary}

CURRENT SKILLS:
{json.dumps(current_skills)}

MISSING SKILLS TO INJECT:
{json.dumps(missing_skills)}

Return a JSON object with exactly these fields:
{{
  "summary": "<optimized professional summary incorporating missing skills naturally>",
  "skills": ["skill1", "skill2", ...]
}}

Rules:
- Add the missing skills into the skills list.
- Rewrite the summary to weave in references to the missing skills/concepts naturally.
- Keep other skills intact.
- Return ONLY valid JSON, no markdown."""

        result = await ai_service._call_gemini(prompt, expect_json=True)
        if not result or "summary" not in result:
            raise HTTPException(status_code=500, detail="Gemini failed to optimize resume.")
            
        # Update database fields
        resume.summary = result.get("summary", resume.summary)
        resume.parsed_skills = json.dumps(result.get("skills", current_skills))
        resume.updated_at = datetime.utcnow()
        resume.version_number += 1
        
        # Recalculate score
        optimized_text = f"{resume.title or ''} {resume.summary} " + " ".join(result.get("skills", []))
        new_analysis = await ai_service.get_ats_score(optimized_text, resume.title or "Software Engineer")
        resume.ats_score = new_analysis.get("score", resume.ats_score)
        resume.ats_last_checked = datetime.utcnow()
        
        db.commit()
        db.refresh(resume)
        
        return {
            "status": "success",
            "message": "Resume optimized successfully!",
            "ats_score": resume.ats_score,
            "skills": result.get("skills", []),
            "summary": result.get("summary", "")
        }
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Optimization failed: {str(e)}")


@router.post("/generate-content")
async def generate_resume_ai(
    request: ResumeGenerateRequest,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Generate resume content using Gemini AI based on user profile and target job"""
    user = db.query(User).filter(User.id == current_user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    experience = []  # You might want to parse this from user's current resume or profile
    education = []
    
    if user.resume_text:
        # Simplistic extraction for context if they have an uploaded resume
        pass

    # Call Gemini
    result = await ai_service.generate_resume_content(
        full_name=user.full_name or "Applicant",
        profession=user.profession or "",
        experience=experience,
        skills=user.primary_skills or [],
        education=education,
        target_job=request.target_job,
        template_style=request.template_style
    )
    
    if "error" in result:
        raise HTTPException(status_code=500, detail=result["error"])
        
    return result


@router.post("/generate-cover-letter")
async def generate_cover_letter_ai(
    request: CoverLetterGenerateRequest,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Generate a cover letter using Gemini AI"""
    user = db.query(User).filter(User.id == current_user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    result = await ai_service.generate_cover_letter(
        full_name=user.full_name or "Applicant",
        profession=user.profession or "",
        skills=user.primary_skills or [],
        company_name=request.company_name,
        job_title=request.job_title,
        job_description=request.job_description,
        tone=request.tone
    )
    
    return {"cover_letter": result}


# ============================================================
# EXPORT ENDPOINTS (Feature 4)
# ============================================================

def generate_docx_resume(resume: Resume) -> bytes:
    """Generate DOCX resume from resume data"""
    doc = Document()
    
    # Set default font
    style = doc.styles['Normal']
    style.font.name = 'Arial'
    style.font.size = Pt(11)

    # Template-aware styling so DOCX reflects the selected design too.
    template = (resume.template_id or "professional").lower()
    accent = {
        "modern": "00838F",
        "creative": "7C3AED",
        "minimal": "111111",
        "executive": "B45309",
        "professional": "1E3A8A",
    }.get(template, "1E3A8A")
    left_aligned = template in ("modern", "creative", "minimal", "executive")

    # Candidate name as the document header
    candidate = getattr(resume, "candidate_name", None)
    name = (candidate or (resume.title or "Resume")).replace("_Resume", "").replace("LinkedIn Profile", "").strip() or "Resume"
    title = doc.add_paragraph()
    title_run = title.add_run(name)
    title_run.font.size = Pt(20)
    title_run.font.bold = True
    title_run.font.color.rgb = RGBColor.from_string(accent)
    title.alignment = WD_ALIGN_PARAGRAPH.LEFT if left_aligned else WD_ALIGN_PARAGRAPH.CENTER

    target_role = getattr(resume, "target_role", None) or ""
    if target_role:
        role_para = doc.add_paragraph()
        role_run = role_para.add_run(target_role)
        role_run.italic = True
        role_run.font.size = Pt(11)
        role_para.alignment = WD_ALIGN_PARAGRAPH.CENTER

    # Contact line (email · phone · location · links)
    try:
        contact = json.loads(getattr(resume, "parsed_contact", None) or "{}")
    except (ValueError, TypeError):
        contact = {}
    contact_bits = [
        str(contact.get(k)).strip()
        for k in ("email", "phone", "location", "linkedin", "github", "website")
        if contact.get(k)
    ]
    if contact_bits:
        contact_para = doc.add_paragraph()
        contact_run = contact_para.add_run("  ·  ".join(contact_bits))
        contact_run.font.size = Pt(9.5)
        contact_para.alignment = WD_ALIGN_PARAGRAPH.LEFT if left_aligned else WD_ALIGN_PARAGRAPH.CENTER

    # Summary
    if resume.summary:
        summary_heading = doc.add_paragraph()
        summary_heading_run = summary_heading.add_run("PROFESSIONAL SUMMARY")
        summary_heading_run.font.size = Pt(12)
        summary_heading_run.font.bold = True
        summary_heading.paragraph_format.space_before = Pt(6)
        summary_heading.paragraph_format.space_after = Pt(3)
        
        summary_text = doc.add_paragraph(resume.summary)
        summary_text.paragraph_format.space_after = Pt(9)
    
    # Skills
    skills = json.loads(resume.parsed_skills or '[]')
    if skills:
        skills_heading = doc.add_paragraph()
        skills_heading_run = skills_heading.add_run("SKILLS")
        skills_heading_run.font.size = Pt(12)
        skills_heading_run.font.bold = True
        skills_heading.paragraph_format.space_before = Pt(6)
        skills_heading.paragraph_format.space_after = Pt(3)
        
        skills_text = doc.add_paragraph(", ".join(skills))
        skills_text.paragraph_format.space_after = Pt(9)
    
    # Experience
    experience = json.loads(resume.parsed_experience or '[]')
    if experience:
        exp_heading = doc.add_paragraph()
        exp_heading_run = exp_heading.add_run("EXPERIENCE")
        exp_heading_run.font.size = Pt(12)
        exp_heading_run.font.bold = True
        exp_heading.paragraph_format.space_before = Pt(6)
        exp_heading.paragraph_format.space_after = Pt(3)
        
        for exp in experience:
            # Position and Company
            pos_para = doc.add_paragraph()
            pos_run = pos_para.add_run(exp.get('position', 'Position'))
            pos_run.font.bold = True
            pos_run.font.size = Pt(11)
            pos_para.add_run(f" at {exp.get('company', 'Company')}")
            
            # Dates
            if exp.get('start_date') or exp.get('end_date'):
                date_text = f"{exp.get('start_date', '')} - {exp.get('end_date', 'Present')}"
                date_para = doc.add_paragraph(date_text)
                date_para.paragraph_format.left_indent = Inches(0.25)
            
            # Description
            if exp.get('description'):
                desc_para = doc.add_paragraph(exp.get('description'))
                desc_para.paragraph_format.left_indent = Inches(0.25)
            
            doc.add_paragraph()  # Spacing
    
    # Education
    education = json.loads(resume.parsed_education or '[]')
    if education:
        edu_heading = doc.add_paragraph()
        edu_heading_run = edu_heading.add_run("EDUCATION")
        edu_heading_run.font.size = Pt(12)
        edu_heading_run.font.bold = True
        edu_heading.paragraph_format.space_before = Pt(6)
        edu_heading.paragraph_format.space_after = Pt(3)
        
        for edu in education:
            # Degree and School
            degree_para = doc.add_paragraph()
            degree_run = degree_para.add_run(edu.get('degree', 'Degree'))
            degree_run.font.bold = True
            degree_para.add_run(f" from {edu.get('school', 'School')}")
            
            # Field of Study
            if edu.get('field_of_study'):
                field_para = doc.add_paragraph(f"Field of Study: {edu.get('field_of_study')}")
                field_para.paragraph_format.left_indent = Inches(0.25)
            
            doc.add_paragraph()  # Spacing

    # Projects
    projects = json.loads(resume.parsed_projects or '[]')
    if projects:
        heading = doc.add_paragraph()
        run = heading.add_run("PROJECTS")
        run.font.size = Pt(12)
        run.font.bold = True
        for proj in projects:
            name = proj.get('title') or proj.get('name') or 'Project'
            techs = proj.get('technologies') or ([proj['language']] if proj.get('language') else [])
            line = doc.add_paragraph()
            r = line.add_run(name)
            r.font.bold = True
            if techs:
                line.add_run(f" — {', '.join(str(t) for t in techs)}")
            desc = proj.get('description') or ''
            bullets = desc if isinstance(desc, list) else [desc] if desc else []
            for b in bullets:
                doc.add_paragraph(str(b), style='List Bullet')
            if proj.get('link'):
                doc.add_paragraph(str(proj['link']))

    # Certifications
    certifications = json.loads(resume.parsed_certifications or '[]')
    if certifications:
        heading = doc.add_paragraph()
        run = heading.add_run("CERTIFICATIONS")
        run.font.size = Pt(12)
        run.font.bold = True
        for cert in certifications:
            doc.add_paragraph(f"{cert.get('name', 'Certification')} — {cert.get('issuer', '')}")

    # Extra-curricular
    extracurricular = json.loads(getattr(resume, 'parsed_extracurricular', None) or '[]')
    if extracurricular:
        heading = doc.add_paragraph()
        run = heading.add_run("EXTRA-CURRICULAR")
        run.font.size = Pt(12)
        run.font.bold = True
        for item in extracurricular:
            doc.add_paragraph(f"{item.get('name', 'Activity')} — {item.get('description', '')}")

    # Links
    try:
        links_data = json.loads(resume.raw_text or '[]')
        links = links_data.get('links', []) if isinstance(links_data, dict) else []
    except (ValueError, TypeError):
        links = []
    if links:
        heading = doc.add_paragraph()
        run = heading.add_run("LINKS")
        run.font.size = Pt(12)
        run.font.bold = True
        for link in links:
            if isinstance(link, dict) and link.get('url'):
                doc.add_paragraph(f"{link.get('label', 'Link')}: {link['url']}")

    # Apply template accent to every section heading.
    heading_labels = {
        "PROFESSIONAL SUMMARY", "SKILLS", "EXPERIENCE", "EDUCATION",
        "PROJECTS", "CERTIFICATIONS", "EXTRA-CURRICULAR", "LINKS",
    }
    for paragraph in doc.paragraphs:
        if paragraph.text.strip() in heading_labels:
            for run in paragraph.runs:
                run.font.color.rgb = RGBColor.from_string(accent)
            if left_aligned:
                paragraph.alignment = WD_ALIGN_PARAGRAPH.LEFT

    # Convert to bytes
    doc_bytes = io.BytesIO()
    doc.save(doc_bytes)
    doc_bytes.seek(0)
    return doc_bytes.getvalue()


@router.get("/{resume_id}/export/{format_type}")
async def export_resume(
    resume_id: int,
    format_type: str,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Export resume as PDF or DOCX"""
    # Validate format
    if format_type.lower() not in ['pdf', 'docx']:
        raise HTTPException(
            status_code=400,
            detail="Format must be 'pdf' or 'docx'"
        )
    
    resume = db.query(Resume).filter(
        Resume.id == resume_id,
        Resume.user_id == current_user_id
    ).first()
    
    if not resume:
        raise HTTPException(status_code=404, detail="Resume not found")
    
    try:
        import re as _re
        base_name = _clean_name(ensure_candidate_name(resume, db)) or "Resume"
        base_name = _re.sub(r"[^\w\s-]", "", base_name).strip().replace(" ", "_")
        filename = f"{base_name}_Resume.{format_type.lower()}"
        
        if format_type.lower() == 'docx':
            docx_content = generate_docx_resume(resume)
            return Response(
                content=docx_content,
                media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                headers={"Content-Disposition": f'attachment; filename="{filename}"'},
            )

        elif format_type.lower() == 'pdf':
            pdf_content = generate_pdf_resume(resume)
            return Response(
                content=pdf_content,
                media_type="application/pdf",
                headers={"Content-Disposition": f'attachment; filename="{filename}"'},
            )
    
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Error exporting resume: {str(e)}"
        )


class ResumeSynthesizeRequest(BaseModel):
    target_job: str
    template: str = "professional"  # modern, professional, creative, minimal
    enrich_github: bool = True


@router.post("/synthesize-ai")
async def synthesize_resume_ai(
    request: ResumeSynthesizeRequest,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """
    Synthesizes a complete resume using Gemini AI:
    1. Fetches user details (LinkedIn bio, name, profession, qualifications)
    2. Optional: Fetches top GitHub repositories & languages
    3. Calls Gemini to generate ATS-optimized summary, skills, experience bullets, and projects list
    4. Creates and stores a new Resume node in the database
    """
    from app.services.github_service import GitHubDataService
    
    user = db.query(User).filter(User.id == current_user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    # Only use facts the user actually gave us. Never fabricate employers,
    # schools, dates or descriptions — leave them blank for the user to fill.
    education = []
    if user.educational_qualification:
        education.append({
            "degree": user.educational_qualification,
            "school": "",
            "field_of_study": "",
            "start_date": "",
            "end_date": "",
        })

    experience = []
    if user.current_company or user.profession:
        experience.append({
            "company": user.current_company or "",
            "position": user.profession or "",
            "start_date": "",
            "end_date": "",
            "is_current": True,
            "description": user.bio or "",
        })

    # Pull GitHub repositories if requested and connected
    github_projects = []
    if request.enrich_github and user.github_username and user.github_access_token:
        try:
            github_projects = await GitHubDataService.get_github_projects(user)
        except Exception as e:
            print(f"Error fetching GitHub projects for synthesis: {e}")

    # Combine into a prompt for Gemini content generation
    prompt = f"""You are a professional ATS resume writer. Generate an optimized resume dataset for:
Full Name: {user.full_name or "Professional"}
Target Job: {request.target_job}
LinkedIn Bio: {user.bio or ""}
Experience: {user.profession or ""} at {user.current_company or ""}
Skills: {', '.join(user.primary_skills or [])}

GITHUB PROJECTS FOR INCORPORATION (if any):
{json.dumps(github_projects[:3], indent=2)}

Return a JSON object with these fields:
{{
  "professional_summary": "<compelling 3-sentence summary>",
  "skills": ["skill1", "skill2", "skill3", ...],
  "experience": [
    {{
      "company": "...",
      "position": "...",
      "start_date": "...",
      "end_date": "...",
      "description": "..."
    }}
  ],
  "projects": [
    {{
      "title": "<use repo name or project name>",
      "description": "<detailed bullet points explaining implementation and technologies>",
      "technologies": ["tech1", "tech2"],
      "link": "<repo url>"
    }}
  ]
}}

Rules:
- Formulate projects ONLY from the GitHub data provided. Never invent repositories or technologies.
- Do NOT invent employers, schools, dates, metrics or job titles that are not in the data above.
- If no real experience data is given, return an empty "experience" array. Do NOT fill it with placeholders.
- Use only skills present in the profile/GitHub data. Clean up and optimize the skills list.
- Return ONLY valid JSON, no markdown."""

    try:
        # Generate content using Gemini fallback service
        result = await ai_service._call_gemini(prompt, expect_json=True)
        if not result or "professional_summary" not in result:
            raise HTTPException(status_code=500, detail="Gemini failed to output valid resume structure.")
        
        # Mark previous resumes as not current
        db.query(Resume).filter(
            Resume.user_id == current_user_id,
            Resume.is_current == True
        ).update({"is_current": False})

        # Save to database
        new_resume = Resume(
            user_id=current_user_id,
            original_filename=f"AI_Synthesized_{request.target_job.replace(' ', '_')}_Resume",
            created_from="built",
            template_id=request.template,
            title=f"{request.target_job} Resume",
            candidate_name=user.full_name or "",
            target_role=request.target_job or "",
            summary=result.get("professional_summary", ""),
            parsed_skills=json.dumps(result.get("skills", [])),
            parsed_education=json.dumps(education),
            parsed_experience=json.dumps(result.get("experience", [])),
            parsed_projects=json.dumps(result.get("projects", [])),
            parsed_certifications=json.dumps([]),
            parsed_extracurricular=json.dumps([]),
            is_current=True,
            version_number=1,
            file_path="local_db"
        )
        
        db.add(new_resume)
        db.commit()
        db.refresh(new_resume)
        
        # Calculate initial ATS score
        ats_analysis = await ai_service.get_ats_score(
            resume_text=f"{new_resume.title} {new_resume.summary} " + " ".join(result.get("skills", [])),
            job_description=request.target_job
        )
        new_resume.ats_score = ats_analysis.get("score", 70)
        db.commit()

        return {
            "status": "success",
            "resume_id": new_resume.id,
            "message": "Resume synthesized and stored successfully!",
            "template": request.template,
            "ats_score": new_resume.ats_score
        }
        
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Resume synthesis failed: {str(e)}")


class RewriteBulletRequest(BaseModel):
    bullet_text: str
    role: Optional[str] = "Professional"

@router.post("/rewrite-bullet")
async def rewrite_bullet(request: RewriteBulletRequest):
    """Rewrite a resume bullet point using AI."""
    from app.services.ai_service import rewrite_bullet_point
    suggestions = await rewrite_bullet_point(request.bullet_text, request.role)
    return {"suggestions": suggestions, "status": "success"}


class ParseResumeTextRequest(BaseModel):
    text: str
    title: Optional[str] = "My Resume"
    template: Optional[str] = "professional"
    job_description: Optional[str] = None
    candidate_name: Optional[str] = None
    target_role: Optional[str] = None


@router.post("/parse-text")
async def parse_resume_text(
    payload: ParseResumeTextRequest,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Create a resume from pasted resume text (no file upload needed)."""
    if not payload.text or len(payload.text.strip()) < 20:
        raise HTTPException(status_code=400, detail="Please paste at least a few lines of resume text")

    parsed = await ResumeParsing.extract_structured_data_async(
        payload.text, payload.job_description or ""
    )
    db.query(Resume).filter(
        Resume.user_id == current_user_id, Resume.is_current == True
    ).update({"is_current": False})

    resume = Resume(
        user_id=current_user_id,
        original_filename=f"{payload.title}_Resume",
        raw_text=payload.text,
        title=payload.title or "My Resume",
        candidate_name=payload.candidate_name or parsed.get("name") or "",
        target_role=payload.target_role or "",
        template_id=payload.template or "professional",
        summary=parsed.get("summary", ""),
        parsed_contact=json.dumps(
            parsed.get("contact")
            or {
                k: parsed.get(k, "")
                for k in ("email", "phone", "location", "linkedin", "github", "website")
            }
        ),
        parsed_skills=json.dumps(parsed.get("skills", [])),
        parsed_experience=json.dumps(parsed.get("experience", [])),
        parsed_education=json.dumps(parsed.get("education", [])),
        parsed_projects=json.dumps(parsed.get("projects", [])),
        parsed_certifications=json.dumps(parsed.get("certifications", [])),
        parsed_extracurricular=json.dumps(parsed.get("extracurricular", [])),
        is_current=True,
        version_number=1,
    )
    db.add(resume)
    user = db.query(User).filter(User.id == current_user_id).first()
    if user:
        user.resume_text = payload.text
    db.commit()
    db.refresh(resume)
    return {"status": "success", "resume_id": resume.id, "parsed_data": parsed}


class ProfileImportRequest(BaseModel):
    url: str
    template: Optional[str] = "professional"
    target_job: Optional[str] = None
    job_description: Optional[str] = None
    combine_with_resume_id: Optional[int] = None  # merge real data from an existing resume


@router.post("/import-github")
async def import_github_profile(
    payload: ProfileImportRequest,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Build a structured resume from a real GitHub profile, optionally merged
    with the user's existing resume. No invented facts."""
    from app.services.profile_import_service import fetch_github_profile
    from app.services.github_resume_builder import build_resume_from_github

    try:
        profile = await fetch_github_profile(payload.url)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    old_resume = None
    if payload.combine_with_resume_id:
        old = db.query(Resume).filter(
            Resume.id == payload.combine_with_resume_id,
            Resume.user_id == current_user_id,
        ).first()
        if not old:
            raise HTTPException(status_code=404, detail="Existing resume not found")
        old_resume = {
            "raw_text": old.raw_text or "",
            "professional_summary": old.summary or "",
            "skills": json.loads(old.parsed_skills or "[]"),
            "experience": json.loads(old.parsed_experience or "[]"),
            "education": json.loads(old.parsed_education or "[]"),
            "projects": json.loads(old.parsed_projects or "[]"),
            "certifications": json.loads(old.parsed_certifications or "[]"),
            "extracurricular": json.loads(old.parsed_extracurricular or "[]"),
        }

    shaped = await build_resume_from_github(
        profile,
        old_resume,
        target_job=payload.target_job or "",
        job_description=payload.job_description or "",
    )

    db.query(Resume).filter(
        Resume.user_id == current_user_id, Resume.is_current == True
    ).update({"is_current": False})

    socials = profile.get("socials") or []
    linkedin_url = ""
    for s in socials:
        blob = f"{s.get('label', '')} {s.get('url', '')}".lower()
        if "linkedin" in blob:
            linkedin_url = s.get("url", "")
            break

    resume = Resume(
        user_id=current_user_id,
        original_filename=f"{profile.get('name', 'GitHub')}_Resume",
        raw_text=json.dumps(shaped),
        title=f"{profile.get('name', 'GitHub')} Resume",
        candidate_name=profile.get("name", ""),
        target_role=payload.target_job or "",
        summary=shaped.get("professional_summary", ""),
        template_id=payload.template or "professional",
        parsed_contact=json.dumps(
            {
                "email": profile.get("email", ""),
                "phone": "",
                "location": profile.get("location", ""),
                "linkedin": linkedin_url,
                "github": profile.get("profile_url", ""),
                "website": profile.get("blog", ""),
            }
        ),
        parsed_skills=json.dumps(shaped.get("skills", [])),
        parsed_experience=json.dumps(shaped.get("experience", [])),
        parsed_education=json.dumps(shaped.get("education", [])),
        parsed_projects=json.dumps(shaped.get("projects", [])),
        parsed_certifications=json.dumps(shaped.get("certifications", [])),
        parsed_extracurricular=json.dumps(shaped.get("extracurricular", [])),
        is_current=True,
        version_number=1,
    )
    db.add(resume)
    db.commit()
    db.refresh(resume)
    return {
        "status": "success",
        "resume_id": resume.id,
        "source": "github",
        "profile_url": profile.get("profile_url"),
        "socials": shaped.get("links", []),
        "objective": shaped.get("professional_summary", ""),
        "sections_needing_manual_input": shaped.get("sections_needing_input", []),
        "combined_with_resume_id": payload.combine_with_resume_id,
        "imported": {
            "name": profile.get("name"),
            "email": profile.get("email"),
            "location": profile.get("location"),
            "skills": shaped.get("skills", []),
            "projects": shaped.get("projects", []),
        },
    }


@router.post("/import-linkedin")
async def import_linkedin_profile(
    payload: ProfileImportRequest,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Create a resume from a real public LinkedIn profile URL."""
    from app.services.profile_import_service import fetch_linkedin_profile

    try:
        profile = await fetch_linkedin_profile(payload.url)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    summary = profile.get("headline", "")
    raw_parts = [
        profile.get("name", ""),
        summary,
        f"LinkedIn: {profile.get('profile_url', '')}",
    ]
    if payload.target_job:
        raw_parts.append(f"Target role: {payload.target_job}")

    db.query(Resume).filter(
        Resume.user_id == current_user_id, Resume.is_current == True
    ).update({"is_current": False})

    resume = Resume(
        user_id=current_user_id,
        original_filename=f"{profile.get('name', 'LinkedIn')}_Resume",
        raw_text="\n".join(p for p in raw_parts if p),
        title=f"{profile.get('name', 'LinkedIn')} Resume",
        candidate_name=profile.get("name", ""),
        target_role=payload.target_job or "",
        summary=summary,
        template_id=payload.template or "professional",
        parsed_skills=json.dumps([]),
        parsed_experience=json.dumps([]),
        parsed_education=json.dumps([]),
        parsed_projects=json.dumps([]),
        parsed_certifications=json.dumps([]),
        parsed_extracurricular=json.dumps([]),
        is_current=True,
        version_number=1,
    )
    db.add(resume)
    db.commit()
    db.refresh(resume)
    return {
        "status": "success",
        "resume_id": resume.id,
        "source": "linkedin",
        "profile_url": profile.get("profile_url"),
        "imported": {
            "name": profile.get("name"),
            "headline": summary,
        },
        "note": "Only public name and headline are available from a LinkedIn URL. Paste your profile text for full experience and skills.",
    }


class SectionRewriteRequest(BaseModel):
    section: str  # summary | skills | experience | projects | education
    role: Optional[str] = "Professional"
    job_description: Optional[str] = None


@router.post("/{resume_id}/section/ai-rewrite")
async def ai_rewrite_section(
    resume_id: int,
    payload: SectionRewriteRequest,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """AI-rewrite a single resume section while preserving its structure."""
    resume = db.query(Resume).filter(
        Resume.id == resume_id,
        Resume.user_id == current_user_id
    ).first()
    if not resume:
        raise HTTPException(status_code=404, detail="Resume not found")

    section = payload.section.lower()
    field_map = {
        "summary": "summary",
        "skills": "parsed_skills",
        "experience": "parsed_experience",
        "projects": "parsed_projects",
        "education": "parsed_education",
    }
    if section not in field_map:
        raise HTTPException(status_code=400, detail="Unsupported section")

    field = field_map[section]
    raw = getattr(resume, field)
    if section == "summary":
        current = raw or ""
    else:
        try:
            current = json.loads(raw or "[]")
        except (ValueError, TypeError):
            current = []

    try:
        result = await ai_service.rewrite_resume_section(
            section=section,
            data=current,
            role=payload.role or resume.title or "Professional",
            job_description=payload.job_description,
        )
        new_value = result.get(section)

        # Persist the rewritten section so the user doesn't lose it.
        if section == "summary":
            resume.summary = new_value if isinstance(new_value, str) else current
        else:
            setattr(resume, field, json.dumps(new_value if isinstance(new_value, list) else current))
        resume.version_number += 1
        resume.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(resume)

        return {"status": "success", "section": section, "data": new_value}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"AI rewrite failed: {str(e)}")


class ParseLinkedinTextRequest(BaseModel):
    profile_text: str
    title: Optional[str] = "LinkedIn Import"
    template: Optional[str] = "modern"

@router.post("/parse-linkedin-text")
async def parse_linkedin_text(
    request: ParseLinkedinTextRequest,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Parse raw pasted LinkedIn profile text using AI into a structured resume."""
    from app.services.ai_service import _call_ai
    
    prompt = f"""You are an expert resume parsing AI.
Analyze this raw pasted LinkedIn profile text and extract structured resume data.

PROFILE TEXT:
{request.profile_text[:8000]}

Return a JSON object with exactly these fields:
{{
  "professional_summary": "<compelling professional summary based on profile>",
  "skills": ["skill1", "skill2", ...],
  "experience": [
    {{
      "company": "...",
      "position": "...",
      "start_date": "...",
      "end_date": "...",
      "description": "..."
    }}
  ],
  "education": [
    {{
      "school": "...",
      "degree": "...",
      "field_of_study": "...",
      "start_date": "...",
      "end_date": "..."
    }}
  ],
  "projects": [
    {{
      "title": "...",
      "description": "...",
      "link": ""
    }}
  ]
}}

Rules:
- Capture all work experience, roles, dates, and descriptions.
- Extract a clean list of technical and soft skills.
- Return ONLY valid JSON, no markdown formatting."""

    try:
        result = await _call_ai(prompt, expect_json=True)
        
        # Mark previous resumes as not current
        db.query(Resume).filter(
            Resume.user_id == current_user_id,
            Resume.is_current == True
        ).update({Resume.is_current: False})
        
        # Create resume record
        resume = Resume(
            user_id=current_user_id,
            original_filename=f"{request.title}_Resume",
            created_from="linkedin_import",
            template_id=request.template,
            title=request.title,
            summary=result.get("professional_summary", ""),
            parsed_skills=json.dumps(result.get("skills", [])),
            parsed_education=json.dumps(result.get("education", [])),
            parsed_experience=json.dumps(result.get("experience", [])),
            parsed_projects=json.dumps(result.get("projects", [])),
            parsed_certifications=json.dumps([]),
            parsed_extracurricular=json.dumps([]),
            is_current=True,
            version_number=1
        )
        
        db.add(resume)
        db.commit()
        db.refresh(resume)
        
        return {
            "status": "success",
            "resume_id": resume.id,
            "message": "LinkedIn profile text parsed and imported successfully!"
        }
        
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to parse LinkedIn text: {str(e)}")


# ── JD Tailor ─────────────────────────────────────────────────────────

class TailorRequest(BaseModel):
    job_description: str


@router.post("/{resume_id}/tailor")
async def tailor_resume_to_jd(
    resume_id: int,
    request: TailorRequest,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """
    Tailor a resume to a specific job description.
    Extracts keywords from the JD, rewrites experience bullets to mirror JD language,
    suggests missing skills, and returns a JD Match Score.
    Does NOT auto-save — the user reviews and accepts changes on the frontend.
    """
    resume = db.query(Resume).filter(
        Resume.id == resume_id,
        Resume.user_id == current_user_id
    ).first()
    if not resume:
        raise HTTPException(status_code=404, detail="Resume not found")

    # Gather current resume content
    current_skills = json.loads(resume.parsed_skills or "[]")
    current_experience = json.loads(resume.parsed_experience or "[]")
    current_summary = resume.summary or ""

    prompt = f"""You are a professional resume consultant. A user wants to tailor their resume to a specific job description.

## Current Resume
**Summary:** {current_summary}

**Skills:** {', '.join(current_skills)}

**Experience:**
{json.dumps(current_experience, indent=2)}

## Target Job Description
{request.job_description}

## Instructions
Analyze the job description and the resume, then return a JSON object with:

1. "rewritten_experience": An array of objects matching the structure of the experience above, with the "description" field rewritten to better mirror the JD's language and highlight relevant achievements. Keep position, company, and dates unchanged.

2. "rewritten_summary": A rewritten professional summary (2-3 sentences) that aligns with the JD.

3. "suggested_skills": An array of skill strings that appear in the JD but are missing from the resume. Only suggest skills that are genuinely relevant.

4. "missing_keywords": An array of important keywords/phrases from the JD that don't appear anywhere in the resume.

5. "jd_match_score": A number from 0-100 representing how well the ORIGINAL resume matches the JD (before your rewrites).

6. "jd_match_score_after": A number from 0-100 representing how well the resume would match after applying your suggested rewrites.

Return ONLY valid JSON, no markdown fences or explanation.

FAANG/MAANG QUALITY RULES (apply to every rewrite):
- Lead with outcomes, not duties. Use XYZ: "Accomplished [X] as measured by [Y], by doing [Z]".
- Quantify wherever the source data supports it (% improvement, $ impact, QPS, users, latency, team size). NEVER invent a metric not in the source.
- Use strong action verbs (Built, Scaled, Reduced, Automated, Led) and concrete technologies/systems.
- Maximum 5 bullets per role; prefer 3-4 high-impact ones. Remove generic adjectives and buzzwords.
- Keep company, title and dates EXACTLY as provided. Reverse-chronological order only.
- Mirror the JD's exact keywords naturally where truthful — do not keyword-stuff.
- Keep standard ATS-safe headings and a single-column text-based structure.
"""

    try:
        # _call_ai returns a parsed dict when expect_json=True; older providers
        # may hand back a raw JSON string, so handle both shapes.
        response = await ai_service._call_ai(prompt, expect_json=True)
        if isinstance(response, dict):
            result = response
        elif isinstance(response, str):
            result = json.loads(response)
        else:
            raise ValueError("AI returned an unsupported response format")

        return {
            "rewritten_experience": result.get("rewritten_experience", current_experience),
            "rewritten_summary": result.get("rewritten_summary", current_summary),
            "suggested_skills": result.get("suggested_skills", []),
            "missing_keywords": result.get("missing_keywords", []),
            "jd_match_score": result.get("jd_match_score", 0),
            "jd_match_score_after": result.get("jd_match_score_after", 0),
        }
        
    except json.JSONDecodeError:
        raise HTTPException(status_code=500, detail="AI returned invalid response format")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to tailor resume: {str(e)}")

