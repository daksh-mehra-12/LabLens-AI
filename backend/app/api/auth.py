import secrets
from typing import List
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from jose import JWTError, jwt
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.core.config import settings
from app.core.database import get_db
from app.core.security import verify_password, get_password_hash, create_access_token
from app.models.models import User, UserRole, WebAuthnCredential, utc_now
from app.schemas.schemas import (
    UserCreate, UserLogin, UserOut, Token,
    ForgotPasswordRequest, ResetPasswordRequest, FirebaseAuthRequest,
    WebAuthnRegisterVerifyRequest, WebAuthnLoginOptionsRequest,
    WebAuthnLoginVerifyRequest, WebAuthnCredentialOut,
)
from app.services.auth.service import get_current_user, verify_firebase_id_token
from app.services.auth.webauthn_service import WebAuthnService, b64url_encode

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _normalize_email(raw: str) -> str:
    return (raw or "").strip().lower()


def _find_user_by_email(db: Session, email: str):
    norm = _normalize_email(email)
    return db.query(User).filter(func.lower(User.email) == norm).first()


@router.post("/register", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def register(user_in: UserCreate, db: Session = Depends(get_db)):
    normalized_email = _normalize_email(user_in.email)
    existing = _find_user_by_email(db, normalized_email)
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A user with this email already exists."
        )

    # Enforce patient role on public self-registration (prevent privilege escalation)
    safe_full_name = (user_in.full_name or "").strip()[:120] or normalized_email.split("@")[0]

    new_user = User(
        email=normalized_email,
        hashed_password=get_password_hash(user_in.password),
        full_name=safe_full_name,
        role=UserRole.PATIENT
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)
    return new_user

@router.post("/login", response_model=Token)
def login(form_data: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    user = _find_user_by_email(db, form_data.username)
    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    access_token = create_access_token(subject=user.id)
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "user": user
    }

@router.post("/login-json", response_model=Token)
def login_json(credentials: UserLogin, db: Session = Depends(get_db)):
    user = _find_user_by_email(db, credentials.email)
    if not user or not verify_password(credentials.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password"
        )

    access_token = create_access_token(subject=user.id)
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "user": user
    }

@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user

@router.post("/firebase", response_model=Token)
def firebase_exchange(req: FirebaseAuthRequest, db: Session = Depends(get_db)):
    """
    Exchanges a verified Firebase Authentication ID token for a scoped LabLens backend JWT.
    """
    claims = verify_firebase_id_token(req.id_token)
    raw_email = _normalize_email(str(claims.get("email") or ""))
    email_verified = bool(claims.get("email_verified"))

    if not raw_email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Firebase account must have a valid email address."
        )

    user = _find_user_by_email(db, raw_email)
    if user and not email_verified:
        # Prevent pre-hijacking an existing unlinked local account using an unverified Firebase email claim
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Please verify your email address in Firebase before linking to an existing LabLens account."
        )

    if not user:
        display_name = str(claims.get("name") or raw_email.split("@")[0] or "Patient").strip()[:120]
        user = User(
            email=raw_email,
            hashed_password=get_password_hash(secrets.token_urlsafe(32)),
            full_name=display_name,
            role=UserRole.PATIENT,
        )
        db.add(user)
        db.commit()
        db.refresh(user)

    access_token = create_access_token(subject=user.id)
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "user": user,
    }


@router.post("/forgot-password")
def forgot_password(req: ForgotPasswordRequest, db: Session = Depends(get_db)):
    # Never expose recovery tokens or confirm whether an account exists in HTTP responses.
    _find_user_by_email(db, req.email)
    return {
        "success": True,
        "message": (
            "If an account exists for that email address, recovery instructions have been processed. "
            "Cloud/Google-linked accounts can reset via Firebase email; local accounts without an external email relay must be reset with an administrator-issued reset token."
        )
    }


