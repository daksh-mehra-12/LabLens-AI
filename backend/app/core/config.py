import os
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_DEFAULT_SQLITE_PATH = os.path.join(_BACKEND_DIR, "lablens.db").replace("\\", "/")

class Settings(BaseSettings):
    PROJECT_NAME: str = "LabLens"
    VERSION: str = "1.0.0"
    API_V1_STR: str = "/api/v1"
    ENVIRONMENT: str = "development"
    DEBUG: bool = True
    
    # Secret Key for JWT
    SECRET_KEY: str = "supersecretlablenskeyforjwttokengenerationshouldbechangedinproduction"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7 # 7 days persistent session
    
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
        "http://localhost:5173",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000",
    ]
    
    # Gemini AI Settings
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.5-flash"
    GEMINI_ENABLED: bool = True
    USE_LOCAL_LLM_FALLBACK: bool = True

    @property
    def cors_origins_list(self) -> List[str]:
        origins = list(self.BACKEND_CORS_ORIGINS)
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

# Ensure storage directory exists
os.makedirs(settings.STORAGE_DIR, exist_ok=True)
