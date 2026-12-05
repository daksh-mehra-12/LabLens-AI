from datetime import datetime
from typing import Optional, List, Dict, Any
from pydantic import BaseModel, EmailStr, Field, ConfigDict, model_validator

# ----------------- User & Auth -----------------
class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6)
    full_name: str
    role: str = "patient" # 'patient', 'doctor', 'admin'

class UserLogin(BaseModel):
    email: EmailStr
    password: str

class UserOut(BaseModel):
    id: str
    email: EmailStr
    full_name: str
    role: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)

class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut

class ForgotPasswordRequest(BaseModel):
    email: EmailStr

class ResetPasswordRequest(BaseModel):
    email: EmailStr
    token: Optional[str] = None
    new_password: str = Field(min_length=6)

class FirebaseAuthRequest(BaseModel):
    id_token: str = Field(min_length=20, max_length=16384)

class WebAuthnRegisterVerifyRequest(BaseModel):
    credential_id: str = Field(min_length=4, max_length=512)
    client_data_json: str = Field(min_length=8)
    attestation_object: Optional[str] = None
    public_key_spki: Optional[str] = None
    public_key_alg: Optional[int] = None
    device_name: Optional[str] = Field(default="Biometric Passkey", max_length=120)
    transports: List[str] = Field(default_factory=list)

class WebAuthnLoginOptionsRequest(BaseModel):
    email: EmailStr

class WebAuthnLoginVerifyRequest(BaseModel):
    email: EmailStr
    credential_id: str = Field(min_length=4, max_length=512)
    client_data_json: str = Field(min_length=8)
    authenticator_data: str = Field(min_length=8)
    signature: str = Field(min_length=8)

class WebAuthnCredentialOut(BaseModel):
    id: str
    credential_id: str
    device_name: str
    algorithm: int
    transports: List[str] = []
    created_at: datetime
    last_used_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


# ----------------- Patient Health History, Family & Reminders -----------------
class PatientHealthProfileUpdate(BaseModel):
    age: Optional[int] = None
    date_of_birth: Optional[str] = None
    gender: Optional[str] = None
    blood_group: Optional[str] = None
    allergies: Optional[List[str]] = None
    chronic_conditions: Optional[List[str]] = None
    current_medications: Optional[List[str]] = None
    medications: Optional[List[Dict[str, Any]]] = None
    past_surgeries: Optional[List[str]] = None
    previous_doctor_visits: Optional[List[Dict[str, Any]]] = None
    medical_history_notes: Optional[str] = None
    lifestyle_notes: Optional[str] = None
    emergency_contact: Optional[str] = None
    consent_analytics: Optional[bool] = None
    consent_doctor_sharing: Optional[bool] = None
    retention_days: Optional[int] = None
    consent_preferences: Optional[Dict[str, Any]] = None

class PatientHealthProfileOut(BaseModel):
    id: str
    user_id: str
    age: Optional[int] = 34
    date_of_birth: Optional[str] = None
    gender: Optional[str] = None
    blood_group: Optional[str] = None
    allergies: List[str] = []
    chronic_conditions: List[str] = []
    current_medications: List[str] = []
    medications: List[Dict[str, Any]] = []
    past_surgeries: List[str] = []
    previous_doctor_visits: List[Dict[str, Any]] = []
    medical_history_notes: Optional[str] = None
    lifestyle_notes: Optional[str] = None
    emergency_contact: Optional[str] = None
    consent_analytics: bool = True
    consent_doctor_sharing: bool = True
    retention_days: int = 365
    consent_preferences: Dict[str, Any] = {}
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

class FamilyMemberCreate(BaseModel):
    full_name: str
    relationship_type: str
    age: Optional[int] = None
    gender: Optional[str] = None
    date_of_birth: Optional[str] = None
    blood_group: Optional[str] = None
    allergies: List[str] = []
    chronic_conditions: List[str] = []
    medications: List[str] = []
    medical_notes: Optional[str] = None
    permission_level: str = "view_and_manage"
    separate_permissions: bool = True

class FamilyMemberOut(BaseModel):
    id: str
    owner_id: str
    full_name: str
    relationship_type: str
    age: Optional[int] = None
    gender: Optional[str] = None
    date_of_birth: Optional[str] = None
    blood_group: Optional[str] = None
    allergies: List[str] = []
    chronic_conditions: List[str] = []
    medications: List[str] = []
    medical_notes: Optional[str] = None
    permission_level: str = "view_and_manage"
    separate_permissions: bool = True
    created_at: datetime
    report_count: int = 0

    model_config = ConfigDict(from_attributes=True)

class HealthReminderCreate(BaseModel):
    title: str
    reminder_type: str = "follow_up_test"
    due_date: str
    notes: Optional[str] = None
    priority: str = "normal"
    family_member_id: Optional[str] = None
    report_id: Optional[str] = None

class HealthReminderUpdate(BaseModel):
    title: Optional[str] = None
    due_date: Optional[str] = None
    notes: Optional[str] = None
    priority: Optional[str] = None
    is_completed: Optional[bool] = None

