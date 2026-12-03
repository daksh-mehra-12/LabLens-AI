import os
import tempfile
import pytest
from fastapi.testclient import TestClient
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

from app.main import app
from app.core.database import SessionLocal, Base, engine
from app.models.models import User, HealthGoal, UserRole
from app.core.security import get_password_hash, create_access_token
from app.services.extraction.service import DocumentExtractionService
from app.services.classification.engine import DeterministicClassificationEngine

client = TestClient(app)


@pytest.fixture(autouse=True)
def setup_goals_db():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    db.query(HealthGoal).filter(HealthGoal.user_id.in_(["goal-user-a", "goal-user-b"])).delete(
        synchronize_session=False
    )
    db.query(User).filter(User.email.in_(["test_goal_a@example.com", "test_goal_b@example.com"])).delete(
        synchronize_session=False
    )
    db.commit()
    db.close()


def _create_user(user_id: str, email: str, name: str):
    db = SessionLocal()
    user = User(
        id=user_id,
        email=email,
        hashed_password=get_password_hash("StrongPass123!"),
        full_name=name,
        role=UserRole.PATIENT,
    )
    db.add(user)
    db.commit()
    db.close()
    token = create_access_token(subject=user_id)
    return {"Authorization": f"Bearer {token}"}


def test_health_goals_crud_and_validation():
    headers = _create_user("goal-user-a", "test_goal_a@example.com", "Goal Patient A")

    # 1. Reject invalid bounds (both null)
    bad_empty = client.post(
        "/api/v1/patient/goals",
        headers=headers,
        json={"test_name": "HbA1c", "unit": "%"},
    )
    assert bad_empty.status_code == 400

    # 2. Reject invalid bounds (low > high)
    bad_range = client.post(
        "/api/v1/patient/goals",
        headers=headers,
        json={"test_name": "Vitamin D", "unit": "ng/mL", "target_low": 80, "target_high": 40},
    )
    assert bad_range.status_code == 400

    # 3. Create valid Health Goal
    res_create = client.post(
        "/api/v1/patient/goals",
        headers=headers,
        json={
            "test_name": "HbA1c",
            "canonical_code": "hba1c",
            "unit": "%",
            "target_low": 4.5,
            "target_high": 5.6,
            "target_date": "2026-12-31",
            "notes": "Maintain steady glycemic control",
        },
    )
    assert res_create.status_code == 200
    created = res_create.json()
    assert created["test_name"] == "HbA1c"
    assert created["target_low"] == 4.5
    assert created["target_high"] == 5.6
    goal_id = created["id"]

    # 4. List goals
    res_list = client.get("/api/v1/patient/goals", headers=headers)
    assert res_list.status_code == 200
    items = res_list.json()
    assert len(items) == 1
    assert items[0]["id"] == goal_id

    # 5. Patch goal
    res_patch = client.patch(
        f"/api/v1/patient/goals/{goal_id}",
        headers=headers,
        json={"target_high": 5.5, "notes": "Updated target"},
    )
    assert res_patch.status_code == 200
    updated = res_patch.json()
    assert updated["target_high"] == 5.5
    assert updated["notes"] == "Updated target"

    # 6. Delete goal
    res_del = client.delete(f"/api/v1/patient/goals/{goal_id}", headers=headers)
    assert res_del.status_code == 200
    assert res_del.json().get("status") == "deleted" or res_del.json().get("success") is True or res_del.json().get("deleted") is True

    res_list_after = client.get("/api/v1/patient/goals", headers=headers)
    assert res_list_after.status_code == 200
    assert res_list_after.json() == []


def test_health_goals_rbac_isolation():
    headers_a = _create_user("goal-user-a", "test_goal_a@example.com", "Goal Patient A")
    headers_b = _create_user("goal-user-b", "test_goal_b@example.com", "Goal Patient B")

    res_create = client.post(
        "/api/v1/patient/goals",
        headers=headers_a,
        json={"test_name": "LDL Cholesterol", "unit": "mg/dL", "target_high": 100},
    )
    assert res_create.status_code == 200
    goal_id = res_create.json()["id"]

    # User B should not see User A's goal
    assert client.get("/api/v1/patient/goals", headers=headers_b).json() == []

    # User B cannot update or delete User A's goal
    assert (
        client.patch(f"/api/v1/patient/goals/{goal_id}", headers=headers_b, json={"target_high": 90}).status_code
        == 404
    )
    assert client.delete(f"/api/v1/patient/goals/{goal_id}", headers=headers_b).status_code == 404


