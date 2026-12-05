import os
import logging
import time
import threading
from collections import deque
from datetime import datetime, timedelta, timezone
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from app.core.config import settings
from app.core.database import engine, Base, SessionLocal, is_sqlite
from app.core.security import get_password_hash

logger = logging.getLogger("lablens.api")
if not logger.handlers:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s [%(name)s] %(message)s")
from app.models.models import (
    User, UserRole, Report, ReportParameter, QualityRadarEvaluation,
    PatientHealthProfile, FamilyMember, HealthReminder, HealthGoal, PrivacyMode, ReportStatus
)
from app.services.extraction.service import DocumentExtractionService
from app.services.quality_radar.service import ReportQualityRadarService
from app.api import (
    auth, reports, parameters, classification,
    trusttrace, quality_radar, visitready,
    comparison, shares, exports, knowledge, admin, chat,
    patient_profile, nearby
)


def _ensure_sqlite_columns():
    """Safely adds any newly introduced columns on existing SQLite tables."""
    alter_statements = [
        "ALTER TABLE reports ADD COLUMN family_member_id VARCHAR",
        "ALTER TABLE reports ADD COLUMN panel_category VARCHAR DEFAULT 'Comprehensive Clinical Panel'",
        "ALTER TABLE reports ADD COLUMN extracted_text_preview TEXT",
        "ALTER TABLE report_parameters ADD COLUMN section_panel VARCHAR",
        "ALTER TABLE report_parameters ADD COLUMN is_duplicate BOOLEAN DEFAULT 0",
        "ALTER TABLE patient_health_profiles ADD COLUMN age INTEGER DEFAULT 34",
        "ALTER TABLE patient_health_profiles ADD COLUMN medications JSON DEFAULT '[]'",
        "ALTER TABLE patient_health_profiles ADD COLUMN medical_history_notes TEXT",
        "ALTER TABLE patient_health_profiles ADD COLUMN consent_analytics BOOLEAN DEFAULT 1",
        "ALTER TABLE patient_health_profiles ADD COLUMN consent_doctor_sharing BOOLEAN DEFAULT 1",
        "ALTER TABLE patient_health_profiles ADD COLUMN retention_days INTEGER DEFAULT 365",
        "ALTER TABLE family_members ADD COLUMN age INTEGER",
        "ALTER TABLE family_members ADD COLUMN gender VARCHAR",
        "ALTER TABLE family_members ADD COLUMN chronic_conditions JSON DEFAULT '[]'",
        "ALTER TABLE family_members ADD COLUMN separate_permissions BOOLEAN DEFAULT 1",
    ]
    with engine.begin() as conn:
        for stmt in alter_statements:
            try:
                conn.execute(text(stmt))
            except Exception:
                pass


