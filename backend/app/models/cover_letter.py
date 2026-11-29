"""Saved AI-generated cover letters."""

import uuid
from datetime import datetime

from sqlalchemy import Column, String, Integer, DateTime, ForeignKey, Text

from app.core.db import Base


def _uuid() -> str:
    return str(uuid.uuid4())


class CoverLetter(Base):
    __tablename__ = "cover_letters"

    id = Column(String, primary_key=True, default=_uuid)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    resume_id = Column(Integer, ForeignKey("resumes.id"), nullable=True)
    company_name = Column(String, nullable=False)
    job_title = Column(String, nullable=False)
    tone = Column(String, default="professional")
    template = Column(String, default="professional")
    content = Column(Text, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
