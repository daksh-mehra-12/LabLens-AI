import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.core.database import SessionLocal, Base, engine
from app.models.models import User, Report, ReportParameter, ReportShare, UserRole
from app.core.security import get_password_hash, create_access_token

client = TestClient(app)

@pytest.fixture(autouse=True)
def setup_db():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    # Clean up test users and reports
    db.query(ReportShare).delete()
    db.query(ReportParameter).delete()
    db.query(Report).delete()
    db.query(User).filter(User.email.like("test_%@example.com")).delete()
    db.commit()
    db.close()

def test_rbac_patient_isolation():
    db = SessionLocal()
    # Create Patient A and Patient B
    p_a = User(id="user-a", email="test_pa@example.com", hashed_password=get_password_hash("pass"), full_name="Patient A", role=UserRole.PATIENT)
    p_b = User(id="user-b", email="test_pb@example.com", hashed_password=get_password_hash("pass"), full_name="Patient B", role=UserRole.PATIENT)
    db.add_all([p_a, p_b])

    # Report owned by Patient A
    rep_a = Report(
        id="rep-a",
        owner_id=p_a.id,
        file_name="report_a.pdf",
        storage_path="/tmp/fake",
        file_hash_sha256="hash1",
        file_size_bytes=100,
        mime_type="application/pdf"
    )
    db.add(rep_a)
    db.commit()
    
    user_b_id = p_b.id
    rep_a_id = rep_a.id
    db.close()

    # Patient B tries to access Patient A's report
    token_b = create_access_token(subject=user_b_id)
    headers_b = {"Authorization": f"Bearer {token_b}"}

    res = client.get(f"/api/v1/reports/{rep_a_id}", headers=headers_b)
    # Must be 403 Forbidden!
    assert res.status_code == 403
    assert "Access denied" in res.json()["detail"]

def test_rbac_doctor_sharing_and_revocation():
    db = SessionLocal()
    patient = User(id="user-p", email="test_patient@example.com", hashed_password=get_password_hash("pass"), full_name="Patient", role=UserRole.PATIENT)
    doctor = User(id="user-d", email="test_doctor@example.com", hashed_password=get_password_hash("pass"), full_name="Doctor", role=UserRole.DOCTOR)
    db.add_all([patient, doctor])

    report = Report(
        id="rep-shared",
        owner_id=patient.id,
        file_name="report_shared.pdf",
        storage_path="/tmp/fake",
        file_hash_sha256="hash2",
        file_size_bytes=200,
        mime_type="application/pdf"
    )
    db.add(report)

    # Share report with doctor
    share = ReportShare(
        id="share-1",
        report_id=report.id,
        doctor_id=doctor.id,
        shared_by_user_id=patient.id,
        is_active=True
    )
    db.add(share)
    db.commit()

    doc_id = doctor.id
    pat_id = patient.id
    rep_id = report.id
    sh_id = share.id
    db.close()

    token_doc = create_access_token(subject=doc_id)
    headers_doc = {"Authorization": f"Bearer {token_doc}"}

    # Doctor reads report -> Allowed
    res = client.get(f"/api/v1/reports/{rep_id}", headers=headers_doc)
    assert res.status_code == 200

    # Patient revokes sharing
    token_patient = create_access_token(subject=pat_id)
    headers_patient = {"Authorization": f"Bearer {token_patient}"}
    res_revoke = client.post(f"/api/v1/reports/{rep_id}/shares/revoke/{sh_id}", headers=headers_patient)
    assert res_revoke.status_code == 200

    # Doctor attempts to read report AFTER revocation -> Immediately Denied 403 Forbidden!
    res_after = client.get(f"/api/v1/reports/{rep_id}", headers=headers_doc)
    assert res_after.status_code == 403
    assert "Access denied" in res_after.json()["detail"]

def test_rbac_admin_restricted_from_patient_reports():
    db = SessionLocal()
    patient = User(id="user-pt", email="test_patient_admin@example.com", hashed_password=get_password_hash("pass"), full_name="Patient", role=UserRole.PATIENT)
    admin = User(id="user-adm", email="test_admin_user@example.com", hashed_password=get_password_hash("pass"), full_name="Admin", role=UserRole.ADMIN)
    db.add_all([patient, admin])

    report = Report(
        id="rep-secret",
        owner_id=patient.id,
        file_name="confidential.pdf",
        storage_path="/tmp/fake",
        file_hash_sha256="hash3",
        file_size_bytes=300,
        mime_type="application/pdf"
    )
    db.add(report)
    db.commit()

    adm_id = admin.id
    rep_id = report.id
    db.close()

    token_admin = create_access_token(subject=adm_id)
    headers_admin = {"Authorization": f"Bearer {token_admin}"}

    # Admin attempts to read patient report -> Denied!
    res = client.get(f"/api/v1/reports/{rep_id}", headers=headers_admin)
    assert res.status_code == 403
    assert "Access denied" in res.json()["detail"]

