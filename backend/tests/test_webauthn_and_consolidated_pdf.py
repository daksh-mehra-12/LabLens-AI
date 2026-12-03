import hashlib
import io
import json
import struct
import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from pypdf import PdfReader

from app.main import app
from app.core.database import SessionLocal, Base, engine
from app.core.security import get_password_hash, create_access_token
from app.models.models import User, UserRole, Report, ReportParameter, WebAuthnCredential
from app.services.auth.webauthn_service import b64url_encode

client = TestClient(app)

TEST_USER_A_ID = "webauthn-pdf-user-a"
TEST_USER_B_ID = "webauthn-pdf-user-b"
TEST_USER_A_EMAIL = "webauthn_user_a@example.com"
TEST_USER_B_EMAIL = "webauthn_user_b@example.com"
ORIGIN = "http://localhost:3000"
RP_ID = "localhost"


@pytest.fixture(autouse=True)
def reset_test_records():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    for uid in (TEST_USER_A_ID, TEST_USER_B_ID):
        reps = db.query(Report).filter(Report.owner_id == uid).all()
        for r in reps:
            db.query(ReportParameter).filter(ReportParameter.report_id == r.id).delete()
        db.query(Report).filter(Report.owner_id == uid).delete()
        db.query(WebAuthnCredential).filter(WebAuthnCredential.user_id == uid).delete()
    db.query(User).filter(
        User.email.in_([TEST_USER_A_EMAIL, TEST_USER_B_EMAIL])
    ).delete(synchronize_session=False)
    db.commit()
    db.close()


def _create_user(user_id: str, email: str, name: str):
    db = SessionLocal()
    user = User(
        id=user_id,
        email=email,
        hashed_password=get_password_hash("SecurePass123!"),
        full_name=name,
        role=UserRole.PATIENT,
    )
    db.add(user)
    db.commit()
    db.close()
    token = create_access_token(subject=user_id)
    return {"Authorization": f"Bearer {token}", "Origin": ORIGIN}


def _cbor_uint(major: int, val: int) -> bytes:
    if val < 24:
        return bytes([(major << 5) | val])
    if val < 256:
        return bytes([(major << 5) | 24, val])
    return bytes([(major << 5) | 25]) + struct.pack(">H", val)


def _cbor_bytes(b: bytes) -> bytes:
    return _cbor_uint(2, len(b)) + b


def _cbor_text(s: str) -> bytes:
    raw = s.encode("utf-8")
    return _cbor_uint(3, len(raw)) + raw


def _cbor_int(n: int) -> bytes:
    if n >= 0:
        return _cbor_uint(0, n)
    return _cbor_uint(1, -1 - n)


def _build_es256_attestation_object(rp_id: str, cred_id_bytes: bytes, pub_key: ec.EllipticCurvePublicKey) -> bytes:
    nums = pub_key.public_numbers()
    x_bytes = nums.x.to_bytes(32, "big")
    y_bytes = nums.y.to_bytes(32, "big")
    # COSE_Key map: {1: 2 (EC2), 3: -7 (ES256), -1: 1 (P-256), -2: x, -3: y}
    cose_map = (
        _cbor_uint(5, 5)
        + _cbor_int(1) + _cbor_int(2)
        + _cbor_int(3) + _cbor_int(-7)
        + _cbor_int(-1) + _cbor_int(1)
        + _cbor_int(-2) + _cbor_bytes(x_bytes)
        + _cbor_int(-3) + _cbor_bytes(y_bytes)
    )
    rp_hash = hashlib.sha256(rp_id.encode("utf-8")).digest()
    flags = bytes([0x45])  # UP | UV | AT
    sign_count = struct.pack(">I", 1)
    aaguid = b"\x00" * 16
    cred_len = struct.pack(">H", len(cred_id_bytes))
    auth_data = rp_hash + flags + sign_count + aaguid + cred_len + cred_id_bytes + cose_map
    # CBOR attestationObject map: {"fmt": "none", "attStmt": {}, "authData": auth_data}
    return (
        _cbor_uint(5, 3)
        + _cbor_text("fmt") + _cbor_text("none")
        + _cbor_text("attStmt") + _cbor_uint(5, 0)
        + _cbor_text("authData") + _cbor_bytes(auth_data)
    )


