"""
models.py - SQLAlchemy ORM + Pydantic schemas for IntelliHire backend.
Tables mirror the Supabase schema 1:1.
"""
from datetime import datetime
from typing import Any, Dict, List, Optional
import uuid

from sqlalchemy import (  # type: ignore
    Boolean, CheckConstraint, Column, ForeignKey, Index, Integer,
    String, Text, DateTime, func
)
from sqlalchemy.dialects.postgresql import JSONB, UUID  # type: ignore
from sqlalchemy.orm import DeclarativeBase, relationship  # type: ignore

from pydantic import BaseModel, EmailStr, Field  # type: ignore


# ─────────────────────────────────────────────
# SQLAlchemy ORM Models
# ─────────────────────────────────────────────

class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id            = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email         = Column(String, nullable=False, unique=True)
    password_hash = Column(Text, nullable=False)
    full_name     = Column(Text)
    created_at    = Column(DateTime(timezone=True), server_default=func.now())
    updated_at    = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    profile    = relationship("Profile",    back_populates="user", uselist=False, cascade="all, delete-orphan")
    interviews = relationship("Interview",  back_populates="user",                cascade="all, delete-orphan")


class Profile(Base):
    __tablename__ = "profiles"

    id         = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id    = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True)
    full_name  = Column(Text)
    avatar_url = Column(Text)
    role       = Column(
        String, nullable=False, default="recruiter",
        info={"check": "role IN ('candidate','recruiter','hiring_manager','admin')"}
    )
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    user = relationship("User", back_populates="profile")


class Interview(Base):
    __tablename__ = "interviews"

    id                   = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id              = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    candidate_name       = Column(Text, nullable=False, default="")
    candidate_email      = Column(Text)
    candidate_experience = Column(Text, default="")
    job_role             = Column(Text, nullable=False, default="Software Engineer")
    status               = Column(String, nullable=False, default="pending")
    current_round        = Column(String, nullable=False, default="technical")
    overall_score        = Column(Integer)
    technical_score      = Column(Integer)
    coding_score         = Column(Integer)
    behavioral_score     = Column(Integer)
    ai_recommendation    = Column(Text)
    duration_seconds     = Column(Integer, default=0)
    invite_token         = Column(Text, unique=True)
    jd_file_path         = Column(Text)
    jd_text              = Column(Text)                # Extracted JD text stored for conversational grounding
    structured_memory    = Column(JSONB, default={})     # Stores skill_scores, weak_areas, current_focus, etc.
    video_url            = Column(Text, nullable=True)  # Placeholder for recording features
    recording_status     = Column(String, nullable=True) # Placeholder for recording features
    created_at           = Column(DateTime(timezone=True), server_default=func.now())
    updated_at           = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    user       = relationship("User",               back_populates="interviews")
    messages   = relationship("InterviewMessage",   back_populates="interview", cascade="all, delete-orphan")
    questions  = relationship("InterviewQuestion",  back_populates="interview", cascade="all, delete-orphan")
    code_subs  = relationship("CodeSubmission",     back_populates="interview", cascade="all, delete-orphan")
    coding_submissions = relationship("CandidateSubmission", back_populates="interview", cascade="all, delete-orphan")

    __table_args__ = (
        CheckConstraint(
            "status IN ('pending','in_progress','completed','flagged','scheduled')",
            name="interviews_status_check"
        ),
        CheckConstraint(
            "current_round IN ('technical','coding','behavioral')",
            name="interviews_round_check"
        ),
        CheckConstraint(
            "overall_score BETWEEN 0 AND 100",
            name="interviews_overall_score_bounds"
        ),
        CheckConstraint(
            "technical_score BETWEEN 0 AND 100",
            name="interviews_technical_score_bounds"
        ),
        CheckConstraint(
            "coding_score BETWEEN 0 AND 100",
            name="interviews_coding_score_bounds"
        ),
        CheckConstraint(
            "behavioral_score BETWEEN 0 AND 100",
            name="interviews_behavioral_score_bounds"
        ),
        Index("idx_interviews_invite_token", "invite_token"),
        Index("idx_interviews_user_id",      "user_id"),
    )


class InterviewMessage(Base):
    __tablename__ = "interview_messages"

    id           = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    interview_id = Column(UUID(as_uuid=True), ForeignKey("interviews.id", ondelete="CASCADE"), nullable=False)
    question_id  = Column(UUID(as_uuid=True), ForeignKey("interview_questions.id", ondelete="SET NULL"), nullable=True)
    role         = Column(String, nullable=False)
    content      = Column(Text, nullable=False)
    round        = Column(String, nullable=False)
    metadata_    = Column("metadata", JSONB, default={})
    created_at   = Column(DateTime(timezone=True), server_default=func.now())

    interview = relationship("Interview", back_populates="messages")

    __table_args__ = (
        CheckConstraint("role  IN ('ai','user','system')",              name="messages_role_check"),
        CheckConstraint("round IN ('technical','coding','behavioral')", name="messages_round_check"),
        Index("idx_interview_messages_interview_id", "interview_id"),
    )