def test_auth_password_recovery_flow():
    from app.core.security import create_password_reset_token

    db = SessionLocal()
    user = User(
        id="user-recov",
        email="test_recovery@example.com",
        hashed_password=get_password_hash("original_pass"),
        full_name="Recovery User",
        role=UserRole.PATIENT
    )
    db.add(user)
    db.commit()
    db.close()

    # Step 1: Request forgot-password -> never leaks tokens or confirms account existence
    res = client.post("/api/v1/auth/forgot-password", json={"email": "test_recovery@example.com"})
    res_missing = client.post("/api/v1/auth/forgot-password", json={"email": "does_not_exist@example.com"})
    assert res.status_code == 200
    assert res_missing.status_code == 200
    data = res.json()
    assert data["success"] is True
    assert "recovery_token" not in data
    assert data == res_missing.json()

    # Step 2: A password reset token cannot access API endpoints, and an access token cannot reset passwords
    reset_token = create_password_reset_token(subject="user-recov")
    res_me_with_reset = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {reset_token}"})
    assert res_me_with_reset.status_code == 401

    access_token = create_access_token(subject="user-recov")
    res_reset_with_access = client.post("/api/v1/auth/reset-password", json={
        "email": "test_recovery@example.com",
        "token": access_token,
        "new_password": "attacker_password"
    })
    assert res_reset_with_access.status_code == 401

    # Step 3: Reset password with scoped password_reset token
    res_reset = client.post("/api/v1/auth/reset-password", json={
        "email": "test_recovery@example.com",
        "token": reset_token,
        "new_password": "new_secure_password"
    })
    assert res_reset.status_code == 200
    assert res_reset.json()["success"] is True

    # Step 4: Login with new password
    res_login = client.post("/api/v1/auth/login-json", json={
        "email": "test_recovery@example.com",
        "password": "new_secure_password"
    })
    assert res_login.status_code == 200
    assert "access_token" in res_login.json()


def test_cors_blocks_arbitrary_vercel_and_allows_project_origins():
    ok_prod = client.get("/health", headers={"Origin": "https://lablens-ai-frontend-three.vercel.app"})
    assert ok_prod.status_code == 200
    assert ok_prod.headers.get("access-control-allow-origin") == "https://lablens-ai-frontend-three.vercel.app"
    assert ok_prod.headers.get("x-content-type-options") == "nosniff"

    ok_preview = client.get("/health", headers={"Origin": "https://lablens-ai-frontend-nlmcqxu8s-dakshmehra817-6203.vercel.app"})
    assert ok_preview.status_code == 200
    assert ok_preview.headers.get("access-control-allow-origin") == "https://lablens-ai-frontend-nlmcqxu8s-dakshmehra817-6203.vercel.app"

    blocked_evil = client.get("/health", headers={"Origin": "https://evil-phishing-app.vercel.app"})
    assert blocked_evil.status_code == 200
    assert blocked_evil.headers.get("access-control-allow-origin") is None


def test_upload_spoofed_mime_and_csv_formula_neutralization():
    from app.services.extraction.service import DocumentExtractionService

    db = SessionLocal()
    patient = User(
        id="user-sec-upload",
        email="test_sec_upload@example.com",
        hashed_password=get_password_hash("pass123"),
        full_name="Sec Upload Tester",
        role=UserRole.PATIENT
    )
    db.add(patient)
    db.commit()
    db.close()

    token = create_access_token(subject="user-sec-upload")
    headers = {"Authorization": f"Bearer {token}"}

    _, pdf_bytes = DocumentExtractionService.generate_sample_clinical_pdf("baseline")
    # Spoof multipart Content-Type as text/html alongside legitimate .pdf bytes
    res_up = client.post(
        "/api/v1/reports/upload",
        headers=headers,
        files={"file": ("Spoofed_Report.pdf", pdf_bytes, "text/html")},
        data={"lab_name": "=cmd|' /C calc'!A0"}
    )
    assert res_up.status_code == 201
    created = res_up.json()
    assert created["mime_type"] == "application/pdf"
    rep_id = created["id"]

    res_file = client.get(f"/api/v1/reports/{rep_id}/file", headers=headers)
    assert res_file.status_code == 200
    assert res_file.headers["content-type"].startswith("application/pdf")
    assert res_file.headers.get("x-content-type-options") == "nosniff"

    res_csv = client.get(f"/api/v1/reports/{rep_id}/export-csv", headers=headers)
    assert res_csv.status_code == 200
    assert "'=cmd|' /C calc'!A0" in res_csv.text

    # Cleanup
    res_del = client.delete(f"/api/v1/reports/{rep_id}", headers=headers)
    assert res_del.status_code == 204


