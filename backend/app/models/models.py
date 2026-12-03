import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Column, String, Boolean, DateTime, Integer, Numeric, Text, ForeignKey, JSON
)
from sqlalchemy.orm import relationship
from app.core.database import Base

def generate_uuid():
    return str(uuid.uuid4())

def utc_now():
    return datetime.now(timezone.utc)

class UserRole(str):
    PATIENT = "patient"
    DOCTOR = "doctor"
    ADMIN = "admin"

class PrivacyMode(str):
    PRIVATE_HISTORY = "private_history"
    TEMPORARY_SESSION = "temporary_session"

class ReportStatus(str):
    UPLOADED = "uploaded"
    PROCESSING = "processing"
    EXTRACTED = "extracted"
    VERIFIED = "verified"
    ARCHIVED = "archived"

class VerificationStatus(str):
    AUTO_EXTRACTED = "auto_extracted"
    USER_VERIFIED = "user_verified"
    USER_CORRECTED = "user_corrected"
    NEEDS_REVIEW = "needs_review"

class ClassificationStatus(str):
    IN_RANGE = "In Range"
    BELOW_RANGE = "Below Range"
    ABOVE_RANGE = "Above Range"
    NEEDS_VERIFICATION = "Needs Verification"
    UNABLE_TO_CLASSIFY = "Unable to Classify"