class CodeSubmission(Base):
    __tablename__ = "code_submissions"

    id                = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    interview_id      = Column(UUID(as_uuid=True), ForeignKey("interviews.id", ondelete="CASCADE"), nullable=False)
    language          = Column(String, nullable=False, default="javascript")
    code              = Column(Text, nullable=False)
    output            = Column(Text)
    passed_tests      = Column(Integer, default=0)
    total_tests       = Column(Integer, default=0)
    execution_time_ms = Column(Integer)
    status            = Column(String, nullable=False, default="pending")
    ai_feedback       = Column(Text)
    created_at        = Column(DateTime(timezone=True), server_default=func.now())

    interview = relationship("Interview", back_populates="code_subs")

    __table_args__ = (
        CheckConstraint(
            "status IN ('pending','running','completed','error')",
            name="code_submissions_status_check"
        ),
        Index("idx_code_submissions_interview_id", "interview_id"),
    )


class CodingQuestion(Base):
    __tablename__ = "coding_questions"

    id           = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    interview_id = Column(UUID(as_uuid=True), ForeignKey("interviews.id", ondelete="CASCADE"))
    title        = Column(Text, nullable=False)
    difficulty   = Column(String, nullable=False, default="medium")
    description  = Column(Text, nullable=False)
    constraints  = Column(Text)
    starter_code = Column(JSONB, nullable=False, default={})
    created_by   = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"))
    selected     = Column(Boolean, nullable=False, default=False)
    created_at   = Column(DateTime(timezone=True), server_default=func.now())

    test_cases  = relationship("CodingTestCase", back_populates="question", cascade="all, delete-orphan")
    submissions = relationship("CandidateSubmission", back_populates="question", cascade="all, delete-orphan")

    __table_args__ = (
        CheckConstraint(
            "difficulty IN ('easy','medium','hard')",
            name="coding_questions_difficulty_check"
        ),
    )


class CodingTestCase(Base):
    __tablename__ = "coding_test_cases"

    id              = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    question_id     = Column(UUID(as_uuid=True), ForeignKey("coding_questions.id", ondelete="CASCADE"), nullable=False)
    input           = Column(Text, nullable=False)
    expected_output = Column(Text, nullable=False)
    is_hidden       = Column(Boolean, nullable=False, default=False)

    question = relationship("CodingQuestion", back_populates="test_cases")


class CandidateSubmission(Base):
    __tablename__ = "candidate_submissions"

    id           = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    interview_id = Column(UUID(as_uuid=True), ForeignKey("interviews.id", ondelete="CASCADE"), nullable=False)
    question_id  = Column(UUID(as_uuid=True), ForeignKey("coding_questions.id", ondelete="CASCADE"), nullable=False)
    code         = Column(Text, nullable=False)
    language     = Column(String, nullable=False)
    submitted_at = Column(DateTime(timezone=True), server_default=func.now())

    interview = relationship("Interview", back_populates="coding_submissions")
    question  = relationship("CodingQuestion", back_populates="submissions")
    result    = relationship("CodingResult", back_populates="submission", uselist=False, cascade="all, delete-orphan")


class CodingResult(Base):
    __tablename__ = "coding_results"

    submission_id  = Column(UUID(as_uuid=True), ForeignKey("candidate_submissions.id", ondelete="CASCADE"), primary_key=True)
    passed_cases   = Column(Integer, nullable=False, default=0)
    failed_cases   = Column(Integer, nullable=False, default=0)
    execution_time = Column(String)
    score          = Column(Integer, nullable=False, default=0)

    submission = relationship("CandidateSubmission", back_populates="result")


class InterviewQuestion(Base):
    __tablename__ = "interview_questions"

    id               = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    interview_id     = Column(UUID(as_uuid=True), ForeignKey("interviews.id", ondelete="CASCADE"), nullable=False)
    question_text    = Column(Text, nullable=False)
    question_type    = Column(String, nullable=False)
    difficulty       = Column(String, nullable=False, default="medium")
    selected         = Column(Boolean, nullable=False, default=False)
    candidate_answer = Column(Text)
    ai_score         = Column(Integer)
    ai_feedback      = Column(Text)
    ideal_answer     = Column(Text)           # Gold-standard answer for comparison
    rubric           = Column(JSONB)           # Scoring rubric JSON
    order_index      = Column(Integer, nullable=False, default=0)
    created_at       = Column(DateTime(timezone=True), server_default=func.now())

    interview = relationship("Interview", back_populates="questions")

    __table_args__ = (
        CheckConstraint(
            "question_type IN ('technical','coding','behavioral')",
            name="questions_type_check"
        ),
        CheckConstraint(
            "difficulty IN ('easy','medium','hard')",
            name="questions_difficulty_check"
        ),
        CheckConstraint(
            "ai_score BETWEEN 0 AND 100",
            name="questions_score_bounds"
        ),
        Index("idx_interview_questions_interview_id", "interview_id"),
    )


