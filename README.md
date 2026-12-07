# ATHENA — AI Knowledge Intelligence Platform

Hybrid Graph-RAG platform for multi-document analysis, pgvector semantic search, interactive 3D knowledge graphs, OCR ingestion, and customizable reasoning modes.

## Architecture

- **Frontend:** React 19 + Vite + React Three Fiber + Chart.js (served via Nginx in production).
- **Backend:** FastAPI + SentenceTransformers (`all-MiniLM-L6-v2`) + NetworkX + Tesseract / Vision OCR.
- **Database & Storage:** Supabase (PostgreSQL + `pgvector` + Storage bucket `athena-documents` + Auth).
- **Cache & Rate Limiting:** Redis (optional in dev; wired automatically in Docker Compose).

## Prerequisites

- Node.js 22+ and Python 3.12+ (or Docker & Docker Compose)
- A Supabase project
- Gemini and/or OpenAI API key

## 1. Supabase Setup

1. Run [Backend/supabase_schema.sql](Backend/supabase_schema.sql) in the Supabase SQL Editor for a fresh project.
2. If upgrading an existing database, run [Backend/migrations/008_pre_deployment_hardening.sql](Backend/migrations/008_pre_deployment_hardening.sql) (and `006_file_management_system.sql` if not yet applied).

## 2. Environment Configuration

- **Frontend (`.env`):** Copy `.env.example` to `.env` and set public `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_API_BASE_URL` (leave `VITE_API_BASE_URL` empty when reverse-proxied behind Nginx). Never place `SUPABASE_SERVICE_ROLE_KEY` in `.env`.
- **Backend (`Backend/.env`):** Copy `Backend/.env.example` to `Backend/.env` and configure `ENVIRONMENT`, `CORS_ORIGINS`, `SUPABASE_*`, `GEMINI_API_KEY` / `OPENAI_API_KEY`, and optional `REDIS_URL`.

## 3. Local Development

```bash
# Backend
cd Backend
uvicorn main:app --reload --port 8000

# Frontend (new terminal at repo root)
npm install
npm run dev
```

## 4. Production Deployment (Docker Compose)

```bash
docker compose up -d --build
```

This starts:
- `redis` (`redis:7-alpine`) for distributed rate limiting and response caching
- `backend` (`Backend/Dockerfile` — FastAPI with `tesseract-ocr`, `poppler-utils`, pre-baked `all-MiniLM-L6-v2`, healthcheck at `/healthz`)
- `frontend` (`Frontend/Dockerfile` — Nginx serving `dist/` on port `80` and proxying `/api/` to `backend:8000`)

Build each image individually:
```bash
# Backend
docker build -t athena-backend ./Backend

# Frontend (repo root context required for package.json, index.html, and vite.config.js)
docker build -f Frontend/Dockerfile -t athena-frontend .
```

> **Scaling note:** Keep `--workers 1` on `backend` (default in `Backend/Dockerfile`) until `GuestSandbox` ephemeral document storage is externalized from process memory.

## 5. Cloud Run Deployment (Option 1: Same-Origin Nginx Proxy)

In this setup, the browser only talks to the **Frontend** URL. The Frontend Nginx container injects public runtime config (`/env-config.js`) on startup and reverse-proxies all `/api/*` requests (including SSE streams) to the **Backend** Cloud Run service via `BACKEND_URL`.

1. **Deploy Backend (`Backend/Dockerfile`)** first and note its service URL (e.g. `https://<backend-service>.run.app`):
   - Set runtime environment variables: `ENVIRONMENT=production`, `TRUST_PROXY_HEADERS=true`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY` and/or `OPENAI_API_KEY`, and optional `REDIS_URL`.
2. **Deploy Frontend (`Frontend/Dockerfile` with repo root build context)**:
   - Set runtime environment variables in Cloud Run (**Variables & Secrets**):
     - `BACKEND_URL=https://<backend-service>.run.app` (trailing slashes are stripped automatically)
     - `VITE_SUPABASE_URL=https://<your-project>.supabase.co`
     - `VITE_SUPABASE_ANON_KEY=<your-anon-key>`
     - Leave `VITE_API_BASE_URL` unset/empty so all browser `/api/...` calls go same-origin through Nginx to `BACKEND_URL`.
3. **Update CORS & Supabase Redirect URLs** once the Frontend URL is assigned:
   - Set `CORS_ORIGINS=https://<frontend-service>.run.app` on the Backend service.
   - Add `https://<frontend-service>.run.app/**` (including `/reset-password`) to **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs**.