def test_webauthn_full_registration_login_replay_protection_and_isolation():
    headers_a = _create_user(TEST_USER_A_ID, TEST_USER_A_EMAIL, "Patient Biometric A")
    headers_b = _create_user(TEST_USER_B_ID, TEST_USER_B_EMAIL, "Patient Biometric B")

    # 1. Start registration ceremony
    opts_res = client.post("/api/v1/auth/webauthn/register/options", headers=headers_a)
    assert opts_res.status_code == 200
    reg_opts = opts_res.json()
    assert reg_opts["rp"]["id"] == RP_ID
    challenge = reg_opts["challenge"]

    # 2. Generate real ECDSA P-256 keypair and build WebAuthn attestation payload
    priv_key = ec.generate_private_key(ec.SECP256R1())
    pub_key = priv_key.public_key()
    cred_id_bytes = b"test-biometric-cred-001"
    cred_id_b64 = b64url_encode(cred_id_bytes)

    client_data_reg = json.dumps({
        "type": "webauthn.create",
        "challenge": challenge,
        "origin": ORIGIN,
    }).encode("utf-8")
    attestation_obj = _build_es256_attestation_object(RP_ID, cred_id_bytes, pub_key)
    spki_der = pub_key.public_bytes(
        encoding=serialization.Encoding.DER,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )

    verify_reg = client.post(
        "/api/v1/auth/webauthn/register/verify",
        headers=headers_a,
        json={
            "credential_id": cred_id_b64,
            "client_data_json": b64url_encode(client_data_reg),
            "attestation_object": b64url_encode(attestation_obj),
            "public_key_spki": b64url_encode(spki_der),
            "public_key_alg": -7,
            "device_name": "Test Touch ID",
            "transports": ["internal"],
        },
    )
    assert verify_reg.status_code == 201, verify_reg.text
    created_cred = verify_reg.json()
    assert created_cred["device_name"] == "Test Touch ID"
    assert created_cred["algorithm"] == -7

    # 3. Verify listed credentials belong only to user A
    list_a = client.get("/api/v1/auth/webauthn/credentials", headers=headers_a)
    assert list_a.status_code == 200
    assert len(list_a.json()) == 1

    list_b = client.get("/api/v1/auth/webauthn/credentials", headers=headers_b)
    assert list_b.status_code == 200
    assert len(list_b.json()) == 0

    # Cross-user deletion must be blocked (404)
    cross_del = client.delete(
        f"/api/v1/auth/webauthn/credentials/{created_cred['id']}",
        headers=headers_b,
    )
    assert cross_del.status_code == 404

    # 4. Begin biometric login ceremony
    login_opts_res = client.post(
        "/api/v1/auth/webauthn/login/options",
        headers={"Origin": ORIGIN},
        json={"email": TEST_USER_A_EMAIL},
    )
    assert login_opts_res.status_code == 200
    login_opts_body = login_opts_res.json()
    assert login_opts_body["has_credentials"] is True
    login_challenge = login_opts_body["options"]["challenge"]

    client_data_auth = json.dumps({
        "type": "webauthn.get",
        "challenge": login_challenge,
        "origin": ORIGIN,
    }).encode("utf-8")
    rp_hash = hashlib.sha256(RP_ID.encode("utf-8")).digest()
    auth_data = rp_hash + bytes([0x05]) + struct.pack(">I", 2)  # UP|UV, sign_count=2
    signed_data = auth_data + hashlib.sha256(client_data_auth).digest()
    signature = priv_key.sign(signed_data, ec.ECDSA(hashes.SHA256()))

    # 5. Tampered signature must fail with 401 (after getting a fresh challenge)
    bad_opts = client.post(
        "/api/v1/auth/webauthn/login/options",
        headers={"Origin": ORIGIN},
        json={"email": TEST_USER_A_EMAIL},
    ).json()["options"]
    bad_client_data = json.dumps({
        "type": "webauthn.get",
        "challenge": bad_opts["challenge"],
        "origin": ORIGIN,
    }).encode("utf-8")
    tampered_res = client.post(
        "/api/v1/auth/webauthn/login/verify",
        headers={"Origin": ORIGIN},
        json={
            "email": TEST_USER_A_EMAIL,
            "credential_id": cred_id_b64,
            "client_data_json": b64url_encode(bad_client_data),
            "authenticator_data": b64url_encode(auth_data),
            "signature": b64url_encode(b"invalid-signature-bytes"),
        },
    )
    assert tampered_res.status_code == 401

    # 6. Valid cryptographic assertion succeeds and issues working JWT token
    login_verify = client.post(
        "/api/v1/auth/webauthn/login/verify",
        headers={"Origin": ORIGIN},
        json={
            "email": TEST_USER_A_EMAIL,
            "credential_id": cred_id_b64,
            "client_data_json": b64url_encode(client_data_auth),
            "authenticator_data": b64url_encode(auth_data),
            "signature": b64url_encode(signature),
        },
    )
    assert login_verify.status_code == 200, login_verify.text
    token_data = login_verify.json()
    assert token_data["access_token"]
    assert token_data["user"]["email"] == TEST_USER_A_EMAIL

    me_res = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {token_data['access_token']}"},
    )
    assert me_res.status_code == 200
    assert me_res.json()["id"] == TEST_USER_A_ID

    # 7. Replaying the same challenge/assertion must be rejected (401)
    replay_res = client.post(
        "/api/v1/auth/webauthn/login/verify",
        headers={"Origin": ORIGIN},
        json={
            "email": TEST_USER_A_EMAIL,
            "credential_id": cred_id_b64,
            "client_data_json": b64url_encode(client_data_auth),
            "authenticator_data": b64url_encode(auth_data),
            "signature": b64url_encode(signature),
        },
    )
    assert replay_res.status_code == 401

    # 8. Owner can revoke their credential
    del_res = client.delete(
        f"/api/v1/auth/webauthn/credentials/{created_cred['id']}",
        headers=headers_a,
    )
    assert del_res.status_code == 200


