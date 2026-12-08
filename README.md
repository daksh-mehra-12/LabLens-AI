# LabLens AI

<p align="center">
  <img src="frontend/src/assets/lablens_logo.png" alt="LabLens AI logo" width="140">
</p>

> Understand your report. Prepare for a better conversation.

Evidence-based medical report understanding with verified extraction, deterministic biomarker classification, traceable explanations, and appointment-ready healthcare communication.

[![Live Demo](https://img.shields.io/badge/Live_Demo-Vercel-111827?style=for-the-badge)](https://lab-lens-ai.vercel.app/)
[![Backend](https://img.shields.io/badge/Backend-Render-46E3B7?style=for-the-badge)](https://lablens-ai-backend-340o.onrender.com)
[![Backend Health](https://img.shields.io/badge/Health-Check-16A34A?style=for-the-badge)](https://lablens-ai-backend-340o.onrender.com/health)
[![GitHub](https://img.shields.io/badge/GitHub-Repository-181717?style=for-the-badge&logo=github)](https://github.com/daksh-mehra-12/LabLens-AI)

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Python-009688?logo=fastapi&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-Auth%20%2B%20Firestore-FFCA28?logo=firebase&logoColor=black)
![Gemini](https://img.shields.io/badge/Google-Gemini-4285F4)
![SQLAlchemy](https://img.shields.io/badge/SQLAlchemy-SQLite%20%2F%20PostgreSQL-D71F00)

## Table of Contents

- [Project Overview](#project-overview)
- [Key Features](#key-features)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [How LabLens AI Works](#how-lablens-ai-works)
- [Screenshots](#screenshots)
- [Installation and Local Setup](#installation-and-local-setup)
- [Environment Variables](#environment-variables)
- [API Documentation](#api-documentation)
- [Repository Structure](#repository-structure)
- [Testing and Quality Assurance](#testing-and-quality-assurance)
- [Deployment](#deployment)
- [Security and Medical Safety](#security-and-medical-safety)
- [Developer](#developer)

## Project Overview

LabLens AI is a full-stack healthcare information platform that helps users inspect and understand laboratory report results. It extracts structured findings from PDFs and images, preserves original evidence, applies report-specific reference intervals through deterministic rules, and provides bounded educational explanations.

Medical reports can be difficult to interpret because they combine unfamiliar test names, units, reference ranges, abbreviated notes, and values that must be understood in context. LabLens organizes that information into a verification workspace and a longitudinal health view while preserving the source document and extraction provenance.

**Intended users:** patients reviewing their own reports, family members managing authorized profiles, doctors reviewing explicitly shared reports, and administrators operating the system.

**Limitations:** LabLens is not a diagnostic engine or clinical decision-support certification. It does not replace a qualified clinician, and extraction or AI-generated text may require review.

## Key Features

- **Patient dashboard:** displays report-derived metrics, pending verification items, and existing health history.
- **PDF and image upload:** accepts PDF, JPEG, and PNG files with file-size and format validation.
- **OCR and extraction:** uses PyMuPDF/pypdf and OCR dependencies to extract document text and structured parameters.
- **Side-by-side verification:** compares the original report with editable extracted test data and audit information.
- **Deterministic classification:** evaluates numeric values against printed reference ranges with inclusive boundaries.
- **Critical marker alerts:** highlights severe abnormal readings using a persistent frontend monitor.
- **TrustTrace evidence engine:** traces a biomarker from source text through extraction, normalization, rule evaluation, and approved knowledge.
- **Report Quality Radar:** assesses readability, completeness, OCR confidence, and document readiness.
- **VisitReady:** creates English, Hindi, or Hinglish discussion prompts and an appointment-ready summary.
- **Ask LabLens:** provides constrained, source-linked educational chat with medical-safety fallbacks.
- **Nearby care:** supports specialty and location-based healthcare facility discovery.
- **Longitudinal health timeline:** aggregates eligible report readings and tracked 30-day vitals.
- **Report comparison:** checks comparability and identifies report-to-report biomarker changes.
- **Predictive trend indicators:** uses moving-average calculations for trend context, not diagnosis or probability claims.
- **Goals, reminders, and alerts:** manages patient health goals, follow-up reminders, and custom marker rules.
- **Patient profile:** supports family members, demographics, medications, history, and retention preferences.
- **Authentication and access control:** combines backend JWTs, Firebase ID-token exchange, password recovery, WebAuthn, and role checks.
- **Sharing:** allows patient-controlled doctor sharing and revocation.
- **Exports:** supports report CSV, PDF portfolio/summary exports, JSON, and calendar outputs.
- **Privacy controls:** includes private-history/temp-session behavior, account controls, deletion, and Firestore rules.

## Technology Stack

| Area | Technologies |
|---|---|
| Frontend | React 19.2.8, TypeScript 6.0.2, Vite 8.3.0, Tailwind CSS 4.3.3 |
| UI and visualization | Lucide React 1.56.0, Recharts 3.10.1, React Three Fiber 9.8.1, Drei 10.7.9, Three 0.186.1 |
| Backend | FastAPI, Uvicorn, Pydantic 2, Pydantic Settings |
| Database | SQLAlchemy; SQLite in the current deployed environment, optional PostgreSQL for Docker/deployment |
| Authentication | Firebase Authentication, JWT/HS256, bcrypt, WebAuthn credential support |
| Cloud data | Firebase Firestore |
| AI | Google Gemini through `google-genai`; deterministic fallback responses and safety filtering |
| Document processing | PyMuPDF, pypdf/PDF parsing, Tesseract OCR, Pillow/image processing |
| Testing | pytest; Node.js native test runner via TSX |
| Deployment | Vercel, Render, Docker Compose, Nginx |

## System Architecture

### Overall architecture

```mermaid
flowchart LR
  U[User] --> F[React/Vite Frontend]
  F -->|REST + Bearer JWT| B[FastAPI Backend]
  F -->|Firebase Auth and Firestore| FB[Firebase]
  B --> DB[(SQLite or PostgreSQL)]
  B --> FS[Local upload storage]
  B --> EX[Extraction and OCR services]
  EX --> CL[Deterministic classification]
  CL --> KB[Approved JSON knowledge base]
  KB --> AI[Gemini explanation adapter]
  AI --> SAF[Safety validation and fallback]
  SAF --> F
```

### Frontend-backend communication

```mermaid
sequenceDiagram
  participant C as React client
  participant A as FastAPI /api/v1
  participant S as Auth and RBAC
  participant D as SQL database
  C->>A: HTTP request + Bearer JWT
  A->>S: Verify JWT and role/report access
  S-->>A: Authorized user context
  A->>D: Query or mutation
  D-->>A: Result
  A-->>C: JSON or file response
```

### Report processing pipeline

```mermaid
flowchart TD
  A[Upload PDF, JPG, or PNG] --> B[Size, MIME, and magic-byte validation]
  B --> C[Document extraction and OCR]
  C --> D[Parameter normalization]
  D --> E[Quality Radar evaluation]
  E --> F[User verification and corrections]
  F --> G[Deterministic interval classification]
  G --> H[Knowledge-base explanation]
  H --> I[Traceability and result presentation]
```

### Firebase authentication and backend JWT exchange

```mermaid
sequenceDiagram
  participant C as Browser
  participant FB as Firebase Auth
  participant B as FastAPI
  C->>FB: Sign in or Google popup
  FB-->>C: Firebase ID token
  C->>B: POST /api/v1/auth/firebase
  B->>FB: Verify token and project
  B-->>C: LabLens JWT
  C->>B: Authenticated API requests with JWT
```

### AI assistant workflow

```mermaid
flowchart LR
  Q[User question] --> C[Context from verified report and knowledge]
  C --> G[Gemini request]
  G --> V[Output safety validation]
  V -->|Approved| R[Educational response with citation]
  V -->|Rejected or unavailable| F[Fail-closed fallback]
```

### Deployment architecture

```mermaid
flowchart TB
  GH[GitHub repository] --> V[Vercel frontend]
  GH --> R[Render FastAPI service]
  V --> R
  R --> SQL[(SQLite in current production)]
  R --> U[Ephemeral/local uploads]
  V --> F[Firebase Auth and Firestore]
  R --> G[Google Gemini]
```

## How LabLens AI Works

1. **Report upload:** a patient selects a supported PDF or image.
2. **Document extraction:** content and report metadata are extracted and normalized.
3. **Data validation:** file type, size, OCR confidence, ranges, units, and duplicates are checked.
4. **User verification:** extracted values are reviewed and corrected in the verification workspace.
5. **Deterministic classification:** boundaries are evaluated against the report's printed reference intervals.
6. **Educational explanation:** approved knowledge and optional Gemini text explain the finding with safety limits.
7. **Evidence traceability:** TrustTrace exposes the source-to-classification chain.
8. **Doctor communication:** VisitReady assembles questions and summaries for a healthcare conversation.

**AI explains. Deterministic rules classify. Doctors diagnose.**

## Screenshots

> Real product screenshots are included only for states that could be captured successfully. Authenticated dashboard states require a usable authorized account and could not be safely tested during this documentation pass.

### Login

![LabLens login and sign-in screen](screenshots/login.png)

*Deployed production login screen at 1920 × 1080.*

Additional screenshot states remain to be captured with a non-sensitive authorized test account.

## Installation and Local Setup

### Prerequisites

- Python 3.11+
- Node.js 18+ and npm
- A Firebase project for authentication/Firestore features
- Google Gemini credentials only for live AI responses
- Docker and Docker Compose optionally

### Windows PowerShell

```powershell
git clone https://github.com/daksh-mehra-12/LabLens-AI.git
cd LabLens-AI

cd backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
cd ..

npm install
npm --prefix frontend install

Copy-Item .env.example backend\.env
Copy-Item .env.example frontend\.env.local

cd backend
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

In a second terminal:

```powershell
cd LabLens-AI\frontend
npm run dev
```

Open `http://localhost:5173`.

### Linux/macOS

```bash
git clone https://github.com/daksh-mehra-12/LabLens-AI.git
cd LabLens-AI

cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cd ..

npm install
npm --prefix frontend install
cp .env.example backend/.env
cp .env.example frontend/.env.local

cd backend
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Second terminal:

```bash
cd LabLens-AI/frontend
npm run dev
```

The combined development launcher is also available:

```bash
npm run dev
```

### Docker Compose

```bash
docker compose up --build
```

The Docker setup expects a PostgreSQL URL and exposes the frontend on port `3000`. Update `.env`/Compose values before using it; do not use example credentials for an internet-facing deployment.

## Environment Variables

### Backend

| Variable | Purpose |
|---|---|
| `ENVIRONMENT` | `development` or `production` |
| `DEBUG` | API diagnostics and documentation availability |
| `SECRET_KEY` | JWT signing secret; use a random production value |
| `DATABASE_URL` | SQLAlchemy URL; SQLite default, PostgreSQL supported |
| `STORAGE_DIR` | Uploaded report storage directory |
| `FRONTEND_URL` / `CORS_ORIGINS` | Allowed browser origins |
| `FIREBASE_PROJECT_ID` | Firebase ID-token project verification |
| `GEMINI_API_KEY` | Google Gemini credential |
| `GEMINI_MODEL` | Gemini model, default `gemini-2.5-flash` |
| `GEMINI_ENABLED` | Enables live Gemini attempts |
| `USE_LOCAL_LLM_FALLBACK` | Enables the local/fallback explanation path |
| `GEMINI_SIDECAR_URL` / `GEMINI_SIDECAR_SECRET` | Optional sidecar integration |

See `.env.example` for placeholders. Never commit real secrets or Firebase service credentials.

### Frontend

| Variable | Purpose |
|---|---|
| `VITE_API_BASE_URL` | Backend API base, such as `http://localhost:8000/api/v1` |
| `VITE_FIREBASE_API_KEY` | Firebase web API key |
| `VITE_FIREBASE_AUTH_DOMAIN` | Firebase auth domain |
| `VITE_FIREBASE_PROJECT_ID` | Firebase project ID |
| `VITE_FIREBASE_APP_ID` | Firebase web app ID |
| `VITE_FIREBASE_STORAGE_BUCKET` | Firebase storage bucket |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Firebase messaging sender ID |
| `VITE_FIREBASE_FIRESTORE_DATABASE_ID` | Firestore database ID; defaults to `(default)` |

## API Documentation

The interactive API is available at `/docs` when enabled. Major implemented routes are:

| Method | Endpoint | Purpose | Authentication |
|---|---|---|---|
| POST | `/api/v1/auth/register` | Create a local account | Public |
| POST | `/api/v1/auth/login-json` | Login and receive a JWT | Public |
| POST | `/api/v1/auth/firebase` | Exchange Firebase ID token for JWT | Firebase ID token |
| GET | `/api/v1/auth/me` | Read current user | Bearer JWT |
| POST | `/api/v1/reports/upload` | Upload and extract a report | Bearer JWT |
| GET | `/api/v1/reports` | List accessible reports | Bearer JWT |
| GET | `/api/v1/reports/{id}` | Read report details | Bearer JWT |
| DELETE | `/api/v1/reports/{id}` | Delete report | Patient owner |
| PATCH | `/api/v1/reports/{id}/parameters/{parameter_id}` | Correct an extracted parameter | Bearer JWT |
| POST | `/api/v1/reports/{id}/parameters/{parameter_id}/verify` | Verify a parameter | Bearer JWT |
| GET | `/api/v1/reports/{id}/parameters/{parameter_id}/trust-trace` | Read evidence chain | Bearer JWT |
| GET | `/api/v1/reports/{id}/quality-radar` | Read quality evaluation | Bearer JWT |
| GET | `/api/v1/reports/{id}/visit-ready` | Generate VisitReady content | Bearer JWT |
| POST | `/api/v1/chat` | Ask the constrained assistant | Bearer JWT |
| POST | `/api/v1/comparison/evaluate` | Check report comparability | Bearer JWT |
| GET | `/api/v1/comparison/historical-trends` | Read eligible trends | Bearer JWT |
| GET | `/api/v1/patient/profile` | Read patient profile | Bearer JWT |
| PUT | `/api/v1/patient/profile` | Update patient profile | Bearer JWT |
| GET/POST/PATCH/DELETE | `/api/v1/patient/goals`, `/reminders`, `/alert-rules` | Manage goals, reminders, and alert rules | Bearer JWT |
| POST | `/api/v1/reports/{id}/shares` | Grant report access | Patient owner |
| POST | `/api/v1/reports/{id}/shares/revoke/{share_id}` | Revoke report access | Patient owner |
| GET | `/api/v1/knowledge/tests` and `/sources` | Browse knowledge and sources | Bearer JWT |
| GET | `/api/v1/nearby/search` | Search nearby care facilities | Bearer JWT |

Detailed modules are maintained in [API documentation](docs/API.md).

## Repository Structure

```text
LabLens-AI/
├── backend/
│   ├── app/
│   │   ├── api/                # FastAPI routers
│   │   ├── core/               # Settings, database, security
│   │   ├── models/             # SQLAlchemy and domain models
│   │   ├── schemas/            # Pydantic contracts
│   │   └── services/           # Extraction, chat, comparison, exports, and engines
│   ├── knowledge_base/         # Medical knowledge JSON
│   └── tests/                  # Backend pytest suites
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── features/
│   │   ├── lib/
│   │   └── utils/
│   └── package.json
├── docs/
├── screenshots/
├── docker-compose.yml
├── firebase-blueprint.json
├── firestore.rules
└── README.md
```

## Testing and Quality Assurance

The verification pass recorded:

| Check | Actual result |
|---|---|
| Backend pytest | 39 passed |
| Frontend build | Successful |
| Frontend production dependency audit | 0 vulnerabilities |
| Frontend native tests | 46 passed via `npm run test` |

Run backend tests:

```bash
cd backend
python -m pytest tests -q
```

Run frontend tests:

```bash
cd frontend
npm run test
```

Run the frontend build:

```bash
cd frontend
npm run build
```

Automated tests cover deterministic logic and safety boundaries, but do not independently validate every feature or establish clinical accuracy.

## Deployment

| Platform | Purpose |
|---|---|
| GitHub | Source control |
| Vercel | Frontend hosting |
| Render | FastAPI backend |
| Firebase | Authentication and cloud data |
| Google Gemini | Optional AI integration |

- Live demo: https://lab-lens-ai.vercel.app/
- Backend: https://lablens-ai-backend-340o.onrender.com
- Backend health: https://lablens-ai-backend-340o.onrender.com/health

The public health endpoint confirms the service is healthy and reports SQLite with non-persistent local storage.
Render free-tier services may cold-start; initial API calls can be slower. SQLite and local uploads should not be treated as durable across instance restarts.

## Security and Medical Safety

Implemented controls include JWT authentication, Firebase ID-token verification, password hashing, role-based access, CORS configuration, upload and MIME validation, CSV formula sanitization, user/report access checks, Firestore security rules, and audit logging.

This repository is not independently verified for HIPAA compliance, clinical certification, or medical validation. No claim is made that the platform is a clinically approved diagnostic system.

> **AI explains. Deterministic rules classify. Doctors diagnose.**

LabLens AI is an educational and communication-support platform, not a substitute for qualified medical professionals.

## Developer

**Daksh Mehra**
B.Tech — Artificial Intelligence & Data Science

- Interests: Artificial Intelligence, Machine Learning, Full-Stack Development, Healthcare Technology, and Software Engineering
- GitHub: https://github.com/daksh-mehra-12
- Portfolio: https://dakshmehra.vercel.app/

Preserving existing hackathon attribution: **AAYU 2026 | Problem Statement T02 — Report, Decoded | Team TriLogix | Team ID AAYU-MW2X**.
