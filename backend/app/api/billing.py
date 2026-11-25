"""Plan & usage API.

Payment processing (Stripe) is intentionally not wired until keys are supplied.
This endpoint exposes the honest current state: plan, AI credit balance and
real usage counts computed from the database.
"""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import security_service
from app.models.application import JobApplication
from app.models.interview import InterviewSessionReport
from app.models.resume import Resume
from app.models.user import User

router = APIRouter(prefix="/billing", tags=["Billing"])

PLANS = {
    "free": {"ai_credits": 25, "name": "Standard Node"},
    "pro": {"ai_credits": 500, "name": "Pro Cluster"},
    "institutional": {"ai_credits": 5000, "name": "Institutional"},
}


class PlanRequest(BaseModel):
    plan: str


@router.get("/summary")
def billing_summary(
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == current_user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    plan = user.plan or "free"
    return {
        "plan": plan,
        "plan_name": PLANS.get(plan, PLANS["free"])["name"],
        "ai_credits": user.ai_credits if user.ai_credits is not None else 0,
        "usage": {
            "resumes": db.query(Resume).filter(Resume.user_id == current_user_id).count(),
            "applications": db.query(JobApplication).filter(JobApplication.user_id == current_user_id).count(),
            "interviews": db.query(InterviewSessionReport).filter(InterviewSessionReport.user_id == current_user_id).count(),
        },
        "checkout_enabled": False,  # set true once Stripe keys are configured
    }


@router.post("/select-plan")
def select_plan(
    payload: PlanRequest,
    current_user_id: int = Depends(security_service.get_user_from_token),
    db: Session = Depends(get_db),
):
    if payload.plan not in PLANS:
        raise HTTPException(status_code=400, detail="Unknown plan")
    user = db.query(User).filter(User.id == current_user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.plan = payload.plan
    user.ai_credits = PLANS[payload.plan]["ai_credits"]
    db.commit()
    return {"plan": user.plan, "ai_credits": user.ai_credits, "checkout_enabled": False}