def _seed_sample_report_for_user(db, owner_id: str, variant: str, file_name: str):
    _, pdf_bytes = DocumentExtractionService.generate_sample_clinical_pdf(sample_type=variant)
    file_hash = DocumentExtractionService.compute_sha256(pdf_bytes)
    os.makedirs(settings.STORAGE_DIR, exist_ok=True)
    file_path = os.path.join(settings.STORAGE_DIR, f"seed_{variant}_{file_name}")
    with open(file_path, "wb") as f:
        f.write(pdf_bytes)

    _, _, extracted_items, extracted_meta = DocumentExtractionService.extract_document(
        file_path, file_name
    )

    report = Report(
        owner_id=owner_id,
        file_name=file_name,
        storage_path=file_path,
        file_hash_sha256=file_hash,
        file_size_bytes=len(pdf_bytes),
        mime_type="application/pdf",
        privacy_mode=PrivacyMode.PRIVATE_HISTORY,
        status=ReportStatus.VERIFIED,
        lab_name=extracted_meta.get("lab_name") or ("Metropolis Healthcare Ltd" if variant == "baseline" else "Dr. Lal PathLabs National Reference Lab"),
        report_date=extracted_meta.get("report_date") or ("2025-11-14" if variant == "baseline" else "2026-02-18"),
        panel_category=extracted_meta.get("panel_category") or "Comprehensive Clinical Panel",
        extracted_text_preview=extracted_meta.get("extracted_text_preview")
    )
    db.add(report)
    db.flush()

    db_parameters = []
    for item in extracted_items:
        param = ReportParameter(
            report_id=report.id,
            test_name=item["test_name"],
            canonical_code=item.get("canonical_code"),
            section_panel=item.get("section_panel") or "General Panel",
            raw_text=item["raw_text"],
            raw_value=item.get("raw_value"),
            numeric_value=item.get("numeric_value"),
            unit=item.get("unit"),
            reference_range_raw=item.get("reference_range_raw"),
            range_low=item.get("range_low"),
            range_high=item.get("range_high"),
            ocr_confidence=item.get("ocr_confidence", 0.99),
            is_duplicate=bool(item.get("is_duplicate", False)),
            page_number=item.get("page_number", 1),
            bounding_box=item.get("bounding_box"),
            verification_status="user_verified",
            classification_status=item.get("classification_status", "In Range"),
            classification_reason=item.get("classification_reason"),
            rule_engine_version=item.get("rule_engine_version", "1.0.0")
        )
        db.add(param)
        db_parameters.append(param)

    db.flush()
    radar_data = ReportQualityRadarService.evaluate(report, db_parameters)
    db.add(QualityRadarEvaluation(
        report_id=report.id,
        status=radar_data["status"],
        readability_score=radar_data["readability_score"],
        findings=radar_data["findings"]
    ))


