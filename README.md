# ATHENA — AI Knowledge Intelligence Platform

![React](https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646cff?style=flat-square&logo=vite&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.109%2B-009688?style=flat-square&logo=fastapi&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-pgvector%20%2B%20Auth-3ecf8e?style=flat-square&logo=supabase&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Multi--Container-2496ed?style=flat-square&logo=docker&logoColor=white)
![Cloud Run](https://img.shields.io/badge/Google%20Cloud%20Run-Ready-4285f4?style=flat-square&logo=googlecloud&logoColor=white)

**ATHENA** is a full-stack, multi-tenant **Hybrid Graph-RAG** knowledge intelligence platform. It combines dense vector search (`pgvector`), in-memory knowledge graphs (`NetworkX`), multimodal OCR ingestion (`Tesseract` + Vision API), interactive data and graph visualizations, and 20 specialized reasoning modes behind a React 19 + FastAPI architecture.

---

## Table of Contents

- [Key Features](#key-features)
- [Architecture](#architecture)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [1. Supabase Setup](#1-supabase-setup)
- [2. Environment Configuration](#2-environment-configuration)
- [3. Local Development](#3-local-development)
- [4. Docker Compose Deployment](#4-docker-compose-deployment)
- [5. Google Cloud Run Deployment (Option 1: Same-Origin Nginx Proxy)](#5-google-cloud-run-deployment-option-1-same-origin-nginx-proxy)
- [6. Vercel Deployment (Frontend)](#6-vercel-deployment-frontend)
- [API Overview](#api-overview)

---

## Key Features

- **Hybrid Graph-RAG & Grounded Citations:** Combines `all-MiniLM-L6-v2` semantic chunk retrieval in Supabase `pgvector` with NetworkX entity/relationship graph traversal, contradiction and confidence scoring, `@document` targeting, and strict `[Document: <filename>, Page <n>]` citations.
- **20 Reasoning Modes & Custom Personas:** Switch reasoning behavior on the fly across `analyst`, `architect`, `brainstorm`, `brief`, `case-analysis`, `code-review`, `compact`, `compliance`, `critique`, `debug`, `detailed`, `docs`, `executive`, `explainer`, `narrative`, `quick`, `quiz`, `research`, `strategy`, and `study-notes`, alongside custom persona profiles and response customization (tone, verbosity, language, formatting).
- **Multimodal Document & OCR Ingestion:** Supports `pdf`, `docx`, `doc`, `txt`, `md`, `csv`, `tsv`, `xlsx`, `xls`, `json`, `html`, `png`, `jpg`, `jpeg`, `webp`, `tiff`, and `bmp` (up to **50 MB/file** and **1.0 GB/user** quota) with magic-byte validation, ZIP-bomb guards, SHA-256 deduplication, and automatic Tesseract / Vision API OCR fallback.
- **Interactive Knowledge Graph & Data Visualizer:** Explore extracted concepts with `Cytoscape` (`fcose` layout), `ReactFlow`, automated `Chart.js` visualizations extracted from answers, and 3D WebGL particle backdrops (`React Three Fiber` + `Three.js`).
- **Multi-Tenant Workspaces, Temporary Chat & Guest Sandbox:** Project-isolated documents, chats, and graphs backed by Supabase Auth + RLS, ephemeral **Temporary Chat** mode, and a zero-signup **Guest Sandbox** (`/try`, up to `5` docs, `10` questions, `30`-minute TTL, with seamless guest-to-user migration on signup).
- **Production Hardening & Telemetry:** Prompt-injection guardrails, `SlowAPI` rate limiting, optional Redis response caching, runtime telemetry/ratings (`/api/performance`), and a zero-dependency `/healthz` liveness probe.

---

## Architecture

```mermaid
flowchart LR
    Browser["Browser SPA (React 19 + Vite)"] --> Nginx["Frontend Container (Nginx + /env-config.js)"]
    Nginx -->|"/api/* reverse proxy (BACKEND_URL)"| API["Backend API (FastAPI + Uvicorn)"]
    Browser -->|"Supabase Auth & Session"| SupaAuth["Supabase Auth"]
    API -->|"Vector Search & Persistence"| SupaDB["Supabase PostgreSQL (pgvector + RLS)"]
    API -->|"Document Blobs"| SupaStorage["Supabase Storage (athena-documents)"]
    API -->|"Embeddings & Graph"| Compute["SentenceTransformers + NetworkX + OCR"]
    API -->|"Streaming Inference"| LLM["Gemini / OpenAI APIs"]
    API -.->|"Optional Cache & Rate Limits"| Redis["Redis 7"]
```

In containerized and Cloud Run deployments (**Option 1**), the browser communicates exclusively with the **Frontend** origin:
1. On container startup, [docker-entrypoint.sh](Frontend/docker-entrypoint.sh) writes public runtime config (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_BASE_URL=""`) to `/env-config.js` with `Cache-Control: no-store`.
2. Nginx serves the static Vite bundle and proxies all `/api/*` requests (including Server-Sent Events streams) to `BACKEND_URL`.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, Vite 8 (`@rolldown/plugin-babel` + React Compiler), React Router 7, `@supabase/supabase-js`, Cytoscape (`cytoscape-fcose`), ReactFlow, Chart.js, React Three Fiber / Three.js |
| **Backend** | Python 3.12+, FastAPI, Uvicorn, Pydantic v2, SlowAPI, `httpx`, `pypdf`, `python-docx`, Pillow, `pytesseract`, `pdf2image` |
| **AI / RAG / OCR** | `sentence-transformers` (`all-MiniLM-L6-v2` pre-baked offline in Docker), `networkx`, `google-genai`, `openai`, Tesseract OCR / Vision OCR |
| **Database & Storage** | Supabase (PostgreSQL + `pgvector` HNSW + Auth + Storage bucket `athena-documents`) |
| **Infrastructure** | Docker (`Frontend/Dockerfile`, `Backend/Dockerfile`), Docker Compose, Nginx 1.27 Alpine, Redis 7 Alpine, Google Cloud Run |

---

## Project Structure

```text
Athena/
├── Backend/
│   ├── Dockerfile               # FastAPI container (Tesseract, Poppler, pre-baked MiniLM model)
│   ├── .dockerignore
│   ├── .env.example             # Backend environment template
│   ├── config.py                # Pydantic settings & security/quota defaults
│   ├── main.py                  # FastAPI app, lifespan, security headers, CORS, /healthz
│   ├── requirements.txt
│   ├── middleware/              # SlowAPI rate limiting (memory or Redis)
│   ├── migrations/              # Database migration documentation (SQL files gitignored)
│   ├── routes/                  # Modular API routers (auth, projects, documents, chats, graph, reason, etc.)
│   ├── services/                # Vector search, NetworkX graph, ingestion, OCR, guardrails, LLM clients
│   └── system_prompt/           # Base preamble, response format spec, and 20 reasoning mode prompts
├── Frontend/
│   ├── Dockerfile               # Multi-stage Node 22 build + Nginx 1.27 runtime
│   ├── .dockerignore
│   ├── .env.example             # Frontend environment template
│   ├── docker-entrypoint.sh     # Runtime /env-config.js generator & Nginx /api/ proxy setup
│   ├── eslint.config.js
│   ├── index.html
│   ├── package.json
│   ├── package-lock.json
│   ├── vercel.json              # Vercel Vite build + SPA rewrite config
│   ├── vite.config.js
│   ├── public/
│   │   ├── env-config.js        # Default runtime config placeholder for local Vite dev
│   │   ├── favicon.svg
│   │   ├── icons.svg
│   │   └── fonts/
│   └── src/
│       ├── App.jsx              # Routing (/login, /signup, /reset-password, /try, /onboarding, /*)
│       ├── supabaseClient.js    # Runtime + build-time Supabase client initialization
│       ├── components/          # Sidebar, PromptBar, ChartEngine, MarkdownRenderer, Modals, etc.
│       ├── config/              # Reasoning & domain mode metadata
│       ├── context/             # AuthContext
│       ├── pages/               # HomePage, LibraryPage, GraphPage, DataVisualizerPage, SettingsPage, GuestChatPage
│       └── utils/               # apiClient (runtime/env API base), deviceFingerprint
├── .gitignore
└── docker-compose.yml           # Local/VM stack: redis + backend + frontend
```

---

## Prerequisites

- **Node.js 22+** and **npm**
- **Python 3.12+** (or **Docker & Docker Compose**)
- **Tesseract OCR** and **Poppler** (only needed when running OCR locally outside Docker; both are pre-installed in [Backend/Dockerfile](Backend/Dockerfile))
- A **Supabase** project (with PostgreSQL `pgvector` and Storage enabled)
- A **Gemini** and/or **OpenAI** API key

---

## 1. Supabase Setup

Database `.sql` scripts are excluded from Git via [.gitignore](.gitignore). See [Backend/migrations/README.md](Backend/migrations/README.md) for the migration sequence (`001_core_schema.sql` through `006_file_management_system.sql` and hardening scripts):

1. Apply your full Supabase schema (or sequential migrations) in **Supabase Dashboard → SQL Editor** (or via `supabase db push`).
2. Ensure the `athena-documents` Storage bucket and `pgvector` extension are provisioned with Row-Level Security (RLS) policies enabled.
3. In **Supabase Dashboard → Authentication → URL Configuration**, add your local (`http://localhost:5173/**`) and deployed Frontend URLs (including `/reset-password`) to **Redirect URLs**.

---

## 2. Environment Configuration

Copy the example files and fill in your credentials. **Never commit `.env` files or place `SUPABASE_SERVICE_ROLE_KEY` in frontend environment variables.**

### Frontend (`Frontend/.env` from [Frontend/.env.example](Frontend/.env.example))

| Variable | Description | Default / Example |
|---|---|---|
| `VITE_SUPABASE_URL` | Public Supabase project URL | `https://your-project-id.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Public Supabase `anon` key | `your-supabase-anon-key` |
| `VITE_API_BASE_URL` | Backend base URL for direct calls. Leave empty (`""`) behind Nginx proxy | `http://localhost:8000` (dev) / `""` (prod) |

### Backend (`Backend/.env` from [Backend/.env.example](Backend/.env.example))

| Variable | Description | Default / Example |
|---|---|---|
| `ENVIRONMENT` | Runtime mode (`production` or `development`) | `production` |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins | `https://your-frontend-domain.com` |
| `TRUST_PROXY_HEADERS` | Set `true` behind Nginx / Cloud Run load balancers | `false` (`true` behind proxy) |
| `REDIS_URL` | Optional Redis URL for distributed rate limiting & response cache | `""` (`redis://redis:6379/0` in Compose) |
| `LLM_PROVIDER` | Active LLM backend (`gemini` or `openai`) | `gemini` |
| `LLM_MODEL_NAME` | Target chat/reasoning model | `gemini-2.5-flash` |
| `GEMINI_API_KEY` | Google Gemini API key | `""` |
| `OPENAI_API_KEY` | OpenAI API key | `""` |
| `EMBEDDING_PROVIDER` | Embedding backend (`local` uses `all-MiniLM-L6-v2`) | `local` |
| `OCR_ENGINE` | `auto`, `tesseract`, or `vision_api` | `auto` |
| `OCR_LANGUAGE` | Tesseract OCR language code (`eng`, `spa`, `fra`, `deu`, `chi_sim`, `jpn`, `hin`) | `eng` |
| `OCR_CONFIDENCE_THRESHOLD` | Minimum Tesseract confidence before Vision fallback | `0.60` |
| `MAX_OCR_PAGES` | Maximum scanned PDF pages processed per file | `20` |
| `MAX_EXTRACTION_CHUNKS` | Maximum chunks used for knowledge-graph triplet extraction per file | `20` |
| `SUPABASE_URL` | Supabase project URL | `https://your-project-id.supabase.co` |
| `SUPABASE_ANON_KEY` | Supabase `anon` key | `""` |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase `service_role` key (Backend only) | `""` |
| `SUPABASE_STORAGE_BUCKET` | Supabase Storage bucket name | `athena-documents` |

---

## 3. Local Development

In local development, Vite proxies `/api` requests to `http://127.0.0.1:8000` automatically (configured in [Frontend/vite.config.js](Frontend/vite.config.js)).

**Terminal 1 — Backend:**
```bash
cd Backend
python -m venv .venv
# Activate your virtual environment, then:
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

> Set `ENVIRONMENT=development` in `Backend/.env` locally if you want interactive Swagger docs at `http://127.0.0.1:8000/docs` and relaxed localhost CORS regex matching.

**Terminal 2 — Frontend:**
```bash
cd Frontend
npm install
npm run dev
```

Useful Frontend scripts:
- `npm run dev` — Start Vite dev server on port `5173`
- `npm run build` — Build production bundle into `dist/`
- `npm run lint` — Run ESLint across the project
- `npm run preview` — Preview the built `dist/` bundle locally

---

## 4. Docker Compose Deployment

Launch Redis, Backend, and Frontend together with [docker-compose.yml](docker-compose.yml):

```bash
docker compose up -d --build
```

This starts:
- **`redis`** (`redis:7-alpine`) — distributed SlowAPI rate limiting and response caching
- **`backend`** ([Backend/Dockerfile](Backend/Dockerfile)) — FastAPI with `tesseract-ocr`, `poppler-utils`, pre-baked `all-MiniLM-L6-v2` (`HF_HUB_OFFLINE=1`), and `/healthz` healthcheck
- **`frontend`** ([Frontend/Dockerfile](Frontend/Dockerfile)) — Nginx 1.27 Alpine serving `dist/` on port `80` and proxying `/api/` to `http://backend:8000`

Build each container image individually:

```bash
# Backend
docker build -t athena-backend ./Backend

# Frontend (build directly from the Frontend directory)
docker build -t athena-frontend ./Frontend
```

> **Scaling note:** Keep `--workers 1` on `backend` (default in [Backend/Dockerfile](Backend/Dockerfile)) until `GuestSandbox` ephemeral document storage is externalized from process memory.

---

## 5. Google Cloud Run Deployment (Option 1: Same-Origin Nginx Proxy)

In this setup, the browser only talks to the **Frontend** Cloud Run URL. At container startup, Nginx writes `/env-config.js` from runtime environment variables and proxies all `/api/*` requests (including SSE streams) to the **Backend** Cloud Run service via `BACKEND_URL`.

1. **Deploy Backend ([Backend/Dockerfile](Backend/Dockerfile))** first and note its service URL (e.g., `https://<backend-service>.run.app`):
   - Set runtime environment variables:
     - `ENVIRONMENT=production`
     - `TRUST_PROXY_HEADERS=true`
     - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
     - `GEMINI_API_KEY` and/or `OPENAI_API_KEY`
     - Optional: `REDIS_URL`
2. **Deploy Frontend ([Frontend/Dockerfile](Frontend/Dockerfile) using `Frontend/` as build context)**:
   - Set runtime environment variables in Cloud Run (**Variables & Secrets**):
     - `BACKEND_URL=https://<backend-service>.run.app` (trailing slashes are stripped automatically)
     - `VITE_SUPABASE_URL=https://<your-project>.supabase.co`
     - `VITE_SUPABASE_ANON_KEY=<your-anon-key>`
     - Leave `VITE_API_BASE_URL` unset/empty so all browser `/api/...` calls go same-origin through Nginx to `BACKEND_URL`.
3. **Update CORS & Supabase Redirect URLs** once the Frontend URL is assigned:
   - Set `CORS_ORIGINS=https://<frontend-service>.run.app` on the Backend service.
   - Add `https://<frontend-service>.run.app/**` (including `/reset-password`) to **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs**.

---

## 6. Vercel Deployment (Frontend)

The `Frontend/` folder is self-contained with its own `package.json`, `vite.config.js`, `index.html`, `public/`, and [vercel.json](Frontend/vercel.json):

1. In **Vercel → Project Settings → General → Root Directory**, set it to `Frontend` (or deploy directly from a standalone frontend repo synced from `Frontend/`).
2. Add **Environment Variables** in Vercel:
   - `VITE_SUPABASE_URL=https://<your-project>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY=<your-anon-key>`
   - `VITE_API_BASE_URL=https://<your-backend-cloudrun-url>`
3. Update **Backend `CORS_ORIGINS`** to include `https://<your-app>.vercel.app`, and add `https://<your-app>.vercel.app/**` to Supabase Auth **Redirect URLs**.

---

## API Overview

| Prefix / Path | Router | Purpose |
|---|---|---|
| `/api/auth` | [auth.py](Backend/routes/auth.py) | Public Supabase project URL & config status |
| `/api/projects` | [projects.py](Backend/routes/projects.py) | Project/workspace CRUD |
| `/api/documents` | [documents.py](Backend/routes/documents.py) | Upload, OCR ingestion, deduplication, listing, download, deletion |
| `/api/chats` | [chats.py](Backend/routes/chats.py) | Persistent chat session & message sync |
| `/api/graph` | [graph.py](Backend/routes/graph.py) | Knowledge graph generation, snapshot loading, and analysis |
| `/api/reason` | [reasoning.py](Backend/routes/reasoning.py) | Streaming & synchronous Graph-RAG reasoning + title generation |
| `/api/guest` | [guest.py](Backend/routes/guest.py) | Ephemeral guest sessions, guest uploads, queries, and migration |
| `/api/personalities` | [personalities.py](Backend/routes/personalities.py) | Custom AI persona CRUD |
| `/api/performance` | [performance.py](Backend/routes/performance.py) | Response ratings, latency/token stats, and recommendations |
| `/api/settings/*` | [settings.py](Backend/routes/settings.py) | OCR config, response config, cache purge, factory reset |
| `/healthz` | [main.py](Backend/main.py) | Lightweight container liveness check |
