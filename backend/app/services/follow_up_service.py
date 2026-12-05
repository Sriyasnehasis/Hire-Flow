"""Follow-up email reminders for tracked applications.

Two delivery paths share the same delivery bookkeeping:

* ``user`` — an automatic reminder to the candidate when ``follow_up_at`` is
  due (this is what the background worker sends).
* ``hr`` — a manual follow-up email to a saved HR contact for the same company.

Delivery state lives on the application so a reminder is sent once per
scheduled date. Editing ``follow_up_at`` clears the state and allows a new send.
"""

import asyncio
import html
import os
from datetime import datetime, timedelta
from typing import Optional

from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session

from app.models.application import JobApplication
from app.models.hr_contact import EmailLog, HRContact
from app.models.user import User
from app.services.email_service import email_service

ACTIVE_STATUSES = ("pending", "applied", "interview")
_STALE_SENDING_AFTER = timedelta(minutes=15)


def _frontend_url() -> str:
    return os.getenv("FRONTEND_URL", "https://careerzene.vercel.app").rstrip("/")


def _display_name(user: User) -> str:
    name = (user.full_name or "").strip()
    if name:
        return name
    if user.email:
        return user.email.split("@")[0]
    return "there"


def _format_date(value: Optional[datetime]) -> str:
    if not value:
        return "recently"
    return value.strftime("%d %b %Y")


def find_hr_contact(
    db: Session, user_id: int, company: Optional[str]
) -> Optional[HRContact]:
    """Find a saved HR contact for the application's company."""
    company = (company or "").strip()
    if not company:
        return None
    normalized = company.lower()
    exact = (
        db.query(HRContact)
        .filter(
            HRContact.user_id == user_id,
            func.lower(func.trim(HRContact.company_name)) == normalized,
        )
        .order_by(HRContact.id.asc())
        .first()
    )
    if exact:
        return exact
    # Fall back to a partial match ("Northwind" vs "Northwind Systems").
    return (
        db.query(HRContact)
        .filter(
            HRContact.user_id == user_id,
            func.lower(HRContact.company_name).contains(normalized),
        )
        .order_by(HRContact.id.asc())
        .first()
    )


def _reminder_email(user: User, application: JobApplication) -> tuple[str, str, str]:
    job = application.job_listing
    title = job.title if job else "your application"
    company = job.company if job else "the company"
    applied = _format_date(application.applied_at)
    tracker_url = f"{_frontend_url()}/tracker"
    subject = f"Follow-up due: {title} at {company}"
    body = (
        f"Hi {_display_name(user)},\n\n"
        f"This is your CareerZene reminder to follow up on your application for "
        f"{title} at {company}.\n\n"
        f"Applied: {applied}\n"
        f"Current stage: {application.status}\n\n"
        "A short note to the recruiter or hiring manager reaffirming your "
        "interest is usually enough. You can also log what you sent in your "
        "tracker.\n\n"
        f"Open your tracker: {tracker_url}\n\n"
        "— CareerZene"
    )
    html_body = email_service.generate_html_email(
        "Time to follow up",
        (
            f"<p>Hi {html.escape(_display_name(user))},</p>"
            f"<p>This is your reminder to follow up on your application for "
            f"<strong>{html.escape(title)}</strong> at "
            f"<strong>{html.escape(company)}</strong>.</p>"
            f"<p>Applied: {html.escape(applied)}<br/>"
            f"Current stage: {html.escape(application.status)}</p>"
            f"<p>A short note to the recruiter or hiring manager reaffirming "
            f"your interest is usually enough.</p>"
            f'<p><a class="cta-button" href="{html.escape(tracker_url)}">'
            "Open your tracker</a></p>"
        ),
        footer_text="You set this follow-up date in your CareerZene tracker.",
    )
    return subject, body, html_body


def _hr_email(
    user: User, application: JobApplication, contact: HRContact
) -> tuple[str, str, str]:
    job = application.job_listing
    title = job.title if job else "the role"
    company = job.company if job else contact.company_name
    applied = _format_date(application.applied_at)
    subject = f"Following up on my application for {title}"
    body = (
        f"Dear {contact.first_name},\n\n"
        f"I hope you are doing well. I am following up on my application for "
        f"{title} at {company}, submitted on {applied}. I remain very "
        "interested in the role and would be glad to provide any additional "
        "information you need.\n\n"
        "Thank you for your time.\n\n"
        f"Best regards,\n{_display_name(user)}\n{user.email or ''}"
    )
    html_body = email_service.generate_html_email(
        f"Following up on {title}",
        (
            f"<p>Dear {html.escape(contact.first_name)},</p>"
            f"<p>I hope you are doing well. I am following up on my application "
            f"for <strong>{html.escape(title)}</strong> at "
            f"<strong>{html.escape(company)}</strong>, submitted on "
            f"{html.escape(applied)}. I remain very interested in the role and "
            "would be glad to provide any additional information you need.</p>"
            "<p>Thank you for your time.</p>"
            f"<p>Best regards,<br/>{html.escape(_display_name(user))}"
            f"<br/>{html.escape(user.email or '')}</p>"
        ),
    )
    return subject, body, html_body