@router.post("/reset-password")
def reset_password(req: ResetPasswordRequest, db: Session = Depends(get_db)):
    generic_error = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired password recovery token."
    )
    if not req.token or not req.token.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A valid recovery token is required to reset your password."
        )
    user = _find_user_by_email(db, req.email)
    if not user:
        raise generic_error
    try:
        payload = jwt.decode(req.token.strip(), settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        if payload.get("token_use") != "password_reset":
            raise generic_error
        token_sub = payload.get("sub")
        if token_sub != user.id:
            raise generic_error
    except JWTError:
        raise generic_error
    user.hashed_password = get_password_hash(req.new_password)
    db.commit()
    return {
        "success": True,
        "message": "Your password has been securely reset. You can now log in with your new credentials."
    }


# ----------------- Biometric Authentication (WebAuthn / FIDO2) -----------------

@router.get("/webauthn/credentials", response_model=List[WebAuthnCredentialOut])
def list_webauthn_credentials(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return (
        db.query(WebAuthnCredential)
        .filter(WebAuthnCredential.user_id == current_user.id)
        .order_by(WebAuthnCredential.created_at.desc())
        .all()
    )


@router.post("/webauthn/register/options")
def webauthn_register_options(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rp_id, expected_origin = WebAuthnService.resolve_rp_id_and_origin(
        request.headers.get("origin"),
        request.headers.get("host"),
    )
    challenge = WebAuthnService.create_challenge(
        flow="register",
        user_id=current_user.id,
        rp_id=rp_id,
        expected_origin=expected_origin,
    )
    existing_creds = (
        db.query(WebAuthnCredential)
        .filter(WebAuthnCredential.user_id == current_user.id)
        .all()
    )
    return {
        "challenge": challenge,
        "rp": {
            "name": "LabLens Personal Health Vault",
            "id": rp_id,
        },
        "user": {
            "id": b64url_encode(current_user.id.encode("utf-8")),
            "name": current_user.email,
            "displayName": current_user.full_name or current_user.email,
        },
        "pubKeyCredParams": [
            {"type": "public-key", "alg": -7},    # ES256 (ECDSA P-256)
            {"type": "public-key", "alg": -257},  # RS256 (RSA PKCS#1 v1.5)
        ],
        "timeout": 60000,
        "attestation": "none",
        "authenticatorSelection": {
            "residentKey": "preferred",
            "userVerification": "preferred",
        },
        "excludeCredentials": [
            {
                "type": "public-key",
                "id": c.credential_id,
                "transports": c.transports or ["internal"],
            }
            for c in existing_creds
        ],
    }


@router.post("/webauthn/register/verify", response_model=WebAuthnCredentialOut, status_code=status.HTTP_201_CREATED)
def webauthn_register_verify(
    payload: WebAuthnRegisterVerifyRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    existing = (
        db.query(WebAuthnCredential)
        .filter(WebAuthnCredential.credential_id == payload.credential_id)
        .first()
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This biometric passkey is already registered.",
        )

    try:
        verified = WebAuthnService.verify_registration(
            user_id=current_user.id,
            credential_id=payload.credential_id,
            client_data_b64=payload.client_data_json,
            attestation_object_b64=payload.attestation_object,
            public_key_spki_b64=payload.public_key_spki,
            public_key_alg=payload.public_key_alg,
            request_origin=request.headers.get("origin"),
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        )

    device_label = (payload.device_name or "Biometric Passkey").strip()[:120] or "Biometric Passkey"
    cred = WebAuthnCredential(
        user_id=current_user.id,
        credential_id=verified["credential_id"],
        public_key_pem=verified["public_key_pem"],
        algorithm=verified["algorithm"],
        sign_count=verified["sign_count"],
        device_name=device_label,
        transports=payload.transports[:8] if payload.transports else ["internal"],
    )
    db.add(cred)
    db.commit()
    db.refresh(cred)
    return cred


@router.delete("/webauthn/credentials/{cred_id}")
def delete_webauthn_credential(
    cred_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cred = (
        db.query(WebAuthnCredential)
        .filter(
            WebAuthnCredential.id == cred_id,
            WebAuthnCredential.user_id == current_user.id,
        )
        .first()
    )
    if not cred:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Passkey not found.")
    db.delete(cred)
    db.commit()
    return {"status": "deleted", "id": cred_id}


@router.post("/webauthn/login/options")
def webauthn_login_options(
    payload: WebAuthnLoginOptionsRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    normalized_email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == normalized_email).first()
    if not user:
        return {"has_credentials": False, "options": None}

    creds = (
        db.query(WebAuthnCredential)
        .filter(WebAuthnCredential.user_id == user.id)
        .all()
    )
    if not creds:
        return {"has_credentials": False, "options": None}

    rp_id, expected_origin = WebAuthnService.resolve_rp_id_and_origin(
        request.headers.get("origin"),
        request.headers.get("host"),
    )
    challenge = WebAuthnService.create_challenge(
        flow="login",
        user_id=user.id,
        rp_id=rp_id,
        expected_origin=expected_origin,
    )
    return {
        "has_credentials": True,
        "options": {
            "challenge": challenge,
            "rpId": rp_id,
            "timeout": 60000,
            "userVerification": "preferred",
            "allowCredentials": [
                {
                    "type": "public-key",
                    "id": c.credential_id,
                    "transports": c.transports or ["internal"],
                }
                for c in creds
            ],
        },
    }


@router.post("/webauthn/login/verify", response_model=Token)
def webauthn_login_verify(
    payload: WebAuthnLoginVerifyRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    normalized_email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == normalized_email).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Biometric verification failed.",
        )

    cred = (
        db.query(WebAuthnCredential)
        .filter(
            WebAuthnCredential.credential_id == payload.credential_id,
            WebAuthnCredential.user_id == user.id,
        )
        .first()
    )
    if not cred:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Biometric passkey not recognized for this account.",
        )

    try:
        new_sign_count = WebAuthnService.verify_authentication(
            user_id=user.id,
            stored_public_key_pem=cred.public_key_pem,
            stored_algorithm=cred.algorithm,
            stored_sign_count=cred.sign_count,
            client_data_b64=payload.client_data_json,
            authenticator_data_b64=payload.authenticator_data,
            signature_b64=payload.signature,
            request_origin=request.headers.get("origin"),
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
        )

    cred.sign_count = new_sign_count
    cred.last_used_at = utc_now()
    db.commit()

    access_token = create_access_token(subject=user.id)
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "user": user,
    }