# ─────────────────────────────────────────────
# Pydantic Schemas (Request / Response)
# ─────────────────────────────────────────────

class UserRegister(BaseModel):
    email:     EmailStr
    password:  str = Field(min_length=6)
    full_name: Optional[str] = None


class UserLogin(BaseModel):
    email:    EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type:   str = "bearer"
    user_id:      str
    email:        str
    full_name:    Optional[str] = None


# --- Interview ---

class InterviewCreate(BaseModel):
    job_role:         str
    candidate_name:   Optional[str] = ""
    candidate_email:  Optional[str] = None
    invite_token:     Optional[str] = None
    jd_file_path:     Optional[str] = None


class InterviewUpdate(BaseModel):
    status:               Optional[str] = None
    current_round:        Optional[str] = None
    candidate_name:       Optional[str] = None
    candidate_email:      Optional[str] = None
    candidate_experience: Optional[str] = None
    overall_score:        Optional[int] = None
    technical_score:      Optional[int] = None
    coding_score:         Optional[int] = None
    behavioral_score:     Optional[int] = None
    ai_recommendation:    Optional[str] = None
    jd_text:              Optional[str] = None
    structured_memory:    Optional[Dict[str, Any]] = None
    video_url:            Optional[str] = None
    recording_status:     Optional[str] = None


class InterviewOut(BaseModel):
    id:                   str
    user_id:              str
    candidate_name:       str
    candidate_email:      Optional[str]
    candidate_experience: Optional[str]
    job_role:             str
    status:               str
    current_round:        str
    overall_score:        Optional[int]
    technical_score:      Optional[int]
    coding_score:         Optional[int]
    behavioral_score:     Optional[int]
    ai_recommendation:    Optional[str]
    duration_seconds:     Optional[int]
    invite_token:         Optional[str]
    jd_file_path:         Optional[str]
    jd_text:              Optional[str]
    structured_memory:    Optional[Dict[str, Any]]
    video_url:            Optional[str]
    recording_status:     Optional[str]
    created_at:           str
    updated_at:           str

    model_config = {"from_attributes": True}


# --- Messages ---

class MessageOut(BaseModel):
    id:           str
    interview_id: str
    role:         str
    content:      str
    round:        str
    metadata_:    Optional[Dict[str, Any]] = Field(None, alias="metadata")
    created_at:   str

    model_config = {"from_attributes": True, "populate_by_name": True}


# --- Questions ---

class QuestionOut(BaseModel):
    id:               str
    interview_id:     str
    question_text:    str
    question_type:    str
    difficulty:       str
    selected:         bool
    candidate_answer: Optional[str]
    ai_score:         Optional[int]
    ai_feedback:      Optional[str]
    order_index:      int
    created_at:       str

    model_config = {"from_attributes": True}


class QuestionSelectionUpdate(BaseModel):
    id:       str
    selected: bool


class AnswerUpdate(BaseModel):
    candidate_answer: str


# --- Code ---

class CodeExecuteRequest(BaseModel):
    interview_id: str
    code:         str
    language:     str = "javascript"
    test_cases:   Optional[List[Dict[str, Any]]] = None


class CodeExecuteResponse(BaseModel):
    output:        str
    passedTests:   int
    totalTests:    int
    executionTime: int
    status:        str


# --- AI ---

class AIInterviewRequest(BaseModel):
    interview_id: str
    message:      Optional[str] = None
    round:        str
    job_role:     str


class GenerateQuestionsRequest(BaseModel):
    interview_id: str
    jd_text:      str
    mode:         Optional[str] = "jd_only"  # "hybrid", "jd_only", "coding_only"


class ScoreAnswersRequest(BaseModel):
    interview_id: str


class EvaluateInterviewRequest(BaseModel):
    interview_id: str


# --- Candidate (token-based, no auth) ---

class CandidateDetailsUpdate(BaseModel):
    name:       str
    email:      str
    experience: str


# --- Coding Round ---

class CodingTestCaseCreate(BaseModel):
    input:           str
    expected_output: str
    is_hidden:       bool = False


class CodingQuestionCreate(BaseModel):
    title:        str
    difficulty:   str
    description:  str
    constraints:  Optional[str] = None
    starter_code: Dict[str, str]
    test_cases:   List[CodingTestCaseCreate]


class CodingQuestionOut(BaseModel):
    id:           str
    title:        str
    difficulty:   str
    description:  str
    constraints:  Optional[str]
    starter_code: Dict[str, str]
    created_at:   str

    model_config = {"from_attributes": True}


class CodingSubmissionCreate(BaseModel):
    interview_id: str
    question_id:  str
    code:         str
    language:     str


class CodingResultOut(BaseModel):
    passed_cases:   int
    failed_cases:   int
    execution_time: Optional[str]
    score:          int

    model_config = {"from_attributes": True}


class CodingSubmissionOut(BaseModel):
    id:           str
    interview_id: str
    question_id:  str
    code:         str
    language:     str
    submitted_at: str
    result:       Optional[CodingResultOut] = None

    model_config = {"from_attributes": True}