def send_follow_up_email(
    db: Session,
    application: JobApplication,
    user: User,
    channel: str = "user",
) -> dict:
    """Send one follow-up email and persist the delivery result."""
    if channel not in ("user", "hr"):
        raise ValueError("channel must be 'user' or 'hr'")

    contact: Optional[HRContact] = None
    if channel == "hr":
        company = application.job_listing.company if application.job_listing else None
        contact = find_hr_contact(db, user.id, company)
        if not contact:
            raise ValueError(
                "No HR contact saved for this company. Add one in HR Contacts first."
            )
        recipient = contact.email
        subject, body, html_body = _hr_email(user, application, contact)
    else:
        if not user.email:
            raise ValueError("Your account has no email address to send to.")
        recipient = user.email
        subject, body, html_body = _reminder_email(user, application)

    result = email_service.send_email(
        recipient_email=recipient,
        subject=subject,
        body=body,
        html_body=html_body,
    )
    raw_status = result.get("status")
    status = "sent" if raw_status == "sent" else "demo" if raw_status == "demo" else "failed"

    application.follow_up_reminder_status = status
    application.follow_up_reminder_sent_at = (
        datetime.utcnow() if status in ("sent", "demo") else None
    )
    application.follow_up_reminder_channel = channel
    application.follow_up_reminder_recipient = recipient
    application.follow_up_reminder_error = (
        (result.get("error") or result.get("message")) if status == "failed" else None
    )
    application.last_updated = datetime.utcnow()

    if channel == "hr" and contact:
        db.add(
            EmailLog(
                user_id=user.id,
                hr_contact_id=contact.id,
                recipient_email=recipient,
                subject=subject,
                body=body,
                status="sent" if status in ("sent", "demo") else "failed",
                sent_at=datetime.utcnow() if status in ("sent", "demo") else None,
                error_message=result.get("error") if status == "failed" else None,
            )
        )
        contact.last_email_sent_at = datetime.utcnow()
        if contact.status == "new":
            contact.status = "contacted"

    db.commit()
    db.refresh(application)
    return {
        "status": status,
        "channel": channel,
        "recipient": recipient,
        "subject": subject,
        "message": result.get("message"),
    }


def run_due_follow_up_reminders(db: Session) -> dict:
    """Send reminders for applications whose follow-up date has arrived.

    Each application is claimed with a conditional update before sending, so
    overlapping worker runs cannot deliver the same reminder twice.
    """
    now = datetime.utcnow()
    stale_before = now - _STALE_SENDING_AFTER
    max_per_run = max(1, int(os.getenv("FOLLOWUP_MAX_PER_RUN", "25")))
    due = (
        db.query(JobApplication)
        .filter(
            JobApplication.follow_up_at.isnot(None),
            JobApplication.follow_up_at <= now,
            JobApplication.status.in_(ACTIVE_STATUSES),
            or_(
                JobApplication.follow_up_reminder_status.is_(None),
                and_(
                    JobApplication.follow_up_reminder_status == "sending",
                    JobApplication.last_updated < stale_before,
                ),
            ),
        )
        .order_by(JobApplication.follow_up_at.asc())
        .limit(max_per_run)
        .all()
    )

    sent = failed = skipped = 0
    for application in due:
        claimed = (
            db.query(JobApplication)
            .filter(
                JobApplication.id == application.id,
                or_(
                    JobApplication.follow_up_reminder_status.is_(None),
                    and_(
                        JobApplication.follow_up_reminder_status == "sending",
                        JobApplication.last_updated < stale_before,
                    ),
                ),
            )
            .update(
                {
                    "follow_up_reminder_status": "sending",
                    "last_updated": now,
                },
                synchronize_session=False,
            )
        )
        db.commit()
        if not claimed:
            skipped += 1
            continue

        user = db.query(User).filter(User.id == application.user_id).first()
        if not user:
            application.follow_up_reminder_status = "failed"
            application.follow_up_reminder_error = "User account not found"
            db.commit()
            failed += 1
            continue

        try:
            result = send_follow_up_email(db, application, user, channel="user")
            if result["status"] in ("sent", "demo"):
                sent += 1
            else:
                failed += 1
        except Exception as exc:  # noqa: BLE001 - keep the worker alive
            application.follow_up_reminder_status = "failed"
            application.follow_up_reminder_error = str(exc)
            application.last_updated = datetime.utcnow()
            db.commit()
            failed += 1

    return {"due": len(due), "sent": sent, "failed": failed, "skipped": skipped}


def _run_worker_pass() -> None:
    from app.core.db import SessionLocal

    db = SessionLocal()
    try:
        result = run_due_follow_up_reminders(db)
        if result["sent"] or result["failed"]:
            print(
                "[FOLLOWUP] due={due} sent={sent} failed={failed} "
                "skipped={skipped}".format(**result)
            )
    finally:
        db.close()


async def follow_up_worker_loop() -> None:
    """Periodically send due reminders while the API process is awake."""
    initial = int(os.getenv("FOLLOWUP_INITIAL_DELAY_SECONDS", "45"))
    interval = max(60, int(os.getenv("FOLLOWUP_INTERVAL_SECONDS", "600")))
    await asyncio.sleep(initial)
    while True:
        try:
            await asyncio.to_thread(_run_worker_pass)
        except Exception as exc:  # noqa: BLE001 - never kill the worker loop
            print(f"[FOLLOWUP] worker pass failed: {exc}")
        await asyncio.sleep(interval)