def test_consolidated_timeframe_summary_pdf_filtering_and_security():
    headers_a = _create_user(TEST_USER_A_ID, TEST_USER_A_EMAIL, "Patient PDF A")
    headers_b = _create_user(TEST_USER_B_ID, TEST_USER_B_EMAIL, "Patient PDF B")

    db = SessionLocal()
    rep_old = Report(
        id="rep-pdf-old",
        owner_id=TEST_USER_A_ID,
        file_name="Older_2025_Panel.pdf",
        storage_path="/tmp/older_2025.pdf",
        file_hash_sha256="a" * 64,
        file_size_bytes=1024,
        mime_type="application/pdf",
        lab_name="North Star Labs",
        report_date="2025-02-10",
        status="verified",
    )
    rep_recent = Report(
        id="rep-pdf-recent",
        owner_id=TEST_USER_A_ID,
        file_name="Spring_2026_Metabolic.pdf",
        storage_path="/tmp/spring_2026.pdf",
        file_hash_sha256="b" * 64,
        file_size_bytes=2048,
        mime_type="application/pdf",
        lab_name="Apex Clinical",
        report_date="2026-04-12",
        status="verified",
    )
    rep_other_user = Report(
        id="rep-pdf-other",
        owner_id=TEST_USER_B_ID,
        file_name="Secret_Other_User.pdf",
        storage_path="/tmp/other_user.pdf",
        file_hash_sha256="c" * 64,
        file_size_bytes=1024,
        mime_type="application/pdf",
        lab_name="Private Lab",
        report_date="2026-04-15",
        status="verified",
    )
    db.add_all([rep_old, rep_recent, rep_other_user])
    db.flush()

    db.add_all([
        ReportParameter(
            report_id=rep_old.id,
            test_name="Fasting Glucose",
            canonical_code="GLUCOSE_FASTING",
            section_panel="Metabolic",
            raw_text="Fasting Glucose 118 mg/dL (70 - 99)",
            raw_value="118",
            numeric_value=118.0,
            unit="mg/dL",
            reference_range_raw="70 - 99",
            classification_status="Above Range",
            verification_status="user_verified",
            ocr_confidence=0.98,
        ),
        ReportParameter(
            report_id=rep_recent.id,
            test_name="Fasting Glucose",
            canonical_code="GLUCOSE_FASTING",
            section_panel="Metabolic",
            raw_text="Fasting Glucose 94 mg/dL (70 - 99)",
            raw_value="94",
            numeric_value=94.0,
            unit="mg/dL",
            reference_range_raw="70 - 99",
            classification_status="In Range",
            verification_status="user_verified",
            ocr_confidence=0.99,
        ),
        ReportParameter(
            report_id=rep_recent.id,
            test_name="Vitamin D Total",
            canonical_code="VITAMIN_D",
            section_panel="Vitamins",
            raw_text="Vitamin D Total 19.5 ng/mL (30 - 100)",
            raw_value="19.5",
            numeric_value=19.5,
            unit="ng/mL",
            reference_range_raw="30 - 100",
            classification_status="Below Range",
            verification_status="user_verified",
            ocr_confidence=0.97,
        ),
        ReportParameter(
            report_id=rep_other_user.id,
            test_name="Confidential Marker",
            canonical_code="SECRET_MARKER",
            section_panel="Private",
            raw_text="Confidential Marker 42 U/L (10 - 50)",
            raw_value="42",
            numeric_value=42.0,
            unit="U/L",
            reference_range_raw="10 - 50",
            classification_status="In Range",
            verification_status="user_verified",
            ocr_confidence=0.99,
        ),
    ])
    db.commit()
    db.close()

    # 1. Invalid date range (start > end) rejected with 400
    bad_range = client.get(
        "/api/v1/patient/export-summary-pdf?start_date=2026-05-01&end_date=2026-01-01",
        headers=headers_a,
    )
    assert bad_range.status_code == 400

    # 2. Malformed date string rejected with 400
    bad_fmt = client.get(
        "/api/v1/patient/export-summary-pdf?start_date=04/12/2026",
        headers=headers_a,
    )
    assert bad_fmt.status_code == 400

    # 3. Scoped timeframe (2026-01-01 to 2026-12-31) includes Spring_2026_Metabolic, excludes Older_2025_Panel and User B's report
    scoped_res = client.get(
        "/api/v1/patient/export-summary-pdf?start_date=2026-01-01&end_date=2026-12-31",
        headers=headers_a,
    )
    assert scoped_res.status_code == 200
    assert scoped_res.headers["content-type"] == "application/pdf"
    assert "2026-01-01_to_2026-12-31" in scoped_res.headers["content-disposition"]
    assert scoped_res.content.startswith(b"%PDF-")

    reader = PdfReader(io.BytesIO(scoped_res.content))
    extracted_text = "\n".join(page.extract_text() or "" for page in reader.pages)
    assert "Spring_2026_Metabolic.pdf" in extracted_text
    assert "Vitamin D Total" in extracted_text
    assert "Older_2025_Panel.pdf" not in extracted_text
    assert "Secret_Other_User.pdf" not in extracted_text
    assert "Confidential Marker" not in extracted_text

    # 4. Flagged-only filter over 2026 excludes In Range Fasting Glucose while keeping Below Range Vitamin D
    flagged_res = client.get(
        "/api/v1/patient/export-summary-pdf?start_date=2026-01-01&end_date=2026-12-31&flagged_only=true",
        headers=headers_a,
    )
    assert flagged_res.status_code == 200
    flagged_reader = PdfReader(io.BytesIO(flagged_res.content))
    flagged_text = "\n".join(page.extract_text() or "" for page in flagged_reader.pages)
    assert "Vitamin D Total" in flagged_text
    assert "Flagged Only" in flagged_text
    assert "Fasting Glucose" not in flagged_text