def _seed_demo_workspace():
    """Seeds demo accounts and synthetic sample clinical reports for local development."""
    db = SessionLocal()
    try:
        # Patient demo account
        demo_patient = db.query(User).filter(User.email == "patient@lablens.com").first()
        if not demo_patient:
            demo_patient = User(
                email="patient@lablens.com",
                hashed_password=get_password_hash("patient123"),
                full_name="Aarav Sharma",
                role=UserRole.PATIENT
            )
            db.add(demo_patient)
            db.flush()

        # Doctor demo account
        demo_doctor = db.query(User).filter(User.email == "doctor@lablens.com").first()
        if not demo_doctor:
            demo_doctor = User(
                email="doctor@lablens.com",
                hashed_password=get_password_hash("doctor123"),
                full_name="Dr. Priya Sen, MD",
                role=UserRole.DOCTOR
            )
            db.add(demo_doctor)

        # Admin demo account
        demo_admin = db.query(User).filter(User.email == "admin@lablens.com").first()
        if not demo_admin:
            demo_admin = User(
                email="admin@lablens.com",
                hashed_password=get_password_hash("admin123"),
                full_name="System Administrator",
                role=UserRole.ADMIN
            )
            db.add(demo_admin)

        db.commit()
        db.refresh(demo_patient)

        # Seed demo patient health profile if missing
        existing_profile = db.query(PatientHealthProfile).filter(PatientHealthProfile.user_id == demo_patient.id).first()
        if not existing_profile:
            prof = PatientHealthProfile(
                user_id=demo_patient.id,
                age=34,
                gender="Male",
                blood_group="O+",
                allergies=["Penicillin (mild rash)", "Dust mites"],
                chronic_conditions=["Borderline Dyslipidemia (monitored)", "Vitamin D insufficiency"],
                medications=[
                    {"name": "Cholecalciferol (Vitamin D3)", "dosage": "60,000 IU", "frequency": "Once weekly"},
                    {"name": "Omega-3 Fatty Acids", "dosage": "1000 mg", "frequency": "Once daily with meal"}
                ],
                previous_doctor_visits=[
                    {
                        "doctor_name": "Dr. Priya Sen, MD (Internal Medicine)",
                        "specialty": "General Physician",
                        "facility": "Max Super Speciality Hospital, Saket",
                        "visit_date": "2025-11-14",
                        "notes": "Reviewed baseline metabolic and lipid panel; advised dietary fiber increase, hydration, and 12-week follow-up lab test."
                    }
                ],
                emergency_contact="Meera Sharma (+91-98100-45210)",
                consent_analytics=True,
                consent_doctor_sharing=True,
                retention_days=365
            )
            db.add(prof)

        # Seed family member if missing
        existing_family = db.query(FamilyMember).filter(FamilyMember.owner_id == demo_patient.id).count()
        if existing_family == 0:
            db.add(FamilyMember(
                owner_id=demo_patient.id,
                full_name="Meera Sharma",
                relationship_type="Spouse",
                age=32,
                gender="Female",
                blood_group="B+",
                allergies=["None reported"],
                chronic_conditions=["Annual Preventive Checkup"],
                separate_permissions=True
            ))
            db.add(FamilyMember(
                owner_id=demo_patient.id,
                full_name="Rajesh Sharma",
                relationship_type="Father",
                age=64,
                gender="Male",
                blood_group="O+",
                allergies=["Sulfa drugs"],
                chronic_conditions=["Routine Cardiac & HbA1c Monitoring"],
                separate_permissions=True
            ))

        # Seed smart reminders if missing (using dynamic future dates)
        today_utc = datetime.now(timezone.utc).date()
        existing_rem = db.query(HealthReminder).filter(HealthReminder.user_id == demo_patient.id).count()
        if existing_rem == 0:
            db.add(HealthReminder(
                user_id=demo_patient.id,
                title="Follow-up Lipid & HbA1c Panel (12-Week Check)",
                reminder_type="follow_up_test",
                due_date=(today_utc + timedelta(days=14)).isoformat(),
                notes="Fasting 10-12 hours required prior to blood draw.",
                is_completed=False
            ))
            db.add(HealthReminder(
                user_id=demo_patient.id,
                title="Vitamin D3 Weekly Supplement Refill",
                reminder_type="medication_review",
                due_date=(today_utc + timedelta(days=4)).isoformat(),
                notes="Check remaining capsules and review 25-OH Vitamin D trend.",
                is_completed=False
            ))

        # Seed starter Health Goals linked to the demo patient's real seeded reports if missing
        existing_goals = db.query(HealthGoal).filter(HealthGoal.user_id == demo_patient.id).count()
        if existing_goals == 0:
            db.add(HealthGoal(
                user_id=demo_patient.id,
                canonical_code="DIABETES_HBA1C",
                test_name="HbA1c",
                unit="%",
                target_low=4.0,
                target_high=5.6,
                target_date=(today_utc + timedelta(days=90)).isoformat(),
                notes="Bring glycated hemoglobin back within standard non-diabetic target range."
            ))
            db.add(HealthGoal(
                user_id=demo_patient.id,
                canonical_code="LIPID_LDL",
                test_name="LDL Cholesterol",
                unit="mg/dL",
                target_low=None,
                target_high=100.0,
                target_date=(today_utc + timedelta(days=60)).isoformat(),
                notes="Keep LDL cholesterol at or below 100 mg/dL via fiber & cardio routine."
            ))
            db.add(HealthGoal(
                user_id=demo_patient.id,
                canonical_code="VITAMIN_D",
                test_name="Vitamin D",
                unit="ng/mL",
                target_low=30.0,
                target_high=60.0,
                target_date=(today_utc + timedelta(days=90)).isoformat(),
                notes="Maintain sufficient Vitamin D levels."
            ))

        # Seed 2 historical reports (Baseline Nov 2025 + Follow-Up Feb 2026) if patient has 0 reports
        existing_reports = db.query(Report).filter(Report.owner_id == demo_patient.id).count()
        if existing_reports == 0:
            _seed_sample_report_for_user(
                db,
                owner_id=demo_patient.id,
                variant="baseline",
                file_name="Baseline_Health_Panel_Nov2025.pdf"
            )
            _seed_sample_report_for_user(
                db,
                owner_id=demo_patient.id,
                variant="comprehensive",
                file_name="Comprehensive_FollowUp_Panel_Feb2026.pdf"
            )

        db.commit()
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Create DB tables and ensure SQLite legacy columns exist
    Base.metadata.create_all(bind=engine)
    if is_sqlite:
        _ensure_sqlite_columns()

    if settings.is_production:
        if settings.has_insecure_default_secret:
            logger.critical(
                "SECRET_KEY env var was unset or insecure in production; an ephemeral random signing key was generated for this process."
            )
        if is_sqlite:
            logger.warning(
                "Running SQLite + local disk storage in production; configure PostgreSQL DATABASE_URL and persistent storage for durability across container restarts."
            )

    # Seed default accounts and rich demo history only in dev/demo mode (never auto-seed default credentials in production)
    if settings.should_seed_demo_data:
        _seed_demo_workspace()

    yield