class HealthReminderOut(BaseModel):
    id: str
    user_id: str
    family_member_id: Optional[str] = None
    report_id: Optional[str] = None
    title: str
    reminder_type: str
    due_date: str
    notes: Optional[str] = None
    priority: str
    is_completed: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)

class HealthAlertRuleCreate(BaseModel):
    test_name: str = Field(min_length=1, max_length=255)
    canonical_code: Optional[str] = Field(default=None, max_length=64)
    unit: Optional[str] = Field(default=None, max_length=64)
    min_threshold: Optional[float] = None
    max_threshold: Optional[float] = None
    min_consecutive_reports: int = Field(default=2, ge=1, le=10)
    is_active: bool = True
    notes: Optional[str] = Field(default=None, max_length=1000)
    family_member_id: Optional[str] = None

    @model_validator(mode="after")
    def validate_thresholds(self):
        if self.min_threshold is None and self.max_threshold is None:
            raise ValueError("Provide at least a minimum or maximum alert threshold.")
        if self.min_threshold is not None and self.max_threshold is not None and self.min_threshold > self.max_threshold:
            raise ValueError("Minimum threshold cannot be greater than maximum threshold.")
        return self

class HealthAlertRuleUpdate(BaseModel):
    test_name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    canonical_code: Optional[str] = Field(default=None, max_length=64)
    unit: Optional[str] = Field(default=None, max_length=64)
    min_threshold: Optional[float] = None
    max_threshold: Optional[float] = None
    min_consecutive_reports: Optional[int] = Field(default=None, ge=1, le=10)
    is_active: Optional[bool] = None
    notes: Optional[str] = Field(default=None, max_length=1000)
    family_member_id: Optional[str] = None

    @model_validator(mode="after")
    def validate_thresholds(self):
        if self.min_threshold is not None and self.max_threshold is not None and self.min_threshold > self.max_threshold:
            raise ValueError("Minimum threshold cannot be greater than maximum threshold.")
        return self

class HealthAlertRuleOut(BaseModel):
    id: str
    user_id: str
    family_member_id: Optional[str] = None
    canonical_code: Optional[str] = None
    test_name: str
    unit: Optional[str] = None
    min_threshold: Optional[float] = None
    max_threshold: Optional[float] = None
    min_consecutive_reports: int = 2
    is_active: bool = True
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

class HealthGoalCreate(BaseModel):
    test_name: str = Field(min_length=1, max_length=255)
    canonical_code: Optional[str] = Field(default=None, max_length=64)
    unit: Optional[str] = Field(default=None, max_length=64)
    target_low: Optional[float] = None
    target_high: Optional[float] = None
    target_date: Optional[str] = Field(default=None, max_length=32)
    notes: Optional[str] = Field(default=None, max_length=1000)
    family_member_id: Optional[str] = None

    @model_validator(mode="after")
    def validate_bounds(self):
        if self.target_low is None and self.target_high is None:
            raise ValueError("Provide at least a target minimum or target maximum value.")
        if self.target_low is not None and self.target_high is not None and self.target_low > self.target_high:
            raise ValueError("Target minimum cannot be greater than target maximum.")
        return self

class HealthGoalUpdate(BaseModel):
    test_name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    canonical_code: Optional[str] = Field(default=None, max_length=64)
    unit: Optional[str] = Field(default=None, max_length=64)
    target_low: Optional[float] = None
    target_high: Optional[float] = None
    target_date: Optional[str] = Field(default=None, max_length=32)
    notes: Optional[str] = Field(default=None, max_length=1000)
    family_member_id: Optional[str] = None

    @model_validator(mode="after")
    def validate_bounds(self):
        if self.target_low is not None and self.target_high is not None and self.target_low > self.target_high:
            raise ValueError("Target minimum cannot be greater than target maximum.")
        return self

class HealthGoalOut(BaseModel):
    id: str
    user_id: str
    family_member_id: Optional[str] = None
    canonical_code: Optional[str] = None
    test_name: str
    unit: Optional[str] = None
    target_low: Optional[float] = None
    target_high: Optional[float] = None
    target_date: Optional[str] = None
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

# ----------------- Parameter Corrections & Verification -----------------
class ParameterCorrectionOut(BaseModel):
    id: str
    field_name: str
    old_value: Optional[str]
    new_value: Optional[str]
    reason: Optional[str]
    corrected_at: datetime

    model_config = ConfigDict(from_attributes=True)

class ParameterUpdate(BaseModel):
    test_name: Optional[str] = None
    numeric_value: Optional[float] = None
    unit: Optional[str] = None
    range_low: Optional[float] = None
    range_high: Optional[float] = None
    reference_range_raw: Optional[str] = None
    reason: Optional[str] = "User manual edit"

class ParameterVerifyRequest(BaseModel):
    verified: bool = True

