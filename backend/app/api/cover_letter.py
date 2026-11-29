"""Cover Letter API — generation from real resume data, saving and export."""

import json
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import security_service
from app.models.cover_letter import CoverLetter
from app.models.resume import Resume
from app.models.user import User
from app.services import ai_service

router = APIRouter(prefix="/cover-letter", tags=["Cover Letter"])


class CoverLetterRequest(BaseModel):
    full_name: str
    profession: str
    skills: List[str] = []
    company_name: str
    job_title: str
    job_description: Optional[str] = ""
    tone: Optional[str] = "professional"
    resume_id: Optional[int] = None
    template: Optional[str] = "professional"
    save: Optional[bool] = False


def _resume_context(resume: Resume | None) -> dict:
    if not resume:
        return {}
    return {
        "summary": resume.summary or "",
        "skills": json.loads(resume.parsed_skills or "[]"),
        "experience": json.loads(resume.parsed_experience or "[]"),
        "projects": json.loads(resume.parsed_projects or "[]"),
        "education": json.loads(resume.parsed_education or "[]"),
    }


@router.post("/generate")
async def generate_cover_letter(
    request: CoverLetterRequest,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    """Generate a tailored cover letter using the user's real resume content."""
    resume = None
    if request.resume_id:
        resume = db.query(Resume).filter(
            Resume.id == request.resume_id,
            Resume.user_id == current_user_id,
        ).first()
    else:
        resume = db.query(Resume).filter(
            Resume.user_id == current_user_id, Resume.is_current == True
        ).first()

    context = _resume_context(resume)
    skills = request.skills or context.get("skills") or []
    profession = request.profession or (resume.title if resume else "") or ""

    result = await ai_service.generate_cover_letter(
        full_name=request.full_name,
        profession=profession,
        skills=skills,
        company_name=request.company_name,
        job_title=request.job_title,
        job_description=request.job_description or "",
        tone=request.tone or "professional",
        resume_context=context,
    )

    saved_id = None
    if request.save:
        letter = CoverLetter(
            user_id=current_user_id,
            resume_id=resume.id if resume else None,
            company_name=request.company_name,
            job_title=request.job_title,
            tone=request.tone or "professional",
            template=request.template or "professional",
            content=result,
        )
        db.add(letter)
        db.commit()
        db.refresh(letter)
        saved_id = letter.id

    return {
        "cover_letter": result,
        "status": "success",
        "resume_id": resume.id if resume else None,
        "saved_id": saved_id,
        "used_real_resume": bool(resume),
    }


class SaveRequest(BaseModel):
    company_name: str
    job_title: str
    content: str
    tone: Optional[str] = "professional"
    template: Optional[str] = "professional"
    resume_id: Optional[int] = None


@router.post("/save")
def save_cover_letter(
    payload: SaveRequest,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    letter = CoverLetter(
        user_id=current_user_id,
        resume_id=payload.resume_id,
        company_name=payload.company_name,
        job_title=payload.job_title,
        tone=payload.tone or "professional",
        template=payload.template or "professional",
        content=payload.content,
    )
    db.add(letter)
    db.commit()
    db.refresh(letter)
    return {"id": letter.id, "status": "saved"}


@router.get("/list")
def list_cover_letters(
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(CoverLetter)
        .filter(CoverLetter.user_id == current_user_id)
        .order_by(CoverLetter.created_at.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "company_name": r.company_name,
            "job_title": r.job_title,
            "tone": r.tone,
            "template": r.template,
            "content": r.content,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@router.delete("/{letter_id}")
def delete_cover_letter(
    letter_id: str,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    letter = db.query(CoverLetter).filter(
        CoverLetter.id == letter_id,
        CoverLetter.user_id == current_user_id,
    ).first()
    if not letter:
        raise HTTPException(status_code=404, detail="Cover letter not found")
    db.delete(letter)
    db.commit()
    return {"status": "deleted"}


class DownloadRequest(BaseModel):
    full_name: str
    cover_letter: str
    template: Optional[str] = "professional"


@router.post("/download")
async def download_cover_letter(payload: DownloadRequest):
    """Download the generated letter as a styled PDF."""
    from app.utils.pdf_gen import generate_pdf_cover_letter

    pdf_bytes = generate_pdf_cover_letter(payload.full_name, payload.cover_letter)
    filename = f"{payload.full_name.replace(' ', '_')}_Cover_Letter.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