from fastapi import Request, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

docs_enabled = settings.DEBUG or not settings.is_production
app = FastAPI(
    title="LabLens API",
    description="Evidence-Based Laboratory Report Understanding Platform | Hackathon: AAYU 2026",
    version=settings.VERSION,
    docs_url="/docs" if docs_enabled else None,
    redoc_url="/redoc" if docs_enabled else None,
    openapi_url="/openapi.json" if docs_enabled else None,
    lifespan=lifespan
)

_rate_lock = threading.Lock()
_rate_buckets: dict[str, deque[float]] = {}
_MAX_RATE_BUCKETS = 10000

def _resolve_client_ip(request: Request) -> str:
    # Prefer Render/Cloudflare edge headers over spoofable left-most XFF entries
    cf_ip = (request.headers.get("cf-connecting-ip") or "").strip()
    if cf_ip:
        return cf_ip
    xff = request.headers.get("x-forwarded-for")
    if xff:
        parts = [p.strip() for p in xff.split(",") if p.strip()]
        if parts:
            return parts[-1]
    return request.client.host if request.client else "unknown"

def _rate_limit_rule(path: str, method: str) -> tuple[str, int, int] | None:
    if method != "POST":
        return None
    if path.startswith("/api/v1/auth/") and any(
        tag in path for tag in ("/login", "/register", "/forgot-password", "/reset-password", "/firebase", "/webauthn/login")
    ):
        return ("auth", 25, 60)
    if path in ("/api/upload", "/api/v1/upload", "/api/v1/reports/upload"):
        return ("upload", 20, 60)
    if path == "/api/v1/chat":
        return ("chat", 30, 60)
    return None

def _is_rate_limited(bucket_key: str, limit: int, window_seconds: int) -> bool:
    now = time.monotonic()
    with _rate_lock:
        if len(_rate_buckets) >= _MAX_RATE_BUCKETS and bucket_key not in _rate_buckets:
            _rate_buckets.clear()
        dq = _rate_buckets.get(bucket_key)
        if dq is None:
            dq = deque()
            _rate_buckets[bucket_key] = dq
        cutoff = now - window_seconds
        while dq and dq[0] <= cutoff:
            dq.popleft()
        if len(dq) >= limit:
            return True
        dq.append(now)
        return False