class ParameterOut(BaseModel):
    id: str
    report_id: str
    test_name: str
    canonical_code: Optional[str]
    section_panel: Optional[str] = None
    raw_text: str
    raw_value: Optional[str]
    numeric_value: Optional[float]
    unit: Optional[str]
    reference_range_raw: Optional[str]
    range_low: Optional[float]
    range_high: Optional[float]
    ocr_confidence: float
    is_duplicate: bool = False
    page_number: int
    bounding_box: Optional[Dict[str, Any]]
    verification_status: str
    classification_status: str
    classification_reason: Optional[str]
    rule_engine_version: str
    corrections: List[ParameterCorrectionOut] = []

    model_config = ConfigDict(from_attributes=True)

# ----------------- Classification Engine -----------------
class ClassificationRequest(BaseModel):
    test_name: str
    numeric_value: Optional[float] = None
    raw_value: Optional[str] = None
    unit: Optional[str] = None
    range_low: Optional[float] = None
    range_high: Optional[float] = None
    reference_range_raw: Optional[str] = None

class ClassificationResult(BaseModel):
    status: str
    reason: str
    rule_version: str = "1.0.0"
    is_boundary_exact: bool = False
    details: Dict[str, Any] = {}

# ----------------- Report Quality Radar -----------------
class RadarCheckFinding(BaseModel):
    check: str
    severity: str
    message: str
    remediation: str

class QualityRadarResponse(BaseModel):
    report_id: str
    status: str
    readability_score: float
    findings: List[RadarCheckFinding]
    summary_message: Optional[str] = "Readability evaluation completed."

    model_config = ConfigDict(from_attributes=True)

# ----------------- TrustTrace -----------------
class TrustTraceNode(BaseModel):
    step: str
    title: str
    description: str
    data: Dict[str, Any]
    verified: bool

class TrustTraceResponse(BaseModel):
    parameter_id: str
    test_name: str
    provenance_chain: List[TrustTraceNode]
    official_sources: List[Dict[str, Any]]
    remaining_uncertainty: Optional[str] = None

# ----------------- VisitReady -----------------
class VisitReadyQuestion(BaseModel):
    category: str
    question_text: str
    rationale: str
    context_trigger: str

class VisitReadyResponse(BaseModel):
    report_id: str
    language: str
    patient_context_summary: Optional[str]
    report_summary: Optional[str] = None
    previous_report_comparison: List[Dict[str, Any]] = []
    verified_abnormal_parameters: List[Dict[str, Any]] = []
    unverified_values: List[Dict[str, Any]] = []
    patient_symptoms: List[str] = []
    key_discussion_points: List[str]
    suggested_questions: List[VisitReadyQuestion]
    clinical_disclaimer: str

# ----------------- Reports -----------------
class ReportOut(BaseModel):
    id: str
    owner_id: str
    family_member_id: Optional[str] = None
    file_name: str
    file_hash_sha256: Optional[str] = None
    file_size_bytes: int
    mime_type: str
    privacy_mode: str
    status: str
    report_date: Optional[str]
    lab_name: Optional[str]
    panel_category: Optional[str] = None
    extracted_text_preview: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

class ReportDetailOut(ReportOut):
    parameters: List[ParameterOut] = []
    radar: Optional[QualityRadarResponse] = None

# ----------------- Cross-Lab Comparability Gate -----------------
class ComparabilityCheckRequest(BaseModel):
    test_code_a: str
    unit_a: str
    range_low_a: Optional[float] = None
    range_high_a: Optional[float] = None
    lab_name_a: Optional[str] = None
    
    test_code_b: str
    unit_b: str
    range_low_b: Optional[float] = None
    range_high_b: Optional[float] = None
    lab_name_b: Optional[str] = None

class ComparabilityResult(BaseModel):
    is_comparable: bool
    status: str
    reasons: List[str]
    allow_trend_chart: bool

# ----------------- Report Sharing -----------------
class ShareRequest(BaseModel):
    doctor_email: EmailStr

class ShareOut(BaseModel):
    id: str
    report_id: str
    doctor_id: str
    doctor_email: str
    doctor_name: str
    shared_by_user_id: str
    is_active: bool
    created_at: datetime
    revoked_at: Optional[datetime]

# ----------------- Knowledge Base -----------------
class MedicalSourceOut(BaseModel):
    source_id: str
    name: str
    organization: str
    url: str
    trust_tier: str
    description: str

# ----------------- Gemini-Powered Chatbot -----------------
class ChatMessage(BaseModel):
    role: str
    content: str

class ChatContext(BaseModel):
    report_id: Optional[str] = None
    parameter_id: Optional[str] = None
    test_name: Optional[str] = None

class ChatRequest(BaseModel):
    message: str
    conversation_history: List[ChatMessage] = []
    context: Optional[ChatContext] = None
    language: str = "en"

class ChatResponse(BaseModel):
    reply: str
    suggested_followups: List[str] = []
    sources: List[MedicalSourceOut] = []
    disclaimer: str = "LabLens Assistant provides educational report understanding. AI explains, deterministic rules classify, doctors diagnose. It does not provide medical diagnoses or treatment plans."
