from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from typing import List, Optional
from datetime import datetime, timezone
import json
from app.core.db import get_db
from app.core.security import security_service
from app.models.user import User
from app.models.job import JobListing
from app.models.resume import Resume
from app.models.application import JobApplication, ApplicationStatus
from app.services.ai_service import get_ats_score
from app.services.follow_up_service import find_hr_contact, send_follow_up_email
from app.utils.resume_helpers import compile_resume_text
from pydantic import BaseModel

router = APIRouter(prefix="/applications", tags=["Job Applications"])


def _parse_dt(value: Optional[str]) -> Optional[datetime]:
    """Parse an ISO datetime from the client and normalise it to naive UTC."""
    if not value:
        return None
    cleaned = value.strip().replace("Z", "+00:00")
    parsed = datetime.fromisoformat(cleaned)
    if parsed.tzinfo is not None:
        parsed = parsed.astimezone(timezone.utc).replace(tzinfo=None)
    return parsed


def _iso_utc(value: Optional[datetime]) -> Optional[str]:
    """Serialise a naive-UTC datetime with an explicit Z so clients agree."""
    if not value:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _load_history(raw: Optional[str]) -> list:
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, list) else []
    except (ValueError, TypeError):
        return []


def _append_history(raw: Optional[str], new_status: str) -> str:
    history = _load_history(raw)
    history.append({"status": new_status, "at": datetime.now(timezone.utc).isoformat()})
    return json.dumps(history)


def _effective_notes(application: JobApplication) -> Optional[str]:
    """Prefer the main notes field, but fall back to legacy interview notes."""
    return (
        application.notes
        if application.notes is not None
        else application.interview_notes
    )


def _resume_text_for(resume: Optional[Resume]) -> Optional[str]:
    """Return a resume's plain text, compiling built resumes on demand."""
    if not resume:
        return None
    if not resume.raw_text:
        resume.raw_text = compile_resume_text(resume)
    return resume.raw_text or None


def _resolve_submission_resume(
    db: Session, user: User, resume_id: Optional[int]
) -> tuple[Optional[Resume], str]:
    """Resolve the resume a new application should be submitted with."""
    resume = None
    if resume_id:
        resume = (
            db.query(Resume)
            .filter(Resume.id == resume_id, Resume.user_id == user.id)
            .first()
        )
        if not resume:
            raise HTTPException(status_code=404, detail="Resume not found")
    else:
        resume = (
            db.query(Resume)
            .filter(Resume.user_id == user.id, Resume.is_current == True)
            .first()
        )

    snapshot = _resume_text_for(resume)
    if snapshot:
        return resume, snapshot

    # No saved resume text: fall back to the synced profile text.
    if user.resume_text:
        return resume, user.resume_text

    raise HTTPException(status_code=400, detail="Please upload your resume first")


def _current_resume_text(db: Session, user: User) -> Optional[str]:
    """Best-effort current resume text for applications without a snapshot."""
    if user.resume_text:
        return user.resume_text
    resume = (
        db.query(Resume)
        .filter(Resume.user_id == user.id, Resume.is_current == True)
        .first()
    )
    text = _resume_text_for(resume)
    if text:
        user.resume_text = text
        db.commit()
    return text


class JobApplicationResponse(BaseModel):
    id: int
    user_id: int
    job_listing_id: int
    status: str
    ai_match_score: float = None
    applied_at: str

    class Config:
        from_attributes = True


class ApplicationRequest(BaseModel):
    job_listing_id: int
    resume_id: int = None  # Optional, uses current resume if not provided
    status: Optional[str] = "applied"  # e.g., "applied" or "pending" (bookmarked)


class ApplicationStatusUpdate(BaseModel):
    status: Optional[str] = None  # applied, rejected, interview, accepted, withdrawn, pending
    interview_scheduled: Optional[str] = None  # ISO datetime; null clears it
    follow_up_at: Optional[str] = None  # ISO datetime; null clears it
    notes: Optional[str] = None  # null clears notes