@app.exception_handler(StarletteHTTPException)
@app.exception_handler(HTTPException)
async def custom_http_exception_handler(request: Request, exc: StarletteHTTPException):
    detail_str = exc.detail if isinstance(exc.detail, str) else str(exc.detail)
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "status": "error",
            "message": detail_str,
            "success": False,
            "error": detail_str,
            "detail": detail_str,
            "status_code": exc.status_code,
            "path": request.url.path,
        },
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    messages = []
    for err in exc.errors():
        loc = " -> ".join(str(part) for part in err.get("loc", []) if part != "body")
        msg = err.get("msg", "Invalid value")
        messages.append(f"{loc}: {msg}" if loc else msg)
    summary = "; ".join(messages) if messages else "Request validation failed."
    return JSONResponse(
        status_code=400,
        content={
            "status": "error",
            "message": summary,
            "success": False,
            "error": summary,
            "detail": summary,
            "validation_errors": [
                {
                    "loc": list(e.get("loc", [])),
                    "msg": str(e.get("msg", "")),
                    "type": str(e.get("type", "")),
                }
                for e in exc.errors()
            ],
            "status_code": 400,
            "path": request.url.path,
        },
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled exception on %s %s", request.method, request.url.path)
    err_msg = (
        f"Internal server error: {str(exc)}"
        if settings.DEBUG
        else "Internal server error. Please try again later."
    )
    return JSONResponse(
        status_code=500,
        content={
            "status": "error",
            "message": err_msg,
            "success": False,
            "error": err_msg,
            "detail": err_msg,
            "status_code": 500,
            "path": request.url.path,
        },
    )


@app.middleware("http")
async def ensure_api_json_middleware(request: Request, call_next):
    """Applies security headers, route rate limits, and clean JSON error responses on /api routes."""
    try:
        if not os.environ.get("PYTEST_CURRENT_TEST") and settings.ENVIRONMENT.strip().lower() != "test":
            rule = _rate_limit_rule(request.url.path, request.method.upper())
            if rule:
                scope, limit, window = rule
                ip = _resolve_client_ip(request)
                if _is_rate_limited(f"{scope}:{ip}", limit, window):
                    return JSONResponse(
                        status_code=429,
                        headers={"Retry-After": str(window)},
                        content={
                            "status": "error",
                            "message": "Too many requests. Please wait a minute and retry.",
                            "success": False,
                            "error": "Too many requests. Please wait a minute and retry.",
                            "detail": "Too many requests. Please wait a minute and retry.",
                            "status_code": 429,
                            "path": request.url.path,
                        },
                    )
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        if request.url.path.startswith("/api"):
            content_type = response.headers.get("content-type", "").lower()
            if "text/html" in content_type:
                msg = f"API request returned status {response.status_code}"
                return JSONResponse(
                    status_code=response.status_code if response.status_code >= 400 else 500,
                    content={
                        "status": "error",
                        "message": msg,
                        "success": False,
                        "error": msg,
                        "detail": msg,
                        "status_code": response.status_code,
                        "path": request.url.path,
                    },
                )
        return response
    except Exception as exc:
        logger.exception("Middleware error on %s %s", request.method, request.url.path)
        err_msg = (str(exc) or "Internal server error") if settings.DEBUG else "Internal server error"
        return JSONResponse(
            status_code=500,
            content={
                "status": "error",
                "message": err_msg,
                "success": False,
                "error": err_msg,
                "detail": err_msg,
                "status_code": 500,
                "path": request.url.path,
            },
        )


# CORS strictly restricted to configured origins and LabLens Vercel frontend deployments
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_origin_regex=r"^https://lablens-ai-frontend(?:-[a-zA-Z0-9-]+)?\.vercel\.app$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# API Routers
api_v1 = settings.API_V1_STR
app.include_router(auth.router, prefix=api_v1)
app.include_router(reports.router, prefix=api_v1)
app.include_router(parameters.router, prefix=api_v1)
app.include_router(classification.router, prefix=api_v1)
app.include_router(trusttrace.router, prefix=api_v1)
app.include_router(quality_radar.router, prefix=api_v1)
app.include_router(visitready.router, prefix=api_v1)
app.include_router(comparison.router, prefix=api_v1)
app.include_router(shares.router, prefix=api_v1)
app.include_router(exports.router, prefix=api_v1)
app.include_router(knowledge.router, prefix=api_v1)
app.include_router(admin.router, prefix=api_v1)
app.include_router(chat.router, prefix=api_v1)
app.include_router(patient_profile.router, prefix=api_v1)
app.include_router(nearby.router, prefix=api_v1)

# Direct upload aliases so /api/upload and /api/v1/upload route to the same JSON-validated handler
app.add_api_route("/api/upload", reports.upload_report, methods=["POST"], tags=["Reports"])
app.add_api_route(f"{api_v1}/upload", reports.upload_report, methods=["POST"], tags=["Reports"])

@app.get("/health", tags=["Health"])
@app.get(f"{api_v1}/health", tags=["Health"])
def health_check():
    return {
        "status": "healthy",
        "service": "LabLens Backend",
        "version": settings.VERSION,
        "environment": settings.ENVIRONMENT,
        "database_backend": "sqlite" if is_sqlite else "postgresql",
        "storage_persistent": not is_sqlite,
        "firebase_auth_configured": bool(settings.firebase_project_ids),
        "principles": "AI explains. Deterministic rules classify. Doctors diagnose."
    }