class User(Base):
    __tablename__ = "users"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    email = Column(String(255), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    full_name = Column(String(255), nullable=False)
    role = Column(String(32), default=UserRole.PATIENT, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    reports = relationship("Report", back_populates="owner", cascade="all, delete-orphan")
    shares_given = relationship("ReportShare", foreign_keys="ReportShare.shared_by_user_id", back_populates="sharer")
    shares_received = relationship("ReportShare", foreign_keys="ReportShare.doctor_id", back_populates="doctor")
    health_profile = relationship("PatientHealthProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")
    family_members = relationship("FamilyMember", back_populates="owner", cascade="all, delete-orphan")
    reminders = relationship("HealthReminder", back_populates="user", cascade="all, delete-orphan")
    goals = relationship("HealthGoal", back_populates="user", cascade="all, delete-orphan")
    alert_rules = relationship("HealthAlertRule", back_populates="user", cascade="all, delete-orphan")
    webauthn_credentials = relationship("WebAuthnCredential", back_populates="user", cascade="all, delete-orphan")

class PatientHealthProfile(Base):
    __tablename__ = "patient_health_profiles"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    age = Column(Integer, nullable=True, default=34)
    date_of_birth = Column(String(32), nullable=True)
    gender = Column(String(32), nullable=True)
    blood_group = Column(String(16), nullable=True)
    allergies = Column(JSON, default=list, nullable=False)
    chronic_conditions = Column(JSON, default=list, nullable=False)
    current_medications = Column(JSON, default=list, nullable=False)
    medications = Column(JSON, default=list, nullable=False)
    past_surgeries = Column(JSON, default=list, nullable=False)
    previous_doctor_visits = Column(JSON, default=list, nullable=False)
    medical_history_notes = Column(Text, nullable=True)
    lifestyle_notes = Column(Text, nullable=True)
    emergency_contact = Column(String(255), nullable=True)
    consent_analytics = Column(Boolean, default=True, nullable=False)
    consent_doctor_sharing = Column(Boolean, default=True, nullable=False)
    retention_days = Column(Integer, default=365, nullable=False)
    consent_preferences = Column(
        JSON,
        default=lambda: {
            "allow_longitudinal_trending": True,
            "allow_ai_educational_context": True,
            "require_explicit_doctor_share_expiry": True,
            "default_privacy_mode": "private_history"
        },
        nullable=False
    )
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    user = relationship("User", back_populates="health_profile")

class FamilyMember(Base):
    __tablename__ = "family_members"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    owner_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    full_name = Column(String(255), nullable=False)
    relationship_type = Column(String(64), nullable=False) # Spouse, Parent, Child, Sibling
    age = Column(Integer, nullable=True)
    gender = Column(String(32), nullable=True)
    date_of_birth = Column(String(32), nullable=True)
    blood_group = Column(String(16), nullable=True)
    allergies = Column(JSON, default=list, nullable=False)
    chronic_conditions = Column(JSON, default=list, nullable=False)
    medications = Column(JSON, default=list, nullable=False)
    medical_notes = Column(Text, nullable=True)
    permission_level = Column(String(32), default="view_and_manage", nullable=False) # view_and_manage, view_only, private_isolated
    separate_permissions = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    owner = relationship("User", back_populates="family_members")
    reports = relationship("Report", back_populates="family_member")

class HealthReminder(Base):
    __tablename__ = "health_reminders"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    family_member_id = Column(String(36), ForeignKey("family_members.id", ondelete="SET NULL"), nullable=True)
    report_id = Column(String(36), ForeignKey("reports.id", ondelete="SET NULL"), nullable=True)
    title = Column(String(255), nullable=False)
    reminder_type = Column(String(64), default="follow_up_test", nullable=False) # follow_up_test, doctor_appointment, medication_review, routine_screening
    due_date = Column(String(32), nullable=False)
    notes = Column(Text, nullable=True)
    priority = Column(String(32), default="normal", nullable=False) # normal, high
    is_completed = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    user = relationship("User", back_populates="reminders")

class HealthGoal(Base):
    __tablename__ = "health_goals"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    family_member_id = Column(String(36), ForeignKey("family_members.id", ondelete="SET NULL"), nullable=True, index=True)
    canonical_code = Column(String(64), nullable=True, index=True)
    test_name = Column(String(255), nullable=False)
    unit = Column(String(64), nullable=True)
    target_low = Column(Numeric(10, 4), nullable=True)
    target_high = Column(Numeric(10, 4), nullable=True)
    target_date = Column(String(32), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    user = relationship("User", back_populates="goals")

class Report(Base):
    __tablename__ = "reports"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    owner_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    family_member_id = Column(String(36), ForeignKey("family_members.id", ondelete="SET NULL"), nullable=True, index=True)
    file_name = Column(String(255), nullable=False)
    storage_path = Column(String(512), nullable=False)
    file_hash_sha256 = Column(String(64), nullable=False)
    file_size_bytes = Column(Integer, nullable=False)
    mime_type = Column(String(64), nullable=False)
    privacy_mode = Column(String(32), default=PrivacyMode.PRIVATE_HISTORY, nullable=False)
    status = Column(String(32), default=ReportStatus.UPLOADED, nullable=False)
    report_date = Column(String(32), nullable=True)
    lab_name = Column(String(255), nullable=True)
    panel_category = Column(String(128), nullable=True)
    extracted_text_preview = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    owner = relationship("User", back_populates="reports")
    family_member = relationship("FamilyMember", back_populates="reports")
    parameters = relationship("ReportParameter", back_populates="report", cascade="all, delete-orphan")
    shares = relationship("ReportShare", back_populates="report", cascade="all, delete-orphan")
    radar = relationship("QualityRadarEvaluation", back_populates="report", uselist=False, cascade="all, delete-orphan")

class ReportParameter(Base):
    __tablename__ = "report_parameters"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    report_id = Column(String(36), ForeignKey("reports.id", ondelete="CASCADE"), nullable=False, index=True)
    test_name = Column(String(255), nullable=False)
    canonical_code = Column(String(64), nullable=True, index=True)
    section_panel = Column(String(64), nullable=True)
    raw_text = Column(Text, nullable=False)
    raw_value = Column(String(64), nullable=True)
    numeric_value = Column(Numeric(10, 4), nullable=True)
    unit = Column(String(64), nullable=True)
    reference_range_raw = Column(String(128), nullable=True)
    range_low = Column(Numeric(10, 4), nullable=True)
    range_high = Column(Numeric(10, 4), nullable=True)
    ocr_confidence = Column(Numeric(4, 3), default=1.000, nullable=False)
    is_duplicate = Column(Boolean, default=False, nullable=False)
    page_number = Column(Integer, default=1, nullable=False)
    bounding_box = Column(JSON, nullable=True) # { x0, y0, x1, y1 }
    verification_status = Column(String(32), default=VerificationStatus.AUTO_EXTRACTED, nullable=False)
    classification_status = Column(String(32), default=ClassificationStatus.NEEDS_VERIFICATION, nullable=False)
    classification_reason = Column(Text, nullable=True)
    rule_engine_version = Column(String(32), default="1.0.0", nullable=False)

    report = relationship("Report", back_populates="parameters")
    corrections = relationship("ParameterCorrection", back_populates="parameter", cascade="all, delete-orphan")

class ParameterCorrection(Base):
    __tablename__ = "parameter_corrections"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    parameter_id = Column(String(36), ForeignKey("report_parameters.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    field_name = Column(String(64), nullable=False)
    old_value = Column(Text, nullable=True)
    new_value = Column(Text, nullable=True)
    reason = Column(Text, nullable=True)
    corrected_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    parameter = relationship("ReportParameter", back_populates="corrections")

class ReportShare(Base):
    __tablename__ = "report_shares"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    report_id = Column(String(36), ForeignKey("reports.id", ondelete="CASCADE"), nullable=False, index=True)
    doctor_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    shared_by_user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    revoked_at = Column(DateTime(timezone=True), nullable=True)

    report = relationship("Report", back_populates="shares")
    doctor = relationship("User", foreign_keys=[doctor_id], back_populates="shares_received")
    sharer = relationship("User", foreign_keys=[shared_by_user_id], back_populates="shares_given")

class QualityRadarEvaluation(Base):
    __tablename__ = "quality_radar_evaluations"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    report_id = Column(String(36), ForeignKey("reports.id", ondelete="CASCADE"), unique=True, nullable=False)
    status = Column(String(32), nullable=False) # Readable, Needs Review, Incomplete, Unsupported
    readability_score = Column(Numeric(3, 2), nullable=False) # 0.00 to 1.00
    findings = Column(JSON, nullable=False) # List of findings
    evaluated_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    report = relationship("Report", back_populates="radar")

class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    report_id = Column(String(36), ForeignKey("reports.id", ondelete="SET NULL"), nullable=True, index=True)
    action = Column(String(64), nullable=False)
    ip_address_hash = Column(String(64), nullable=True)
    details = Column(JSON, nullable=True)
    timestamp = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class WebAuthnCredential(Base):
    __tablename__ = "webauthn_credentials"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    credential_id = Column(String(512), unique=True, index=True, nullable=False)
    public_key_pem = Column(Text, nullable=False)
    algorithm = Column(Integer, default=-7, nullable=False)  # -7 = ES256, -257 = RS256
    sign_count = Column(Integer, default=0, nullable=False)
    device_name = Column(String(128), default="This Device", nullable=False)
    transports = Column(JSON, default=list)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    last_used_at = Column(DateTime(timezone=True), nullable=True)

    user = relationship("User", back_populates="webauthn_credentials")


class HealthAlertRule(Base):
    __tablename__ = "health_alert_rules"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    family_member_id = Column(String(36), ForeignKey("family_members.id", ondelete="SET NULL"), nullable=True, index=True)
    canonical_code = Column(String(64), nullable=True, index=True)
    test_name = Column(String(255), nullable=False)
    unit = Column(String(64), nullable=True)
    min_threshold = Column(Numeric(10, 4), nullable=True)
    max_threshold = Column(Numeric(10, 4), nullable=True)
    min_consecutive_reports = Column(Integer, default=2, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    user = relationship("User", back_populates="alert_rules")

