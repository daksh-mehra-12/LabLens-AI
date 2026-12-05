import re
import time
import threading
from typing import Dict, Any, Tuple
import httpx
from cryptography import x509
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from sqlalchemy.orm import Session
from app.core.config import settings
from app.core.database import get_db
from app.models.models import User, UserRole, Report, ReportShare

oauth2_scheme = OAuth2PasswordBearer(tokenUrl=f"{settings.API_V1_STR}/auth/login")

FIREBASE_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
_cert_cache_lock = threading.Lock()
_cert_cache: Tuple[float, Dict[str, str]] = (0.0, {})


def _fetch_firebase_certs() -> Dict[str, str]:
    global _cert_cache
    now = time.time()
    with _cert_cache_lock:
        expires_at, cached = _cert_cache
        if cached and now < expires_at:
            return cached

    resp = httpx.get(FIREBASE_CERTS_URL, timeout=httpx.Timeout(5.0, connect=3.0))
    resp.raise_for_status()
    certs = resp.json()
    if not isinstance(certs, dict) or not certs:
        raise ValueError("Invalid Firebase certificate response")

    max_age = 3600
    cache_ctrl = resp.headers.get("cache-control", "")
    m = re.search(r"max-age=(\d+)", cache_ctrl)
    if m:
        max_age = max(60, min(int(m.group(1)), 86400))

    with _cert_cache_lock:
        _cert_cache = (time.time() + max_age, certs)
    return certs


def verify_firebase_id_token(id_token: str) -> Dict[str, Any]:
    """
    Cryptographically verifies a Firebase Auth ID token (RS256) against Google's
    public securetoken X.509 certificates without requiring Admin private keys.
    """
    allowed_projects = settings.firebase_project_ids
    if not allowed_projects:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="FIREBASE_PROJECT_ID is not configured on the backend server."
        )

    try:
        header = jwt.get_unverified_header(id_token)
    except JWTError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed Firebase ID token header.") from exc

    kid = header.get("kid")
    alg = header.get("alg")
    if not kid or alg != "RS256":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Firebase ID token signing algorithm.")

    try:
        certs = _fetch_firebase_certs()
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to retrieve Firebase verification certificates."
        ) from exc

    cert_pem = certs.get(kid)
    if not cert_pem:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Firebase signing key ID is unknown or expired.")

    try:
        pub_key = x509.load_pem_x509_certificate(cert_pem.encode("utf-8")).public_key()
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Firebase signing certificate.") from exc

    last_error: Exception | None = None
    for project_id in allowed_projects:
        try:
            payload = jwt.decode(
                id_token,
                pub_key,
                algorithms=["RS256"],
                audience=project_id,
                issuer=f"https://securetoken.google.com/{project_id}",
            )
            sub = payload.get("sub")
            if not isinstance(sub, str) or not sub.strip() or len(sub) > 128:
                raise ValueError("Invalid Firebase subject claim")
            auth_time = payload.get("auth_time")
            if auth_time is not None and float(auth_time) > time.time() + 120:
                raise ValueError("Firebase auth_time is in the future")
            return payload
        except Exception as exc:
            last_error = exc

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not verify Firebase ID token."
    ) from last_error


def get_current_user(
    db: Session = Depends(get_db),
    token: str = Depends(oauth2_scheme)
) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        if payload.get("token_use", "access") != "access":
            raise credentials_exception
        user_id: str = payload.get("sub")
        if user_id is None:
            raise credentials_exception
    except JWTError:
        raise credentials_exception

    user = db.query(User).filter(User.id == user_id).first()
    if user is None:
        raise credentials_exception
    return user

def require_role(allowed_roles: list[str]):
    def role_checker(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Operation not permitted for role '{current_user.role}'."
            )
        return current_user
    return role_checker

def verify_report_access(report_id: str, current_user: User, db: Session, require_write: bool = False) -> Report:
    """
    Enforces strict BOLA/IDOR protection and explicit sharing authorization.
    - Patient owner: Read and Write access.
    - Doctor: Read-only access IF explicitly shared and is_active is True.
    - Admin: Denied content access by default.
    """
    report = db.query(Report).filter(Report.id == report_id).first()
    if not report:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found.")

    # 1. Owner check
    if report.owner_id == current_user.id:
        return report

    # If write access is required (e.g. edit fields, verify, delete, share), only owner can proceed
    if require_write:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the patient report owner can perform this modification."
        )

    # 2. Doctor explicit active share check
    if current_user.role == UserRole.DOCTOR:
        share = db.query(ReportShare).filter(
            ReportShare.report_id == report_id,
            ReportShare.doctor_id == current_user.id,
            ReportShare.is_active == True
        ).first()

        if share:
            return report

    # 3. Deny by default (including Admin)
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Access denied. You do not have permission to view or manage this laboratory report."
    )