def test_firebase_exchange_fails_closed_and_verifies_rs256_token(monkeypatch):
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography import x509
    from cryptography.x509.oid import NameOID
    from datetime import datetime, timedelta, timezone
    from jose import jwt as jose_jwt
    from app.core.config import settings
    from app.services.auth import service as auth_service

    # 1. Fail closed when FIREBASE_PROJECT_ID is unset
    monkeypatch.setattr(settings, "FIREBASE_PROJECT_ID", "")
    res_unconf = client.post("/api/v1/auth/firebase", json={"id_token": "x" * 30})
    assert res_unconf.status_code == 503

    # 2. Succeed with cryptographically signed RS256 ID token against mocked X.509 cert
    priv_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = issuer = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "firebase-test")])
    now = datetime.now(timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(priv_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=5))
        .not_valid_after(now + timedelta(days=1))
        .sign(priv_key, hashes.SHA256())
    )
    cert_pem = cert.public_bytes(serialization.Encoding.PEM).decode("utf-8")
    priv_pem = priv_key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )

    monkeypatch.setattr(settings, "FIREBASE_PROJECT_ID", "demo-lablens-project")
    monkeypatch.setattr(auth_service, "_fetch_firebase_certs", lambda: {"test-kid-1": cert_pem})

    id_token = jose_jwt.encode(
        {
            "iss": "https://securetoken.google.com/demo-lablens-project",
            "aud": "demo-lablens-project",
            "sub": "fb-uid-12345",
            "email": "test_firebase_patient@example.com",
            "email_verified": True,
            "name": "Firebase Patient",
            "auth_time": int(now.timestamp()),
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(hours=1)).timestamp()),
        },
        priv_pem,
        algorithm="RS256",
        headers={"kid": "test-kid-1"},
    )

    res_ok = client.post("/api/v1/auth/firebase", json={"id_token": id_token})
    assert res_ok.status_code == 200
    body = res_ok.json()
    assert body["user"]["email"] == "test_firebase_patient@example.com"
    assert body["user"]["role"] == "patient"
    assert "access_token" in body

    # Verify issued JWT accesses authenticated endpoint
    res_me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert res_me.status_code == 200
    assert res_me.json()["email"] == "test_firebase_patient@example.com"


def test_upload_validation_returns_consistent_json():
    db = SessionLocal()
    patient = User(
        id="user-upload-val",
        email="test_upload_val@example.com",
        hashed_password=get_password_hash("pass"),
        full_name="Upload Tester",
        role=UserRole.PATIENT
    )
    db.add(patient)
    db.commit()
    pat_id = patient.id
    db.close()

    token = create_access_token(subject=pat_id)
    headers = {"Authorization": f"Bearer {token}"}

    # 1. Missing file on /api/upload -> returns JSON 400 with status="error" and "message"
    res_missing = client.post("/api/upload", headers=headers, data={"privacy_mode": "private_history"})
    assert res_missing.status_code == 400
    assert res_missing.headers["content-type"].startswith("application/json")
    body_missing = res_missing.json()
    assert body_missing["status"] == "error"
    assert "message" in body_missing
    assert body_missing["success"] is False
    assert "detail" in body_missing and "error" in body_missing

    # 2. Invalid/corrupted PDF bytes on /api/v1/reports/upload -> returns JSON 400
    files_corrupt = {"file": ("corrupted_report.pdf", b"not-a-pdf-header-at-all-just-random-text-bytes- exceeding-64-chars-1234567890", "application/pdf")}
    res_corrupt = client.post("/api/v1/reports/upload", headers=headers, files=files_corrupt)
    assert res_corrupt.status_code == 400
    assert res_corrupt.headers["content-type"].startswith("application/json")
    body_corrupt = res_corrupt.json()
    assert body_corrupt["status"] == "error"
    assert "PDF header" in body_corrupt["message"]
    assert body_corrupt["success"] is False
    assert "PDF header" in body_corrupt["detail"]

    # 3. Non-medical document (Resume) on /api/v1/upload -> returns JSON 400
    files_resume = {"file": ("john_doe_resume.pdf", b"%PDF-1.4 fake resume content with more than sixty four bytes of padding 1234567890", "application/pdf")}
    res_resume = client.post("/api/v1/upload", headers=headers, files=files_resume)
    assert res_resume.status_code == 400
    assert res_resume.headers["content-type"].startswith("application/json")
    body_resume = res_resume.json()
    assert body_resume["status"] == "error"
    assert "Authenticity Gate Rejected" in body_resume["message"]
    assert body_resume["success"] is False
    assert "Authenticity Gate Rejected" in body_resume["detail"]

    # 4. Standard validation error on malformed JSON payload returns JSON with status="error" and message
    res_val = client.post("/api/v1/auth/login-json", json={"invalid_field": 123})
    assert res_val.status_code == 400
    assert res_val.headers["content-type"].startswith("application/json")
    body_val = res_val.json()
    assert body_val["status"] == "error"
    assert "message" in body_val
    assert body_val["success"] is False

    # 5. Non-existent API route returns JSON with status="error" and message
    res_404 = client.get("/api/v1/nonexistent-endpoint")
    assert res_404.status_code == 404
    assert res_404.headers["content-type"].startswith("application/json")
    body_404 = res_404.json()
    assert body_404["status"] == "error"
    assert "message" in body_404
    assert body_404["success"] is False