def test_hardened_extraction_parser_variants():
    sample_text = """
    Dr. Lal PathLabs
    Reported On: 15 Mar 2026
    Patient Name: Rahul Sharma
    Platelet Count    2,45,000   cells/cu.mm    1,50,000 - 4,50,000
    LDL Cholesterol   142 H      mg/dL          Up to 100
    Serum Creatinine  0.95       0.70 - 1.30    mg/dL
    Hemoglobin
    13.4
    g/dL
    12.0 - 15.5
    """

    meta = DocumentExtractionService.extract_metadata_from_text(sample_text)
    assert meta["report_date"] == "2026-03-15"
    assert "Lal PathLabs" in (meta["lab_name"] or "")

    rows = DocumentExtractionService._parse_text_lines(sample_text)
    by_name = {r["test_name"].lower(): r for r in rows}

    assert "platelet count" in by_name
    assert by_name["platelet count"]["numeric_value"] == 245000.0
    assert by_name["platelet count"]["range_low"] == 150000.0
    assert by_name["platelet count"]["range_high"] == 450000.0

    assert "ldl cholesterol" in by_name
    assert by_name["ldl cholesterol"]["numeric_value"] == 142.0
    assert by_name["ldl cholesterol"]["range_high"] == 100.0

    assert "serum creatinine" in by_name
    assert by_name["serum creatinine"]["numeric_value"] == 0.95
    assert by_name["serum creatinine"]["range_low"] == 0.70
    assert by_name["serum creatinine"]["range_high"] == 1.30

    assert "hemoglobin" in by_name
    assert by_name["hemoglobin"]["numeric_value"] == 13.4
    assert by_name["hemoglobin"]["range_low"] == 12.0
    assert by_name["hemoglobin"]["range_high"] == 15.5

    # Verify natural range parsing directly
    low, high, _ = DeterministicClassificationEngine.parse_range_string("Desirable < 200")
    assert low is None and high == 200.0
    low2, high2, _ = DeterministicClassificationEngine.parse_range_string("At least 30")
    assert low2 == 30.0 and high2 is None
    low3, high3, _ = DeterministicClassificationEngine.parse_range_string("12.0 to 15.5")
    assert low3 == 12.0 and high3 == 15.5


def test_hardened_pdf_end_to_end_extraction():
    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as tmp:
        pdf_path = tmp.name

    try:
        c = canvas.Canvas(pdf_path, pagesize=letter)
        c.setFont("Helvetica", 11)
        c.drawString(50, 740, "Metropolis Healthcare Diagnostic Report")
        c.drawString(50, 720, "Report Date: 08 Feb 2026")
        c.drawString(50, 690, "Test Name                 Result        Unit          Reference Range")
        c.drawString(50, 665, "HbA1c                     6.2 H         %             4.0 - 5.6")
        c.drawString(50, 645, "Fasting Blood Glucose     108 H         mg/dL         70 - 99")
        c.drawString(50, 625, "Vitamin D Total           24.5 L        ng/mL         30.0 - 100.0")
        c.drawString(50, 605, "Platelet Count            2,60,000      cells/cu.mm   1,50,000 - 4,50,000")
        c.save()

        ok, msg, params, meta = DocumentExtractionService.extract_document(
            pdf_path, "Metropolis_Diagnostic_Report.pdf"
        )
        assert ok is True, msg
        assert meta["report_date"] == "2026-02-08"
        names = [p["test_name"].lower() for p in params]
        assert any("hba1c" in n for n in names)
        assert any("glucose" in n for n in names)
        assert any("vitamin d" in n for n in names)
        assert any("platelet" in n for n in names)
    finally:
        if os.path.exists(pdf_path):
            os.remove(pdf_path)


def test_reverse_geocode_coordinate_validation():
    res_bad_lat = client.get("/api/v1/nearby/reverse-geocode?lat=120&lon=77.2")
    assert res_bad_lat.status_code == 400
    res_bad_lon = client.get("/api/v1/nearby/reverse-geocode?lat=28.5&lon=-200")
    assert res_bad_lon.status_code == 400
