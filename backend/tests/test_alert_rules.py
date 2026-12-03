import uuid
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.core.database import Base, engine


client = TestClient(app)


@pytest.fixture(autouse=True)
def setup_alert_rules_db():
    Base.metadata.create_all(bind=engine)


def _register_and_login(prefix: str) -> dict:
    email = f"{prefix}_{uuid.uuid4().hex[:8]}@example.com"
    password = "TestPassword123!"
    reg = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": password, "full_name": f"{prefix} Patient", "role": "patient"},
    )
    assert reg.status_code in (200, 201), reg.text
    login = client.post(
        "/api/v1/auth/login",
        data={"username": email, "password": password},
    )
    assert login.status_code == 200, login.text
    token = login.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_alert_rule_validation_and_crud():
    headers = _register_and_login("alerts_crud")

    # 1. Reject rule without either min or max bound
    empty_res = client.post(
        "/api/v1/patient/alert-rules",
        json={
            "canonical_code": "HBA1C",
            "test_name": "HbA1c",
            "unit": "%",
            "min_consecutive_reports": 2,
        },
        headers=headers,
    )
    assert empty_res.status_code in (400, 422)

    # 2. Reject min > max
    inverted_res = client.post(
        "/api/v1/patient/alert-rules",
        json={
            "canonical_code": "HBA1C",
            "test_name": "HbA1c",
            "min_threshold": 8.0,
            "max_threshold": 5.5,
            "min_consecutive_reports": 2,
        },
        headers=headers,
    )
    assert inverted_res.status_code in (400, 422)

    # 3. Reject min_consecutive_reports < 1
    bad_count = client.post(
        "/api/v1/patient/alert-rules",
        json={
            "canonical_code": "HBA1C",
            "test_name": "HbA1c",
            "max_threshold": 6.0,
            "min_consecutive_reports": 0,
        },
        headers=headers,
    )
    assert bad_count.status_code in (400, 422)

    # 4. Create valid custom alert rule
    create_res = client.post(
        "/api/v1/patient/alert-rules",
        json={
            "canonical_code": "hba1c",
            "test_name": "HbA1c",
            "unit": "%",
            "min_threshold": 4.2,
            "max_threshold": 5.8,
            "min_consecutive_reports": 2,
            "notes": "Monitor glycemic trend across reports",
        },
        headers=headers,
    )
    assert create_res.status_code in (200, 201), create_res.text
    created = create_res.json()
    assert created["canonical_code"].upper() == "HBA1C"
    assert created["max_threshold"] == 5.8
    assert created["min_consecutive_reports"] == 2
    assert created["is_active"] is True
    rule_id = created["id"]

    # 5. List returns created rule
    list_res = client.get("/api/v1/patient/alert-rules", headers=headers)
    assert list_res.status_code == 200
    rules = list_res.json()
    assert len(rules) == 1
    assert rules[0]["id"] == rule_id

    # 6. Patch updates threshold & active flag
    patch_res = client.patch(
        f"/api/v1/patient/alert-rules/{rule_id}",
        json={"max_threshold": 6.1, "is_active": False, "min_consecutive_reports": 3},
        headers=headers,
    )
    assert patch_res.status_code == 200, patch_res.text
    patched = patch_res.json()
    assert patched["max_threshold"] == 6.1
    assert patched["is_active"] is False
    assert patched["min_consecutive_reports"] == 3

    # 7. Delete removes rule
    del_res = client.delete(f"/api/v1/patient/alert-rules/{rule_id}", headers=headers)
    assert del_res.status_code == 200
    assert client.get("/api/v1/patient/alert-rules", headers=headers).json() == []


def test_alert_rule_cross_user_isolation():
    headers_a = _register_and_login("alerts_owner_a")
    headers_b = _register_and_login("alerts_other_b")

    create_res = client.post(
        "/api/v1/patient/alert-rules",
        json={
            "canonical_code": "LDL_CHOLESTEROL",
            "test_name": "LDL Cholesterol",
            "unit": "mg/dL",
            "max_threshold": 100.0,
            "min_consecutive_reports": 2,
        },
        headers=headers_a,
    )
    assert create_res.status_code in (200, 201)
    rule_id = create_res.json()["id"]

    # User B cannot see, modify, or delete User A's rule
    assert client.get("/api/v1/patient/alert-rules", headers=headers_b).json() == []
    assert (
        client.patch(
            f"/api/v1/patient/alert-rules/{rule_id}",
            json={"max_threshold": 120.0},
            headers=headers_b,
        ).status_code
        == 404
    )
    assert client.delete(f"/api/v1/patient/alert-rules/{rule_id}", headers=headers_b).status_code == 404
