# LabLens — Deployment & Operations Guide

**Product:** LabLens | **Hackathon:** AAYU 2026 (T02) | **Team:** TriLogix (AAYU-MW2X)

---

## Containerized Deployment (Docker Compose)

The repository includes Docker Compose services for the FastAPI backend, Vite/Nginx frontend,
and PostgreSQL. The Docker configuration is a supported local/explicit-deployment option;
it is not the active production topology used by the public Vercel/Render deployment.

---

## Environment Configuration

Create a `.env` file from `.env.example`:
```bash
cp .env.example .env
```

Key configuration variables:
```ini
# Environment & Server
ENVIRONMENT=production
DEBUG=false
SECRET_KEY=generate_a_cryptographically_secure_random_key_here
API_V1_STR=/api/v1

# Database Configuration
DATABASE_URL=postgresql://lablens_user:secure_password@lablens-db:5432/lablens_db
# Local SQLite fallback for instant zero-dependency execution:
# DATABASE_URL=sqlite:///./lablens.db

# Storage
STORAGE_DIR=/var/lablens/uploads
MAX_UPLOAD_SIZE_BYTES=15728640

# AI configuration
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
GEMINI_ENABLED=true
USE_LOCAL_LLM_FALLBACK=true

# Firebase
FIREBASE_PROJECT_ID=
```

---

## Local Execution Without Docker

### Backend:
```bash
cd backend
python -m venv venv
.\venv\Scripts\activate   # Windows
pip install -r requirements.txt
uvicorn app.main:app --port 8000 --reload
```

### Frontend:
```bash
cd frontend
npm install
npm run dev
```
Navigate to `http://localhost:5173`.

## Production topology

| Platform | Purpose |
|---|---|
| GitHub | Source code |
| Vercel | React/Vite frontend |
| Render | FastAPI backend |
| Firebase | Authentication and optional cloud report/vitals archive |
| Google Gemini | Optional AI-assisted explanations |

- Frontend: https://lab-lens-ai.vercel.app/
- Backend: https://lablens-ai-backend-340o.onrender.com
- Health: https://lablens-ai-backend-340o.onrender.com/health

The deployed backend currently reports SQLite as its database and local disk storage as non-persistent.
Render free-tier cold starts can delay the first request. SQLite and uploaded files may be reset or lost
when the service instance is recreated. For durable production use, configure a managed database and
object/persistent storage explicitly.
