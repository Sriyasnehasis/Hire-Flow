"""Institution (B2B) API — organizations, cohorts, members, branded templates,
credential verification and cohort analytics."""

from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import security_service
from app.models.application import JobApplication
from app.models.interview import InterviewSessionReport
from app.models.organization import (
    BrandedTemplate,
    Cohort,
    Organization,
    OrganizationMember,
    Verification,
)
from app.models.resume import Resume
from app.models.user import User

router = APIRouter(prefix="/orgs", tags=["Institutions"])
verifications_router = APIRouter(prefix="/verifications", tags=["Verifications"])


# ── Schemas ────────────────────────────────────────────────────────────────
class OrgCreate(BaseModel):
    name: str
    slug: str
    logo_url: Optional[str] = None
    primary_color: Optional[str] = "#C2762E"


class CohortCreate(BaseModel):
    name: str
    graduation_year: Optional[int] = None


class MemberCreate(BaseModel):
    email: str
    role: str = "student"  # admin | faculty | student
    cohort_id: Optional[str] = None


class TemplateCreate(BaseModel):
    name: str
    template_id: str
    logo_url: Optional[str] = None
    primary_color: Optional[str] = None


class VerificationCreate(BaseModel):
    document_type: str
    document_url: str


class ReviewRequest(BaseModel):
    status: str  # verified | rejected


# ── Helpers ────────────────────────────────────────────────────────────────
def _membership(db: Session, org_id: str, user_id: int) -> Optional[OrganizationMember]:
    return (
        db.query(OrganizationMember)
        .filter(
            OrganizationMember.organization_id == org_id,
            OrganizationMember.user_id == user_id,
        )
        .first()
    )


def _require_role(db: Session, org_id: str, user_id: int, roles: List[str]) -> OrganizationMember:
    membership = _membership(db, org_id, user_id)
    if not membership or membership.role not in roles:
        raise HTTPException(status_code=403, detail="You don't have permission for this organization.")
    return membership


