import os
import secrets
from typing import List, Optional
from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_DEFAULT_SQLITE_PATH = os.path.join(_BACKEND_DIR, "lablens.db").replace("\\", "/")
_INSECURE_DEFAULT_SECRET = "supersecretlablenskeyforjwttokengenerationshouldbechangedinproduction"

class Settings(BaseSettings):
    PROJECT_NAME: str = "LabLens"
    VERSION: str = "1.0.0"
    API_V1_STR: str = "/api/v1"
    ENVIRONMENT: str = "development"
    DEBUG: bool = True
    SEED_DEMO_DATA: Optional[bool] = None
    
    # Secret Key for JWT
    SECRET_KEY: str = _INSECURE_DEFAULT_SECRET
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7 # 7 days persistent session
    PASSWORD_RESET_TOKEN_EXPIRE_MINUTES: int = 15
    
    # Database (absolute path anchored to backend/lablens.db)
    DATABASE_URL: str = f"sqlite:///{_DEFAULT_SQLITE_PATH}"
    
    # Storage
    STORAGE_DIR: str = os.path.join(_BACKEND_DIR, "uploads")
    MAX_UPLOAD_SIZE_BYTES: int = 15 * 1024 * 1024 # 15 MB
    
    # CORS
    FRONTEND_URL: str = ""
    CORS_ORIGINS: str = ""
    BACKEND_CORS_ORIGINS: List[str] = [
        "https://lablens-ai-frontend-three.vercel.app",
        "https://lablens-ai-frontend-nlmcqxu8s-dakshmehra817-6203.vercel.app",
    ]
    DEV_CORS_ORIGINS: List[str] = [
        "http://localhost:5173",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000",
    ]
    
    # Firebase Server Verification
    FIREBASE_PROJECT_ID: str = ""
    
    # Gemini AI Settings
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.5-flash"
    GEMINI_ENABLED: bool = True
    USE_LOCAL_LLM_FALLBACK: bool = True
    GEMINI_SIDECAR_URL: str = ""
    GEMINI_SIDECAR_SECRET: str = ""

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.strip().lower() == "production"

    @property
    def should_seed_demo_data(self) -> bool:
        if self.SEED_DEMO_DATA is not None:
            return bool(self.SEED_DEMO_DATA)
        return not self.is_production

    @property
    def has_insecure_default_secret(self) -> bool:
        key = (self.SECRET_KEY or "").strip()
        return not key or key == _INSECURE_DEFAULT_SECRET or len(key) < 32

    @property
    def firebase_project_ids(self) -> List[str]:
        return [p.strip() for p in (self.FIREBASE_PROJECT_ID or "").split(",") if p.strip()]

    @property
    def cors_origins_list(self) -> List[str]:
        origins = list(self.BACKEND_CORS_ORIGINS)
        if not self.is_production:
            for dev_origin in self.DEV_CORS_ORIGINS:
                if dev_origin not in origins:
                    origins.append(dev_origin)
        for raw in (self.FRONTEND_URL, self.CORS_ORIGINS):
            if raw:
                for item in raw.split(","):
                    cleaned = item.strip().rstrip("/")
                    if cleaned and cleaned not in origins:
                        origins.append(cleaned)
        return origins

    model_config = SettingsConfigDict(
        case_sensitive=True,
        env_file=".env",
        extra="allow"
    )

settings = Settings()

if settings.is_production and settings.has_insecure_default_secret:
    # Never allow the public repository default JWT secret to sign or verify production tokens
    settings.SECRET_KEY = secrets.token_urlsafe(48)

# Ensure storage directory exists
os.makedirs(settings.STORAGE_DIR, exist_ok=True)