class FollowUpRequest(BaseModel):
    channel: str = "auto"  # auto, user, hr


@router.post("/apply")
async def apply_to_job(
    payload: ApplicationRequest,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Apply or bookmark a job by job_listing_id"""
    # Check if job exists
    job = db.query(JobListing).filter(JobListing.id == payload.job_listing_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job listing not found")

    # Check if user has resume
    user = db.query(User).filter(User.id == current_user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Capture the resume version being submitted so this application's skill
    # gap keeps reflecting it even after the resume is edited later.
    submission_resume, resume_snapshot = _resolve_submission_resume(
        db, user, payload.resume_id
    )

    # Validate status parameter
    target_status = payload.status or "applied"
    try:
        ApplicationStatus(target_status)
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid status. Must be one of: {[s.value for s in ApplicationStatus]}"
        )

    # Check if already tracked
    existing = db.query(JobApplication).filter(
        JobApplication.user_id == current_user_id,
        JobApplication.job_listing_id == payload.job_listing_id
    ).first()
    
    if existing:
        # If it's already there but status is different, update the status
        if existing.status != target_status:
            existing.status = target_status
            existing.status_history = _append_history(existing.status_history, target_status)
            existing.last_updated = datetime.utcnow()
            db.commit()
            db.refresh(existing)
            return {
                "message": f"Job application status updated to {target_status}",
                "application_id": existing.id,
                "match_score": existing.ai_match_score,
                "job_title": job.title,
                "company": job.company
            }
        raise HTTPException(status_code=400, detail=f"You have already added this job as {target_status}")

    # Calculate match score against the submitted resume snapshot
    try:
        analysis = await get_ats_score(resume_snapshot, job.description or "")
        match_score = float(analysis.get("score", 0))
    except:
        match_score = 0.0

    # Create application
    application = JobApplication(
        user_id=current_user_id,
        job_listing_id=payload.job_listing_id,
        status=target_status,
        ai_match_score=match_score,
        applied_at=datetime.utcnow(),
        status_history=_append_history(None, target_status),
        resume_id=submission_resume.id if submission_resume else None,
        resume_snapshot=resume_snapshot,
    )
    
    db.add(application)
    db.commit()
    db.refresh(application)

    return {
        "message": "Application submitted successfully",
        "application_id": application.id,
        "match_score": match_score,
        "job_title": job.title,
        "company": job.company
    }


@router.get("")
async def list_applications(
    status: str = None,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Get all job applications for current user with optional status filter"""
    query = db.query(JobApplication).filter(JobApplication.user_id == current_user_id)
    
    if status:
        query = query.filter(JobApplication.status == status)
    
    applications = query.order_by(JobApplication.applied_at.desc()).all()
    
    result = []
    for app in applications:
        result.append({
            "id": app.id,
            "job_id": app.job_listing_id,
            "job_title": app.job_listing.title if app.job_listing else "N/A",
            "company": app.job_listing.company if app.job_listing else "N/A",
            "location": app.job_listing.location if app.job_listing else "N/A",
            "job_url": app.job_listing.job_url if app.job_listing else None,
            "source": app.job_listing.source if app.job_listing else None,
            "status": app.status,
            "ai_match_score": app.ai_match_score,
            "applied_at": _iso_utc(app.applied_at),
            "last_updated": _iso_utc(app.last_updated),
            "interview_scheduled": _iso_utc(app.interview_scheduled),
            "follow_up_at": _iso_utc(app.follow_up_at),
            "notes": _effective_notes(app),
            "status_history": _load_history(app.status_history),
            "resume_id": app.resume_id,
            "has_resume_snapshot": bool(app.resume_snapshot),
            "follow_up_reminder_status": app.follow_up_reminder_status,
            "follow_up_reminder_sent_at": _iso_utc(app.follow_up_reminder_sent_at),
            "follow_up_reminder_channel": app.follow_up_reminder_channel,
            "follow_up_reminder_recipient": app.follow_up_reminder_recipient,
            "follow_up_reminder_error": app.follow_up_reminder_error,
        })
    
    return result


@router.get("/{application_id}")
async def get_application_details(
    application_id: int,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Get detailed application information"""
    application = db.query(JobApplication).filter(
        JobApplication.id == application_id,
        JobApplication.user_id == current_user_id
    ).first()
    
    if not application:
        raise HTTPException(status_code=404, detail="Application not found")
    
    job = application.job_listing
    
    return {
        "id": application.id,
        "job": {
            "id": job.id,
            "title": job.title,
            "company": job.company,
            "location": job.location,
            "description": job.description,
            "url": job.job_url,
            "source": job.source
        },
        "status": application.status,
        "ai_match_score": application.ai_match_score,
        "cover_letter": application.cover_letter,
        "notes": _effective_notes(application),
        "applied_at": _iso_utc(application.applied_at),
        "last_updated": _iso_utc(application.last_updated),
        "interview_scheduled": _iso_utc(application.interview_scheduled),
        "interview_notes": application.interview_notes,
        "follow_up_at": _iso_utc(application.follow_up_at),
        "status_history": _load_history(application.status_history),
        "resume_id": application.resume_id,
        "has_resume_snapshot": bool(application.resume_snapshot),
        "follow_up_reminder_status": application.follow_up_reminder_status,
        "follow_up_reminder_sent_at": _iso_utc(application.follow_up_reminder_sent_at),
        "follow_up_reminder_channel": application.follow_up_reminder_channel,
        "follow_up_reminder_recipient": application.follow_up_reminder_recipient,
        "follow_up_reminder_error": application.follow_up_reminder_error,
    }


@router.patch("/{application_id}/status")
async def update_application_status(
    application_id: int,
    payload: ApplicationStatusUpdate,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Update application status (applied, rejected, interview, accepted, withdrawn)"""
    application = db.query(JobApplication).filter(
        JobApplication.id == application_id,
        JobApplication.user_id == current_user_id
    ).first()
    
    if not application:
        raise HTTPException(status_code=404, detail="Application not found")
    
    # Validate status when provided
    if payload.status is not None:
        try:
            ApplicationStatus(payload.status)
        except ValueError:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid status. Must be one of: {[s.value for s in ApplicationStatus]}"
            )

        if payload.status != application.status:
            application.status = payload.status
            application.status_history = _append_history(
                application.status_history, payload.status
            )

    # Use model_fields_set so an explicit null clears the field while an
    # omitted field leaves it untouched.
    fields_set = payload.model_fields_set
    if "interview_scheduled" in fields_set:
        application.interview_scheduled = _parse_dt(payload.interview_scheduled)

    if "follow_up_at" in fields_set:
        new_follow_up = _parse_dt(payload.follow_up_at)
        if new_follow_up != application.follow_up_at:
            # A new date is a new reminder; clear the previous delivery state.
            application.follow_up_reminder_status = None
            application.follow_up_reminder_sent_at = None
            application.follow_up_reminder_channel = None
            application.follow_up_reminder_recipient = None
            application.follow_up_reminder_error = None
        application.follow_up_at = new_follow_up

    if "notes" in fields_set:
        application.notes = payload.notes

    application.last_updated = datetime.utcnow()
    db.commit()
    db.refresh(application)

    return {
        "id": application.id,
        "status": application.status,
        "ai_match_score": application.ai_match_score,
        "notes": _effective_notes(application),
        "interview_scheduled": _iso_utc(application.interview_scheduled),
        "follow_up_at": _iso_utc(application.follow_up_at),
        "status_history": _load_history(application.status_history),
        "follow_up_reminder_status": application.follow_up_reminder_status,
        "follow_up_reminder_sent_at": _iso_utc(application.follow_up_reminder_sent_at),
        "follow_up_reminder_channel": application.follow_up_reminder_channel,
        "follow_up_reminder_recipient": application.follow_up_reminder_recipient,
        "follow_up_reminder_error": application.follow_up_reminder_error,
        "last_updated": _iso_utc(application.last_updated),
        "message": "Application updated"
    }


@router.post("/{application_id}/notes")
async def add_application_notes(
    application_id: int,
    notes: dict,  # {"notes": "Interview went well..."}
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Add or update notes for an application"""
    application = db.query(JobApplication).filter(
        JobApplication.id == application_id,
        JobApplication.user_id == current_user_id
    ).first()
    
    if not application:
        raise HTTPException(status_code=404, detail="Application not found")
    
    application.notes = notes.get("notes")
    application.last_updated = datetime.utcnow()
    db.commit()
    db.refresh(application)
    
    return {"message": "Notes updated", "notes": application.notes}


@router.delete("/{application_id}")
async def withdraw_application(
    application_id: int,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Withdraw an application"""
    application = db.query(JobApplication).filter(
        JobApplication.id == application_id,
        JobApplication.user_id == current_user_id
    ).first()
    
    if not application:
        raise HTTPException(status_code=404, detail="Application not found")
    
    application.status = ApplicationStatus.WITHDRAWN.value
    application.status_history = _append_history(
        application.status_history, ApplicationStatus.WITHDRAWN.value
    )
    application.last_updated = datetime.utcnow()
    db.commit()
    
    return {"message": "Application withdrawn", "application_id": application.id}

@router.post("/{application_id}/follow-up")
def send_follow_up(
    application_id: int,
    payload: Optional[FollowUpRequest] = None,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db)
):
    """Send a follow-up email now.

    channel="user" emails the candidate a reminder, "hr" emails the saved HR
    contact for this company, and "auto" prefers HR when a contact exists.
    """
    application = db.query(JobApplication).filter(
        JobApplication.id == application_id,
        JobApplication.user_id == current_user_id
    ).first()

    if not application:
        raise HTTPException(status_code=404, detail="Application not found")

    closed = {
        ApplicationStatus.REJECTED.value,
        ApplicationStatus.WITHDRAWN.value,
        ApplicationStatus.ACCEPTED.value,
    }
    if application.status in closed:
        raise HTTPException(
            status_code=400,
            detail="This application is closed; no follow-up is needed.",
        )

    user = db.query(User).filter(User.id == current_user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    channel = (payload.channel if payload else "auto") or "auto"
    if channel not in ("auto", "user", "hr"):
        raise HTTPException(
            status_code=400, detail="channel must be auto, user, or hr"
        )
    if channel == "auto":
        company = application.job_listing.company if application.job_listing else None
        channel = "hr" if find_hr_contact(db, user.id, company) else "user"

    try:
        result = send_follow_up_email(db, application, user, channel=channel)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if result["status"] == "demo":
        message = (
            "Demo mode: SMTP is not configured, so the email was logged "
            "instead of sent."
        )
    elif result["status"] == "sent":
        message = (
            "Reminder sent to your email."
            if channel == "user"
            else "Follow-up email sent to your HR contact."
        )
    else:
        message = result.get("message") or "Could not send the email."

    return {
        "application_id": application.id,
        **result,
        "reminder_status": application.follow_up_reminder_status,
        "reminder_sent_at": _iso_utc(application.follow_up_reminder_sent_at),
        "reminder_recipient": application.follow_up_reminder_recipient,
        "message": message,
    }

@router.get("/{application_id}/skill-gaps")
async def get_skill_gaps_for_application(
    application_id: int,
    db: Session = Depends(get_db)
):
    """Get skill gap analysis for a job application"""
    # TODO: Fetch skill gap analysis
    return {
        "matched_skills": [],
        "missing_skills": [],
        "improvement_suggestions": []
    }