def _org_or_404(db: Session, org_id: str) -> Organization:
    org = db.query(Organization).filter(Organization.id == org_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Organization not found")
    return org


# ── Organizations ──────────────────────────────────────────────────────────
@router.post("")
def create_org(
    payload: OrgCreate,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    existing = db.query(Organization).filter(Organization.slug == payload.slug.lower()).first()
    if existing:
        raise HTTPException(status_code=400, detail="That slug is already taken.")

    org = Organization(
        name=payload.name,
        slug=payload.slug.lower(),
        logo_url=payload.logo_url,
        primary_color=payload.primary_color,
        created_by=current_user_id,
    )
    db.add(org)
    db.flush()
    user = db.query(User).filter(User.id == current_user_id).first()
    db.add(
        OrganizationMember(
            organization_id=org.id,
            user_id=current_user_id,
            email=user.email if user else "",
            role="admin",
        )
    )
    db.commit()
    return {"id": org.id, "name": org.name, "slug": org.slug, "role": "admin"}


@router.get("")
def list_my_orgs(
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(Organization, OrganizationMember.role)
        .join(OrganizationMember, OrganizationMember.organization_id == Organization.id)
        .filter(OrganizationMember.user_id == current_user_id)
        .all()
    )
    return [
        {
            "id": org.id,
            "name": org.name,
            "slug": org.slug,
            "logo_url": org.logo_url,
            "primary_color": org.primary_color,
            "role": role,
        }
        for org, role in rows
    ]


@router.get("/{org_id}")
def get_org(
    org_id: str,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    _require_role(db, org_id, current_user_id, ["admin", "faculty", "student"])
    org = _org_or_404(db, org_id)
    return {
        "id": org.id, "name": org.name, "slug": org.slug,
        "logo_url": org.logo_url, "primary_color": org.primary_color,
    }


# ── Cohorts ────────────────────────────────────────────────────────────────
@router.post("/{org_id}/cohorts")
def create_cohort(
    org_id: str,
    payload: CohortCreate,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    _require_role(db, org_id, current_user_id, ["admin", "faculty"])
    _org_or_404(db, org_id)
    cohort = Cohort(
        organization_id=org_id,
        name=payload.name,
        graduation_year=payload.graduation_year,
    )
    db.add(cohort)
    db.commit()
    return {"id": cohort.id, "name": cohort.name, "graduation_year": cohort.graduation_year}


@router.get("/{org_id}/cohorts")
def list_cohorts(
    org_id: str,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    _require_role(db, org_id, current_user_id, ["admin", "faculty", "student"])
    rows = db.query(Cohort).filter(Cohort.organization_id == org_id).all()
    return [
        {"id": c.id, "name": c.name, "graduation_year": c.graduation_year}
        for c in rows
    ]


# ── Members ────────────────────────────────────────────────────────────────
@router.post("/{org_id}/members")
def add_member(
    org_id: str,
    payload: MemberCreate,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    _require_role(db, org_id, current_user_id, ["admin", "faculty"])
    _org_or_404(db, org_id)
    if payload.role not in ("admin", "faculty", "student"):
        raise HTTPException(status_code=400, detail="Invalid role")

    linked_user = db.query(User).filter(User.email == payload.email.lower()).first()
    member = OrganizationMember(
        organization_id=org_id,
        email=payload.email.lower(),
        role=payload.role,
        cohort_id=payload.cohort_id,
        user_id=linked_user.id if linked_user else None,
    )
    db.add(member)
    db.commit()
    return {
        "id": member.id, "email": member.email, "role": member.role,
        "linked": linked_user is not None,
    }


@router.get("/{org_id}/members")
def list_members(
    org_id: str,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    _require_role(db, org_id, current_user_id, ["admin", "faculty", "student"])
    rows = db.query(OrganizationMember).filter(OrganizationMember.organization_id == org_id).all()
    return [
        {
            "id": m.id, "email": m.email, "role": m.role,
            "user_id": m.user_id, "cohort_id": m.cohort_id,
            "joined_at": m.joined_at.isoformat() if m.joined_at else None,
        }
        for m in rows
    ]


# ── Cohort analytics ───────────────────────────────────────────────────────
@router.get("/{org_id}/analytics")
def org_analytics(
    org_id: str,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    _require_role(db, org_id, current_user_id, ["admin", "faculty"])
    members = db.query(OrganizationMember).filter(OrganizationMember.organization_id == org_id).all()
    user_ids = [m.user_id for m in members if m.user_id]

    resumes = 0
    avg_match = 0
    interviews = 0
    applications = 0
    verified = 0
    if user_ids:
        resumes = db.query(func.count(Resume.id)).filter(Resume.user_id.in_(user_ids)).scalar() or 0
        avg_match = db.query(func.avg(Resume.ats_score)).filter(Resume.user_id.in_(user_ids)).scalar() or 0
        interviews = (
            db.query(func.count(InterviewSessionReport.id))
            .filter(InterviewSessionReport.user_id.in_(user_ids)).scalar() or 0
        )
        applications = (
            db.query(func.count(JobApplication.id))
            .filter(JobApplication.user_id.in_(user_ids)).scalar() or 0
        )
        verified = (
            db.query(func.count(Verification.id))
            .filter(Verification.user_id.in_(user_ids), Verification.status == "verified").scalar() or 0
        )

    return {
        "total_members": len(members),
        "students": len([m for m in members if m.role == "student"]),
        "resumes_built": resumes,
        "average_match_score": round(float(avg_match), 1),
        "mock_interviews": interviews,
        "applications": applications,
        "verified_credentials": verified,
        "cohorts": len(db.query(Cohort).filter(Cohort.organization_id == org_id).all()),
    }


# ── Branded templates ──────────────────────────────────────────────────────
@router.post("/{org_id}/templates")
def create_template(
    org_id: str,
    payload: TemplateCreate,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    _require_role(db, org_id, current_user_id, ["admin"])
    template = BrandedTemplate(
        organization_id=org_id,
        name=payload.name,
        template_id=payload.template_id,
        logo_url=payload.logo_url,
        primary_color=payload.primary_color,
    )
    db.add(template)
    db.commit()
    return {"id": template.id, "name": template.name, "template_id": template.template_id}


@router.get("/{org_id}/templates")
def list_templates(
    org_id: str,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    _require_role(db, org_id, current_user_id, ["admin", "faculty", "student"])
    rows = db.query(BrandedTemplate).filter(BrandedTemplate.organization_id == org_id).all()
    return [
        {
            "id": t.id, "name": t.name, "template_id": t.template_id,
            "logo_url": t.logo_url, "primary_color": t.primary_color,
            "is_active": t.is_active,
        }
        for t in rows
    ]


# ── Credential verification ────────────────────────────────────────────────
@verifications_router.post("")
def request_verification(
    payload: VerificationCreate,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    v = Verification(
        user_id=current_user_id,
        document_type=payload.document_type,
        document_url=payload.document_url,
    )
    db.add(v)
    db.commit()
    return {"id": v.id, "status": v.status, "document_type": v.document_type}


@verifications_router.get("/me")
def my_verifications(
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(Verification)
        .filter(Verification.user_id == current_user_id)
        .order_by(Verification.created_at.desc())
        .all()
    )
    return [
        {
            "id": v.id, "document_type": v.document_type, "status": v.status,
            "created_at": v.created_at.isoformat() if v.created_at else None,
        }
        for v in rows
    ]


@verifications_router.post("/{verification_id}/review")
def review_verification(
    verification_id: str,
    payload: ReviewRequest,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    if payload.status not in ("verified", "rejected"):
        raise HTTPException(status_code=400, detail="Invalid status")
    v = db.query(Verification).filter(Verification.id == verification_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Verification not found")
    # Only an org admin/faculty can review.
    is_reviewer = (
        db.query(OrganizationMember)
        .filter(
            OrganizationMember.user_id == current_user_id,
            OrganizationMember.role.in_(["admin", "faculty"]),
        )
        .first()
    )
    if not is_reviewer:
        raise HTTPException(status_code=403, detail="Only institution staff can review credentials.")
    v.status = payload.status
    v.reviewed_by = current_user_id
    v.reviewed_at = datetime.utcnow()
    db.commit()
    return {"id": v.id, "status": v.status}
