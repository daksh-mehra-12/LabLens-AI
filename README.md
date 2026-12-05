<div align="center">

# LabLens AI

**Personal Laboratory Report Intelligence, OCR Audit & Clinical Visit Preparation Platform**

*AI explains. Deterministic rules classify. Doctors diagnose.*

[![React](https://img.shields.io/badge/React-19.2-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.110%2B-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![SQLAlchemy](https://img.shields.io/badge/SQLAlchemy-2.0-D71F00?style=for-the-badge&logo=sqlalchemy&logoColor=white)](https://www.sqlalchemy.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.3-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Google Gemini](https://img.shields.io/badge/Google_Gemini-SDK-8E75B2?style=for-the-badge&logo=googlegemini&logoColor=white)](https://ai.google.dev/)
[![Firebase](https://img.shields.io/badge/Firebase-Auth_%26_Firestore-FFCA28?style=for-the-badge&logo=firebase&logoColor=black)](https://firebase.google.com/)

[Features](#key-features) • [Screenshots](#actual-application-screenshots) • [Architecture](#system-architecture-diagram) • [Installation](#step-by-step-installation-instructions) • [API Docs](#api-documentation) • [Safety & AI](#aiml-implementation-details)

</div>

---

## Table of Contents

1. [Project Overview](#project-overview)
2. [Problem Statement](#problem-statement)
3. [Proposed Solution](#proposed-solution)
4. [Key Features](#key-features)
5. [Actual Application Screenshots](#actual-application-screenshots)
6. [Frontend Architecture](#frontend-architecture)
7. [Backend Architecture](#backend-architecture)
8. [Technology Stack](#technology-stack)
9. [System Architecture Diagram](#system-architecture-diagram)
10. [Application Workflow Diagram](#application-workflow-diagram)
11. [Complete Project Folder Structure](#complete-project-folder-structure)
12. [Installation Prerequisites](#installation-prerequisites)
13. [Step-by-Step Installation Instructions](#step-by-step-installation-instructions)
14. [Frontend Setup and Execution Commands](#frontend-setup-and-execution-commands)
15. [Backend Setup and Execution Commands](#backend-setup-and-execution-commands)
16. [Environment Variable Documentation](#environment-variable-documentation)
17. [API Documentation](#api-documentation)
18. [Database Information](#database-information)
19. [AI/ML Implementation Details](#aiml-implementation-details)
20. [Verification & Test Results](#verification--test-results)
21. [Error Handling and Troubleshooting](#error-handling-and-troubleshooting)
22. [Deployment Considerations](#deployment-considerations)
23. [Future Improvements](#future-improvements)
24. [Contribution Guidelines](#contribution-guidelines)
25. [Author Information](#author-information)

---

## Project Overview

**LabLens AI** is a full-stack personal laboratory report comprehension and clinical visit preparation platform. It allows patients to upload diagnostic laboratory reports (`PDF`, `JPG`, `JPEG`, `PNG`), verify extracted parameters side-by-side against the original report scan, evaluate reference intervals deterministically without probabilistic guesswork, track longitudinal health trends across multiple lab visits, compare reports across laboratories, inspect data provenance, and prepare structured multilingual questions before consulting a doctor.

The platform combines a **React + TypeScript + Vite** frontend, a **FastAPI + SQLAlchemy** primary backend anchored in **SQLite** (configurable to PostgreSQL via `DATABASE_URL`), an auxiliary **Node.js Gemini AI Sidecar** for enhanced chat, voice, Maps grounding, and multimodal scan extraction when credentials are supplied, and optional **Firebase Authentication & Firestore** cloud profile/preference synchronization.

---

## Problem Statement

Patients frequently receive dense diagnostic laboratory reports filled with vendor-specific formatting, varied measurement units, medical abbreviations, and ambiguous numeric intervals:

- **Opaque Classification Risk**: Pure LLM-based health apps risk hallucinating numeric values, fabricating reference intervals, or giving speculative diagnoses.
- **Unverified OCR Errors**: Automated optical character recognition can misread decimals (`1.2` vs `12`), drop units, or mix up reference bounds across multi-column tables.
- **Fragmented Longitudinal Context**: Lab reports stored as scattered PDFs prevent patients from tracking multi-visit trajectories (e.g., `HbA1c`, `LDL Cholesterol`, `Vitamin D`) or checking whether two reports from different labs are even unit-compatible before comparison.
- **Unprepared Doctor Visits**: Patients often arrive at appointments without a concise summary of verified out-of-range markers, symptom notes, or targeted questions.

---

## Proposed Solution

LabLens AI enforces a strict three-pillar engineering doctrine: **AI explains. Deterministic rules classify. Doctors diagnose.**

1. **Authenticity & Extraction Gate**: Rejects non-medical uploads before admission, hashes files with SHA-256, and extracts values via deterministic PDF text/coordinate parsing (with optional Gemini multimodal extraction for complex scans).
2. **Side-by-Side OCR Verification Workspace**: Lets patients view their uploaded PDF or image alongside extracted parameter rows, draw spatial bounding-box highlights on the document, edit uncertain values, and maintain an immutable correction audit trail (`ParameterCorrection`).
3. **Zero-Hallucination Deterministic Classifier**: Evaluates every analyte (`In Range`, `Below Range`, `Above Range`, `Needs Verification`, `Unable to Classify`) strictly via `Decimal` arithmetic against the report's own printed reference range — never via an LLM.
4. **Evidence & Care Preparation Suite**: Pairs **TrustTrace™** cryptographic provenance, **Quality Radar** extraction scoring, **Cross-Lab Comparability Gate**, **VisitReady™** consultation briefs, and fail-closed educational chat backed by vetted clinical sources (MedlinePlus, ICMR, ADA, WHO, ATA).

---

## Key Features

- **Role-Based Authentication & Passkeys**: JWT authentication (`HS256`, bcrypt password hashing), password recovery tokens, **WebAuthn/FIDO2 passkey** registration and sign-in, plus optional **Firebase Cloud Auth** (`Google Sign-In` & Email/Password with local SQLite sync).
- **Smart Medical Report Upload**: Drag-and-drop `PDF`, `JPG`, `JPEG`, or `PNG` upload (up to `15 MB`) with `Private History` (persisted vault) or `Temporary Session` privacy modes, family member assignment, SHA-256 deduplication fingerprint, and duplicate report notices.
- **Side-by-Side OCR Verification Workspace**: Interactive canvas overlay (`PdfHighlightCanvas`) for drawing highlight boxes and viewing OCR bounding coordinates alongside editable parameter cards, confidence badges, and one-click confirmation.
- **Deterministic Classification & Quality Radar**: Versioned rule engine (`1.0.0`) handling closed intervals (`12.0 - 15.5`), open bounds (`< 100`, `>= 60`), and qualitative results (`Negative`, `Reactive`), paired with automated readability scoring (`QualityRadarEvaluation`).
- **TrustTrace™ Evidence Inspector**: Per-parameter provenance modal displaying document SHA-256 digest, upload timestamp, raw OCR string, bounding box JSON coordinates, and user audit corrections.
- **Longitudinal Timeline, 3D Organ Atlas & Custom Alerts**: Multi-visit biomarker charts (Area, Sparkline, Moving Average, Linear Projection) using Recharts, interactive **Three.js 3D Biomarker Organ Atlas** mapping analytes by physiological system, custom `HealthAlertRule` thresholds, longitudinal baseline shift banners, and browser notifications.
- **Cross-Lab Comparability Gate & Split Comparison**: Verifies matching analyte codes, unit compatibility, and reference interval overlap before comparing two archived reports side-by-side (`Matched`, `Improved`, `Needs Attention`, `Stable`).
- **Patient Portfolio, Family Profiles, Goals & Reminders**: Tracks primary patient clinical history, chronic conditions, allergies, family member profiles, target biomarker ranges (`HealthGoal`), follow-up reminders (`HealthReminder`), and `.ics` calendar exports.
- **Ask LabLens & Live Voice Companion**: Multilingual educational Q&A (**English**, **Hindi**, **Hinglish**) backed by fail-closed safety validators, **19 vetted clinical entries** (`backend/knowledge_base/entries.json`), an optional Gemini WebSocket Live Voice Companion, and a searchable Medical Resources glossary.
- **VisitReady™ Consultation Brief & ReportLab Exports**: Auto-generates structured doctor questions contextualized with patient symptoms and fasting status, plus downloadable **Doctor Summary PDFs**, **Consolidated Timeframe Summary PDFs**, **Full Portfolio PDFs**, and **CSV/JSON** exports.
- **Nearby Doctors & Clinics Discovery**: Specialty-mapped clinic search (`NearbyHealthcareView`) integrating **Google Maps Platform Places API** and Gemini Maps grounding when `VITE_GOOGLE_MAPS_API_KEY` and `GEMINI_API_KEY` are configured, plus backend reverse-geocoding & specialty mapping.

---

## Actual Application Screenshots

All screenshots below were captured from the live running LabLens AI application using the built-in seeded demo patient workspace (`patient@lablens.com` — sample user *Aarav Sharma*). Zero real patient data or API secrets are exposed.

### 1. Authentication & Security Gate
![LabLens AI Login Screen](screenshots/login-screen.png)
*Dark clinical authentication portal featuring animated 3D DNA visuals, SQLite/JWT sign-in & registration, and optional Firebase Google Cloud Sync.*

### 2. Patient Comprehension Dashboard
![LabLens AI Dashboard](screenshots/dashboard.png)
*Personal lab overview displaying verified report counts, deterministic range breakdowns (`In-Range`, `Above Range`, `Below Range`, `Pending Review`), active Health Goals progress bars, and upcoming patient reminders.*

### 3. Smart Report Upload & Authenticity Gate
![LabLens AI Report Upload](screenshots/report-upload.png)
*Upload workspace supporting PDF, JPG, JPEG, and PNG files (up to 15 MB) with `Private History` vs `Temporary Session` privacy controls, family profile assignment, and non-medical rejection safeguards.*

### 4. Side-by-Side OCR Verification Workspace
![LabLens AI OCR Verification Workspace](screenshots/ocr-verification.png)
*Interactive split workspace pairing the rendered original PDF document with canvas highlighting tools on the left and editable OCR-extracted analyte cards with confidence scores on the right.*

### 5. Verified Parameter Results & Deterministic Interpretations
![LabLens AI Verified Results](screenshots/results.png)
*Deterministic interval verification (`Deterministic Engine v1.0.0`), plain-language educational explanations, primary medical source citations (MedlinePlus), calendar follow-up `.ics` export, and ReportLab Summary PDF download.*

### 6. TrustTrace™ Provenance & Evidence Inspector
![LabLens AI TrustTrace Modal](screenshots/trusttrace-modal.png)
*Audit modal exposing document SHA-256 integrity hash, upload timestamp, raw OCR text, spatial bounding-box coordinates, and user verification/correction history.*

### 7. Longitudinal Health Timeline & Baseline Alerts
![LabLens AI Health Timeline](screenshots/health-timeline.png)
*Multi-visit biomarker trajectory viewer with persistent out-of-range longitudinal baseline alert banners, panel filters, reference bands, predictive projection toggle, and JSON/CSV export.*

### 8. Side-by-Side Cross-Lab Report Comparison
![LabLens AI Report Comparison](screenshots/report-comparison.png)
*Split-screen comparator analyzing baseline vs follow-up laboratory reports with matched parameter counts, delta indicators, improvement metrics, and comparability checks.*

### 9. Interactive 3D Biomarker Organ Atlas
![LabLens AI 3D Organ Atlas](screenshots/anatomy-3d.png)
*Interactive Three.js anatomical model mapping verified laboratory analytes to physiological organ systems (e.g., Cardiovascular & Lipids) for intuitive visual exploration.*

### 10. Ask LabLens Multilingual Educational Assistant
![LabLens AI Ask LabLens Chat](screenshots/ask-lablens.png)
*Safety-constrained clinical assistant responding to biomarker questions with structured headings, verified patient reading context, and clickable MedlinePlus & ICMR source badges.*

### 11. VisitReady™ Doctor Consultation Brief
![LabLens AI VisitReady Brief](screenshots/visit-ready.png)
*Pre-appointment workspace combining report summaries, patient-entered symptoms, verified abnormal parameters, tailored doctor questions, and downloadable Doctor-Ready PDFs.*

---

## Frontend Architecture

The frontend lives in `frontend/` and is a single-page application built with **React 19.2**, **TypeScript 6.0**, **Vite 8.3**, and **Tailwind CSS v4**:

- **Entry & Shell (`src/App.tsx`, `src/main.tsx`)**: Manages authenticated session hydration (local JWT storage + optional Firebase Auth listener), manual screen lock (`MANUAL_LOCK_STORAGE_KEY`), active report state, tab/subtab routing (`dashboard`, `upload`, `verification`, `results`, `my-health`, `chat`, `care-prep`, `nearby`, `settings`, `help`), modals (`TrustTraceModal`, `QualityRadarModal`, `VisitReadyModal`), and the floating `ChatAssistant`.
- **Feature-Oriented Modules (`src/features/`)**:
  - `auth/`: `LoginPage.tsx` with `DnaMedicalBackground.tsx`.
  - `dashboard/`: `PatientDashboard.tsx`, `UploadReportView.tsx`, `MyReportsView.tsx`, `HealthTrendSparklineCard.tsx`.
  - `verification/`: `VerificationWorkspace.tsx` and `PdfHighlightCanvas.tsx`.
  - `results/`, `quality_radar/`, `trusttrace/`, `visitready/`: Result comprehension, Quality Radar modal, TrustTrace provenance viewer/modal, and VisitReady brief/modal.
  - `my_health/`, `comparison/`: `MyHealthView.tsx`, `HealthTimelineView.tsx`, `HealthAnatomy3DView.tsx` (Three.js), `HealthGoalsView.tsx`, `AlertThresholdsView.tsx`, `ConsolidatedPdfExportCard.tsx`, `ComparabilityView.tsx`.
  - `chat/`, `knowledge_hub/`, `nearby/`, `doctor_care/`, `privacy/`, `help/`: Chat + Live Voice Companion, searchable glossary, Google Maps clinic finder, medical history/family/reminders workspace, and safety documentation.
- **API Client & Deterministic Client Helpers (`src/lib/`, `src/utils/`)**:
  - `lib/api.ts` & `lib/gemini.ts`: Centralized REST client targeting `/api/v1` with Bearer token management, proxy/cold-start handling, and sidecar URL resolution.
  - `lib/firebase.ts` & `lib/authSync.ts`: Graceful Firebase initialization supporting either `VITE_FIREBASE_*` environment variables or an optional local `firebase-applet-config.json`.
  - `utils/`: Pure TypeScript calculation and validation utilities (`healthAlerts.ts`, `baselineAlerts.ts`, `predictiveTrend.ts`, `reportComparison.ts`, `timeframeSummary.ts`, `icsCalendar.ts`, `healthDataExport.ts`, `nearbyRecommendations.ts`, `firebasePayloads.ts`) with accompanying `.test.ts` suites.

---

## Backend Architecture

LabLens AI uses a two-service backend topology orchestrated by `start-dev.mjs`:

1. **Primary FastAPI Backend (`backend/app/`, port `8001`)**:
   - **Lifespan Bootstrap (`app/main.py`)**: Automatically creates SQLAlchemy tables, runs idempotent SQLite column checks (`_ensure_sqlite_columns()`), registers 15 versioned API routers under `/api/v1`, enforces global JSON exception handlers (`StarletteHTTPException`, `RequestValidationError`, `Exception`), and seeds demo accounts plus 2 sample lab reports on first launch.
   - **Core Infrastructure (`app/core/`)**: Pydantic v2 `Settings` (`config.py`), SQLAlchemy session & SQLite WAL + foreign-key pragma engine (`database.py`), bcrypt password hashing & HS256 JWT + RBAC guards (`security.py`).
   - **Domain Services (`app/services/`)**:
     - `extraction/`: PDF text & scanned image ingestion (`pypdf`, `Pillow`, optional `google-genai` multimodal parser) and authenticity gating.
     - `classification/`: Independent `DeterministicClassificationEngine` (`v1.0.0`) using Python `Decimal` math.
     - `explanations/` & `chat/`: Fail-closed educational output templates (`en`, `hi`, `hinglish`) and clinical safety regex guardrails blocking diagnosis/prescription/disease probabilities.
     - `quality_radar/`, `trusttrace/`, `visitready/`, `comparison/`, `knowledge/`, `exports/`, `auth/`: Readability evaluation, provenance graphs, consultation briefs, cross-lab comparability, ReportLab PDF generation, and WebAuthn P-256 verification.

2. **Gemini AI Sidecar (`server/geminiServer.mjs`, port `8002`)**:
   - Lightweight Node.js `http` + `ws` (`WebSocketServer`) server powered by `@google/genai`.
   - Vite proxies `/api/gemini/*` and `/ws/gemini-live` to `127.0.0.1:8002` while forwarding `/api/*` and `/health` to `127.0.0.1:8001`.
   - When `GEMINI_API_KEY` is unconfigured, requests return HTTP `503` cleanly and the frontend automatically falls back to the FastAPI deterministic `/api/v1/chat` and `pypdf` extraction endpoints.

---

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend UI & Styling** | React `19.2`, TypeScript `~6.0`, Vite `8.3`, Tailwind CSS `4.3`, Lucide React |
| **Data Viz & 3D Graphics** | Recharts `3.10`, Three.js `0.186` |
| **Cloud Auth & Maps (Optional)** | Firebase `13.4` (Auth + Firestore), `@vis.gl/react-google-maps` `1.10` |
| **Primary Backend** | Python `3.12`, FastAPI `>=0.110`, Uvicorn, Pydantic v2, SQLAlchemy `>=2.0` |
| **Database** | SQLite (default local WAL mode) / PostgreSQL-compatible via `DATABASE_URL` |
| **Document Parsing & PDF** | `pypdf`, `Pillow`, `ReportLab` |
| **Security & Authentication** | `python-jose` (HS256 JWT), `passlib` + `bcrypt==4.0.1`, WebAuthn P-256, Firestore Security Rules v2 |
| **AI SDKs (Optional)** | `google-genai` (Python), `@google/genai` (Node.js sidecar) |
| **Testing & Linting** | `pytest`, `httpx`, `oxlint`, `eslint` (`@firebase/eslint-plugin-security-rules`), `node --test` |

---

## System Architecture Diagram

```mermaid
flowchart TB
    User["Patient or Clinician Browser"] --> FE["React 19 + TypeScript SPA (Vite Port 3000)"]

    subgraph ProxyLayer["Vite Development Proxy"]
        FE -->|"REST /api and /health"| API["FastAPI Backend (Uvicorn Port 8001)"]
        FE -->|"REST /api/gemini and WS /ws/gemini-live"| Sidecar["Node Gemini Sidecar (Port 8002)"]
        FE -.->|"Optional Cloud Auth & Profile Sync"| Firebase["Firebase Auth and Firestore"]
        FE -.->|"Optional Clinic Locator"| GMaps["Google Maps Platform Places API"]
    end

    subgraph FastAPIServices["FastAPI Domain Layer"]
        API --> AuthSvc["Auth + RBAC + WebAuthn Service"]
        API --> ExtractSvc["Extraction & Authenticity Gate (pypdf / Pillow)"]
        API --> ClassEngine["Deterministic Classification Engine (Decimal v1.0.0)"]
        API --> AuditSvc["TrustTrace, Quality Radar & Comparability"]
        API --> CareSvc["VisitReady, Exports (ReportLab) & Knowledge Chat"]
    end

    FastAPIServices --> DB[("SQLite WAL / PostgreSQL Database (13 Tables)")]
    ExtractSvc --> FileStore["Local Upload Vault (backend/uploads)"]
    CareSvc --> KB["Curated Knowledge Base (19 Entries JSON)"]
    Sidecar -.->|"Optional (Requires GEMINI_API_KEY)"| GeminiAPI["Google Gemini API"]
    API -.->|"Optional (Requires GEMINI_API_KEY)"| GeminiAPI
```

---

## Application Workflow Diagram

```mermaid
flowchart LR
    A["Sign In (JWT, WebAuthn Passkey, or Google Cloud Sync)"] --> B["Upload Lab Report (PDF, JPG, PNG up to 15 MB)"]
    B --> C["Authenticity Gate & SHA-256 Fingerprint"]
    C -->|"Non-medical or Invalid"| D["Reject Before Admission (JSON 400/422)"]
    C -->|"Valid Medical Report"| E["Extract Parameters & Spatial Bounding Boxes"]
    E --> F["Quality Radar Scoring"]
    E --> G["OCR Verification Workspace (Side-by-Side Audit)"]
    G --> H["Patient Confirms or Corrects Values"]
    H --> I["Deterministic Classification Against Printed Range"]
    I --> J["Verified Results + TrustTrace Provenance"]
    J --> K["Timeline, 3D Organ Atlas & Cross-Lab Comparison"]
    J --> L["VisitReady Brief, Ask LabLens Chat & PDF Exports"]
```

---

## Complete Project Folder Structure

```text
LabLens AI/
├── .env.example                                 # Sample environment configuration template
├── .gitignore                                   # Excludes secrets, dependencies, DBs, and build caches
├── eslint.config.mjs                            # Security rules linter config for firestore.rules
├── firebase-applet-config.example.json          # Placeholder Firebase Web App config template
├── firebase-blueprint.json                      # Firestore entity & schema blueprint
├── firestore.rules                              # Deny-by-default Firebase Security Rules v2
├── firestore.rules.test.ts                      # Unit tests validating Firestore Security Rules
├── package.json                                 # Root monorepo scripts (dev, build, lint, start)
├── start-dev.mjs                                # Cross-platform launcher (FastAPI + Gemini Sidecar + Vite)
├── README.md                                    # Project documentation
├── screenshots/                                 # Real UI screenshots captured from live app
│   ├── anatomy-3d.png
│   ├── ask-lablens.png
│   ├── dashboard.png
│   ├── health-timeline.png
│   ├── login-screen.png
│   ├── ocr-verification.png
│   ├── report-comparison.png
│   ├── report-upload.png
│   ├── results.png
│   ├── trusttrace-modal.png
│   └── visit-ready.png
├── server/
│   └── geminiServer.mjs                         # Node HTTP/WS sidecar for Gemini Chat, Live Voice & Maps
├── backend/
│   ├── pytest.ini                               # Pytest discovery and pythonpath config
│   ├── requirements.txt                         # Python backend dependencies
│   ├── knowledge_base/
│   │   └── entries.json                         # 19 reviewed medical biomarker definitions & citations
│   ├── tests/                                   # Pytest suite (36 backend & safety tests)
│   │   ├── test_alert_rules.py
│   │   ├── test_chatbot.py
│   │   ├── test_classification.py
│   │   ├── test_health_goals_and_extraction.py
│   │   ├── test_medical_safety.py
│   │   ├── test_radar_comparison.py
│   │   ├── test_rbac_security.py
│   │   └── test_webauthn_and_consolidated_pdf.py
│   └── app/
│       ├── main.py                              # FastAPI app factory, lifespan DB seeding, routers
│       ├── core/                                # Config, SQLAlchemy engine, JWT/bcrypt security
│       ├── models/                              # SQLAlchemy ORM models (13 tables)
│       ├── schemas/                             # Pydantic v2 request/response schemas
│       ├── api/                                 # 15 FastAPI router modules
│       └── services/                            # Auth, extraction, classification, explanations, chat, PDF
└── frontend/
    ├── .oxlintrc.json                           # Oxlint configuration
    ├── index.html                               # Vite HTML shell
    ├── package.json                             # Frontend scripts and dependencies
    ├── postcss.config.js                        # PostCSS + Tailwind CSS config
    ├── tsconfig.json                            # Project TypeScript references
    ├── tsconfig.app.json                        # Browser app TypeScript config
    ├── tsconfig.node.json                       # Vite/Node tooling TypeScript config
    ├── vite.config.ts                           # Vite dev server and proxy routing
    └── src/
        ├── App.tsx                              # Root state, auth orchestration, navigation
        ├── main.tsx                             # React 19 entry point
        ├── index.css                            # Tailwind v4 design tokens & print rules
        ├── assets/lablens_logo.png              # Brand mark
        ├── types/index.ts                       # Shared TypeScript interfaces
        ├── lib/                                 # REST client, Firebase wrapper, offline decoder
        ├── components/                          # Sidebar, floating ChatAssistant, DNA background
        ├── utils/                               # Trend math, comparability, alerts, .ics & test files
        └── features/                            # Modular clinical views (dashboard, verification, 3D, etc.)
```

---

## Installation Prerequisites

Ensure the following tools are installed locally before setting up **LabLens AI**:

- **Node.js**: `v20+` (includes `npm`)
- **Python**: `3.11` or `3.12` (tested on Python `3.12.10` with `pip`)
- **Git**: For cloning and version control
- **Optional External Keys**:
  - `GEMINI_API_KEY` from Google AI Studio (for Gemini LLM chat enrichment, Live Voice Companion, Maps grounding, and multimodal scan OCR fallback)
  - `VITE_GOOGLE_MAPS_API_KEY` from Google Cloud Console (for interactive Places API map rendering in **Nearby Doctors**)
  - Firebase Web Project configuration (for optional Google Sign-In and Firestore cloud sync)

---

## Step-by-Step Installation Instructions

### 1. Clone the Repository

```bash
git clone https://github.com/daksh-mehra-12/LabLens-AI.git
cd LabLens-AI
```

### 2. Configure Environment Files

```bash
# Copy root environment template (Windows PowerShell: Copy-Item .env.example .env)
cp .env.example .env
```

Edit `.env` to set a strong `SECRET_KEY` and any optional API keys you have (`GEMINI_API_KEY`, `VITE_GOOGLE_MAPS_API_KEY`, `VITE_FIREBASE_*`). You can also optionally create `frontend/.env` for Vite client variables or copy `firebase-applet-config.example.json` to `firebase-applet-config.json` if enabling Firebase.

> **Note:** LabLens AI starts and functions cleanly **without** external API keys using local SQLite authentication, seeded sample reports, deterministic `pypdf` extraction, and vetted backend Q&A templates.

### 3. Install Root & Frontend Node Dependencies

```bash
npm install
npm --prefix frontend install
```

### 4. Set Up Python Virtual Environment & Backend Dependencies

**Windows (PowerShell):**

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
cd ..
```

**macOS / Linux:**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cd ..
```

### 5. Run the Complete Application Together

From the project root:

```bash
npm run dev
```

`start-dev.mjs` automatically starts all three services:
- **Vite Frontend**: `http://localhost:3000`
- **FastAPI Backend**: `http://127.0.0.1:8001` (Swagger docs at `http://localhost:8001/docs` when `DEBUG=true`)
- **Gemini AI Sidecar**: `http://127.0.0.1:8002`

### Seeded Demo Accounts (Created Automatically on First Run)

| Role | Email | Password |
| :--- | :--- | :--- |
| **Patient** | `patient@lablens.com` | `patient123` |
| **Doctor** | `doctor@lablens.com` | `doctor123` |
| **Admin** | `admin@lablens.com` | `admin123` |

---

## Frontend Setup and Execution Commands

```bash
# Install frontend packages
npm --prefix frontend install

# Run Vite development server (http://localhost:3000)
npm --prefix frontend run dev

# Type-check & build production bundle into frontend/dist/
npm --prefix frontend run build

# Run Oxlint static checks
npm --prefix frontend run lint

# Preview production build
npm --prefix frontend run preview

# Run standalone Node ESM tests (Firestore rules, alert rules, predictive trends, Firebase payloads)
node --test firestore.rules.test.ts frontend/src/utils/firebasePayloads.test.ts frontend/src/utils/healthAlerts.test.ts frontend/src/utils/predictiveTrend.test.ts
```

---

## Backend Setup and Execution Commands

```bash
# Install Python dependencies inside backend virtual environment
pip install -r backend/requirements.txt

# Run FastAPI Uvicorn server manually from backend/
cd backend
uvicorn app.main:app --host 127.0.0.1 --port 8001 --reload

# Run full Pytest suite (36 tests across RBAC, classification, extraction, WebAuthn, PDF & safety)
cd backend
python -m pytest -v

# Run Gemini AI Node sidecar manually from root
node server/geminiServer.mjs
```

---

## Environment Variable Documentation

All template variables are documented in [`.env.example`](.env.example):

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `PROJECT_NAME` | No | `LabLens` | FastAPI application title |
| `ENVIRONMENT` | No | `development` | Runtime environment identifier |
| `DEBUG` | No | `true` | Enables `/docs` & `/openapi.json` Swagger UI and SQL echo |
| `API_V1_STR` | No | `/api/v1` | REST API base prefix |
| `SECRET_KEY` | **Prod** | Local dev fallback | Signing secret for HS256 JWT tokens |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | No | `10080` | JWT validity duration (7 days by default) |
| `DATABASE_URL` | No | `sqlite:///./backend/lablens.db` | SQLAlchemy connection URI (SQLite or PostgreSQL) |
| `STORAGE_DIR` | No | `./backend/uploads` | Local encrypted-by-path storage directory for uploaded scans |
| `MAX_UPLOAD_SIZE_BYTES` | No | `15728640` | Maximum allowed upload size (`15 MB`) |
| `GEMINI_API_KEY` | Optional | Empty | Google Gemini API key for Python SDK & Node sidecar |
| `GEMINI_MODEL` | No | `gemini-2.5-flash` | Default Python backend Gemini model |
| `GEMINI_ENABLED` | No | `true` | Toggles Python Gemini enrichment |
| `USE_LOCAL_LLM_FALLBACK` | No | `true` | Enables deterministic templated responses when Gemini is unavailable |
| `GEMINI_SERVER_PORT` | No | `8002` | Port bound by `server/geminiServer.mjs` |
| `VITE_GOOGLE_MAPS_API_KEY` | Optional | Empty | Google Maps Platform JS API key for Nearby Doctors |
| `VITE_FIREBASE_API_KEY` | Optional | Empty | Firebase Web API key (alternative to `firebase-applet-config.json`) |
| `VITE_FIREBASE_AUTH_DOMAIN` | Optional | Empty | Firebase Auth domain |
| `VITE_FIREBASE_PROJECT_ID` | Optional | Empty | Firebase project ID |
| `VITE_FIREBASE_STORAGE_BUCKET` | Optional | Empty | Firebase storage bucket |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Optional | Empty | Firebase Cloud Messaging sender ID |
| `VITE_FIREBASE_APP_ID` | Optional | Empty | Firebase Web App ID |
| `VITE_FIREBASE_FIRESTORE_DATABASE_ID` | Optional | `(default)` | Target Firestore database ID |

---

## API Documentation

### Primary FastAPI REST Endpoints (`/api/v1` + Health/Upload Aliases)

#### Health & Authentication (`/api/v1/auth`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health`, `/api/v1/health` | Service health check and safety doctrine summary |
| `POST` | `/api/v1/auth/register` | Create patient/user account (`201 Created`) |
| `POST` | `/api/v1/auth/login` | OAuth2 form login returning Bearer JWT |
| `POST` | `/api/v1/auth/login-json` | JSON email/password login returning Bearer JWT |
| `GET` | `/api/v1/auth/me` | Retrieve authenticated user profile |
| `POST` | `/api/v1/auth/firebase` | Exchange verified Firebase ID token for backend JWT (`POST`) |
| `POST` | `/api/v1/auth/forgot-password` | Process password recovery request without disclosing tokens publicly |
| `POST` | `/api/v1/auth/reset-password` | Complete password reset using valid token |
| `GET` | `/api/v1/auth/webauthn/credentials` | List user's registered WebAuthn passkeys |
| `POST` | `/api/v1/auth/webauthn/register/options` | Begin WebAuthn passkey registration challenge |
| `POST` | `/api/v1/auth/webauthn/register/verify` | Verify and persist WebAuthn credential (`201 Created`) |
| `DELETE` | `/api/v1/auth/webauthn/credentials/{cred_id}` | Remove registered passkey |
| `POST` | `/api/v1/auth/webauthn/login/options` | Generate WebAuthn assertion challenge |
| `POST` | `/api/v1/auth/webauthn/login/verify` | Verify WebAuthn assertion and issue JWT |

#### Reports, Parameters & Audit (`/api/v1/reports`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/v1/reports/sample-pdf` | Download built-in sample pathology report PDF |
| `POST` | `/api/v1/reports/upload`, `/api/upload`, `/api/v1/upload` | Upload & validate medical report (`PDF`, `JPG`, `JPEG`, `PNG`) and extract analytes |
| `GET` | `/api/v1/reports` | List reports accessible to the authenticated user |
| `GET` | `/api/v1/reports/{report_id}` | Fetch single report details and extracted parameters |
| `GET` | `/api/v1/reports/{report_id}/file` | Stream original uploaded document for preview |
| `GET` | `/api/v1/reports/{report_id}/export-csv` | Export report parameters as CSV |
| `DELETE` | `/api/v1/reports/{report_id}` | Permanently delete report and stored file (`204 No Content`) |
| `PATCH` | `/api/v1/reports/{report_id}/parameters/{parameter_id}` | Update OCR-extracted value/unit/range and log audit correction |
| `POST` | `/api/v1/reports/{report_id}/parameters/{parameter_id}/verify` | Mark extracted parameter as user-verified |

#### Classification, Quality, TrustTrace, VisitReady & Sharing
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/v1/classification/classify-single` | Deterministically classify a single biomarker reading |
| `GET` | `/api/v1/classification/reports/{report_id}/parameters/{parameter_id}/explanation` | Retrieve vetted patient-friendly educational explanation + source citations |
| `GET` | `/api/v1/reports/{report_id}/quality-radar` | Compute/fetch extraction confidence & missing-field readability report |
| `GET` | `/api/v1/reports/{report_id}/parameters/{parameter_id}/trust-trace` | Retrieve full SHA-256 document hash, OCR box & edit provenance |
| `GET` | `/api/v1/reports/{report_id}/visit-ready` | Generate structured doctor consultation brief & questions |
| `POST` | `/api/v1/reports/{report_id}/visit-ready/with-context` | Refresh VisitReady brief using patient symptoms & fasting context |
| `GET` | `/api/v1/reports/{report_id}/export-pdf` | Generate downloadable ReportLab Doctor Summary PDF |
| `POST` | `/api/v1/reports/{report_id}/shares` | Consent-based sharing of report with a clinician |
| `POST` | `/api/v1/reports/{report_id}/shares/revoke/{share_id}` | Revoke doctor access grant immediately |
| `GET` | `/api/v1/reports/{report_id}/shares` | List active and revoked report share grants |

#### Comparison, Patient Portfolio, Knowledge, Nearby & Chat
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/v1/comparison/evaluate` | Evaluate cross-lab compatibility for an analyte pair |
| `GET` | `/api/v1/comparison/historical-trends` | Fetch historical trend series for a canonical analyte |
| `GET` | `/api/v1/comparison/all-trends` | Fetch all longitudinal analyte series across patient reports |
| `GET` | `/api/v1/comparison/compare-reports` | Compare two archived reports side-by-side with deltas |
| `GET` / `PUT` | `/api/v1/patient/profile` | Get or update primary patient demographics, allergies & history |
| `GET` | `/api/v1/patient/dashboard-summary` | Aggregate dashboard KPIs and parameter summaries |
| `GET` / `POST` / `DELETE` | `/api/v1/patient/family`, `/family/{member_id}` | Manage linked family member profiles |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/v1/patient/reminders`, `/reminders/{reminder_id}` | Manage follow-up test & medication refill reminders |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/v1/patient/goals`, `/goals/{goal_id}` | Manage target biomarker thresholds |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/v1/patient/alert-rules`, `/alert-rules/{rule_id}` | Manage custom sustained-deviation alert rules |
| `GET` | `/api/v1/patient/export-portfolio-pdf` | Download consolidated patient health & history PDF |
| `GET` | `/api/v1/patient/export-summary-pdf` | Download timeframe-filtered consolidated lab summary PDF |
| `GET` | `/api/v1/patient/export-csv` | Export full patient report portfolio as CSV |
| `POST` | `/api/v1/chat` | Safety-guarded multilingual educational Q&A endpoint |
| `GET` | `/api/v1/knowledge/tests`, `/search`, `/sources` | Query curated medical biomarker knowledge base (`19` entries) |
| `GET` | `/api/v1/nearby/specialties`, `/reverse-geocode`, `/detect-location`, `/search` | Specialty mapping, IP/coordinate helpers & clinic discovery |
| `GET` | `/api/v1/admin/metrics` | Admin-only platform aggregate telemetry (excludes clinical report content) |

### Gemini AI Sidecar Endpoints (`server/geminiServer.mjs`, Port `8002`)
| Protocol / Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/gemini/health` | Reports Gemini sidecar availability & configuration status |
| `POST` | `/api/gemini/chat` | Multilingual AI comprehension with optional Google Search grounding (`503` if key absent) |
| `POST` | `/api/gemini/maps-grounding` | Gemini Google Maps grounded healthcare facility search |
| `POST` | `/api/gemini/extract-report` | Multimodal vision extraction fallback for scanned lab images/PDFs |
| `WS` | `/ws/gemini-live` | Bi-directional live audio/voice session bridge (`gemini-2.5-flash-native-audio-preview-12-2025`) |

---

## Database Information

LabLens AI uses **SQLAlchemy 2.0** ORM (`backend/app/models/models.py`) connected by default to local **SQLite** (`backend/lablens.db`) with `PRAGMA journal_mode=WAL`, `PRAGMA synchronous=NORMAL`, and `PRAGMA foreign_keys=ON` enabled in `backend/app/core/database.py`. Switching `DATABASE_URL` in `.env` allows PostgreSQL or other SQLAlchemy-compatible backends.

### Schema Tables (13 Tables)

1. **`users`**: Core authentication credentials (`id`, `email`, `hashed_password`, `full_name`, `role`, `is_active`, timestamps).
2. **`patient_health_profiles`**: Demographics (`date_of_birth`, `gender`, `blood_group`, `height_cm`, `weight_kg`), allergies, chronic conditions, medications, clinic visit notes, emergency contact, privacy consent & `retention_days`.
3. **`family_members`**: Managed secondary family profiles (`relationship_type`, demographics, allergies, chronic conditions).
4. **`health_reminders`**: Scheduled follow-up tests and supplement/medication reminders (`due_date`, `reminder_type`, `is_completed`).
5. **`health_goals`**: User-defined target reference ranges per `canonical_code` (`target_low`, `target_high`, `target_date`).
6. **`reports`**: Uploaded document metadata (`file_name`, `file_path`, `mime_type`, `file_hash`, `lab_name`, `report_date`, `privacy_mode`, `status`, optional `family_member_id`).
7. **`report_parameters`**: Extracted lab analytes (`raw_line`, `test_name`, `canonical_code`, `value_raw`, `value_numeric`, `unit`, `ref_range_raw`, `ref_low`, `ref_high`, `ocr_confidence`, `bounding_box`, `verification_status`, `classification_status`, `classification_reason`, `rule_engine_version`).
8. **`parameter_corrections`**: Immutable audit trail of user OCR edits (`field_changed`, `old_value`, `new_value`, `corrected_by_id`, timestamp).
9. **`report_shares`**: Consent grants linking a report to a clinician (`doctor_id`, `expires_at`, `is_revoked`).
10. **`quality_radar_evaluations`**: Automated scan/parse quality score (`readability_score`, `status`, JSON `findings`).
11. **`audit_logs`**: Security/action ledger (`actor_id`, `action`, `target_type`, `target_id`, `details`).
12. **`webauthn_credentials`**: FIDO2/Passkey P-256 public keys (`credential_id`, `public_key_spki`, `sign_count`, transports, challenge tracking).
13. **`health_alert_rules`**: Custom multi-report deviation alerts (`canonical_code`, `min_threshold`, `max_threshold`, `consecutive_reports_required`, `is_active`).

Additionally, `firestore.rules` and `firebase-blueprint.json` define patient-owned Firestore synchronization documents (`UserProfile`, `BaselineAlertAck`, `SavedComparison`) secured behind strict default-deny rules requiring authenticated UID ownership and verified email status.

---

## AI/ML Implementation Details

### 1. Strict Separation Between Deterministic Rules and Generative AI
LabLens AI deliberately avoids letting an LLM decide whether a test result is high, low, or normal:
- **Deterministic Classification (`backend/app/services/classification/engine.py`)**: All classification (`In Range`, `Below Range`, `Above Range`, `Needs Verification`, `Unable to Classify`) is computed exclusively using Python `Decimal` arithmetic (`parse_range_string()` supporting closed ranges, `<` / `<=` / `up to`, `>` / `>=` / `at least`, plus qualitative keyword matching). Missing values or unverified reference bounds never get guessed.
- **Safety Validator & Fail-Closed Guardrails (`explanations/service.py`, `chat/service.py`)**: Automated regex output validators reject diagnostic phrases (*"you have anemia"*), prescription directives, disease probability percentages, or unapproved external citations, substituting vetted fallback educational copy instead.

### 2. Optional Generative AI & Multimodal Capabilities
- **Python Backend (`backend/app/services/chat/service.py`)**: Uses `google-genai` (`GEMINI_MODEL=gemini-2.5-flash`) when `GEMINI_API_KEY` is provided, falling back transparently to `USE_LOCAL_LLM_FALLBACK=true` structured explanations in English, Hindi, and Hinglish when offline or unconfigured.
- **Node Gemini Sidecar (`server/geminiServer.mjs`)**: Uses `@google/genai` with transient error fallback across `gemini-2.5-flash` → `gemini-2.5-flash-lite` for chat/extraction/Maps grounding and `gemini-2.5-flash-native-audio-preview-12-2025` over WebSocket for Live Voice Companion, protected by strict origin validation, `X-Sidecar-Secret` internal extraction auth, payload limits, and per-IP rate limiting.

### 3. Documented External Credential Limitations
In local clones without paid/external API keys configured:
- **Gemini AI Sidecar**: Without `GEMINI_API_KEY`, `/api/gemini/chat`, `/api/gemini/extract-report`, `/api/gemini/maps-grounding`, and `/ws/gemini-live` report unconfigured/503 status; the frontend automatically routes chat through the working FastAPI `/api/v1/chat` fallback and extraction through `pypdf` + deterministic parser.
- **Google Maps Nearby Clinics**: Without `VITE_GOOGLE_MAPS_API_KEY`, **Nearby Doctors** displays a clear configuration notice instead of an interactive Google Map, while `/api/v1/nearby/specialties` and backend metadata helpers remain operational.
- **Firebase Cloud Sync**: Without `VITE_FIREBASE_*` or local `firebase-applet-config.json`, authentication seamlessly runs against local FastAPI JWT + SQLite (`patient@lablens.com`).

---

## Verification & Test Results

Verified locally after final edits in this repository state:

- **Backend Pytest Suite**: `python -m pytest -v` (in `backend/`) — **36 passed** covering alert rules, chatbot safety & multilingual responses, deterministic boundary classification, health goals CRUD & hardened PDF extraction, medical safety validators, quality radar & comparability gates, RBAC security & upload validation, and WebAuthn + consolidated timeframe PDF generation.
- **Frontend TypeScript & Production Build**: `npm --prefix frontend run build` (`tsc -b && vite build`) — **passed** cleanly (`dist/` bundle generated).
- **Frontend Linter**: `npm --prefix frontend run lint` (`oxlint`) — **0 errors**, 28 pre-existing React hook/escape warnings across 59 files.
- **Firestore Security Rules ESLint**: `npx eslint firestore.rules` — **0 errors**.
- **Standalone Node ESM Unit Tests**: `node --test firestore.rules.test.ts frontend/src/utils/firebasePayloads.test.ts frontend/src/utils/healthAlerts.test.ts frontend/src/utils/predictiveTrend.test.ts` — **18 passed, 0 failed**.
- **End-to-End API & Browser Verification**: Authenticated against live Vite (`3000`) + FastAPI (`8001`) + Gemini sidecar (`8002`), verified HTTP `200` across reports, Quality Radar, VisitReady, TrustTrace, patient profile/goals/reminders/family, trends, knowledge base, fallback chat, and ReportLab PDF export, and inspected 11 live screenshots with zero runtime page errors.

*(Note: 7 remaining browser-module utility test files under `frontend/src/utils/*.test.ts` use extensionless ESM imports intended for bundled/loader test execution rather than raw `node --test`.)*

---

## Error Handling and Troubleshooting

- **Backend Global JSON Error Normalization**: `backend/app/main.py` wraps `HTTPException`, `RequestValidationError` (`422`), and unhandled `Exception` (`500`) into consistent JSON payloads (`detail`, `error_code`) so file-upload failures and validation errors never emit raw HTML error pages.
- **`PIL` / `Pillow` Import Error on Startup**: Ensure `pip install -r backend/requirements.txt` was run inside `backend/.venv` so `pillow>=10.0.0`, `pypdf`, and `reportlab` are present (`start-dev.mjs` validates core Python imports before starting Uvicorn).
- **SQLite Lock or Port `8001`/`8002`/`3000` Already in Use**: Stop any orphaned Node/Uvicorn processes before restarting `npm run dev`.
- **Chat Returns `503` in Browser Network Tab**: Expected when `GEMINI_API_KEY` is unset; the UI automatically falls back to `/api/v1/chat` and continues answering in English, Hindi, or Hinglish.
- **Google Maps Panel Shows Key Configuration Prompt**: Add a valid `VITE_GOOGLE_MAPS_API_KEY` (with Places API New enabled) to `frontend/.env` and restart Vite.

---

## Deployment Considerations

When preparing **LabLens AI** for future production deployment:

1. **Secrets & Keys**: Replace `SECRET_KEY` with a cryptographically random value, set `DEBUG=false` and `ENVIRONMENT=production`, and inject `GEMINI_API_KEY` and `VITE_GOOGLE_MAPS_API_KEY` via your host's secret manager (never commit `.env` or `firebase-applet-config.json`).
2. **Database Migration**: Configure `DATABASE_URL` to point to a managed **PostgreSQL** instance rather than local ephemeral SQLite storage, and mount persistent object/disk storage for `STORAGE_DIR`.
3. **CORS & Reverse Proxy**: Restrict `BACKEND_CORS_ORIGINS` in `backend/app/core/config.py` (or via environment configuration) to your deployed frontend origin and route `/api/*` and `/ws/gemini-live` behind HTTPS/WSS.
4. **Frontend Build**: Serve the static bundle produced by `npm --prefix frontend run build` (`frontend/dist/`).

---

## Future Improvements

- Direct DICOM/HL7 FHIR bundle ingestion alongside PDF/image lab uploads
- Dedicated PostgreSQL Alembic migration scripts for multi-instance cloud rollouts
- Automated multi-page OCR batch queue with background worker support
- Clinician portal view for reviewing consented `ReportShare` links and longitudinal diffs
- Packaged test runner script in `frontend/package.json` (e.g., Vitest) executing all utility `.test.ts` suites automatically in CI

---

## Contribution Guidelines

Contributions that preserve **LabLens AI's core clinical safety rule** (*deterministic rules classify, never LLMs*) are welcome:

1. Fork the repository and create a feature branch (`git checkout -b feature/your-feature`).
2. Never commit `.env`, `firebase-applet-config.json`, `*.db`, API keys, or real patient reports.
3. Verify changes with:
   - `npm --prefix frontend run build` and `npm --prefix frontend run lint`
   - `cd backend && python -m pytest -v`
   - `npx eslint firestore.rules`
4. Open a pull request describing what changed, test output observed, and any new environment variables required.

---

## Author Information

**Daksh Mehra**
- **GitHub**: [@daksh-mehra-12](https://github.com/daksh-mehra-12)
- **Repository**: [https://github.com/daksh-mehra-12/LabLens-AI](https://github.com/daksh-mehra-12/LabLens-AI)
