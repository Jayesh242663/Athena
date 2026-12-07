import os
os.environ["TF_ENABLE_ONEDNN_OPTS"] = "0"
os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"
os.environ["TRANSFORMERS_VERBOSITY"] = "error"

import warnings
warnings.filterwarnings("ignore")

import logging
logging.getLogger("tensorflow").setLevel(logging.ERROR)
logging.getLogger("absl").setLevel(logging.ERROR)

import time
import asyncio
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from config import settings
from middleware.rate_limit import limiter, _rate_limit_exceeded_handler
from services.graph_service import graph_engine
from services.vector_service import vector_store
from services.guest_sandbox import guest_sandbox

# Import modular routers
from routes.auth import router as auth_router
from routes.projects import router as projects_router
from routes.documents import router as documents_router
from routes.chats import router as chats_router
from routes.graph import router as graph_router
from routes.reasoning import router as reasoning_router
from routes.settings import router as settings_router
from routes.guest import router as guest_router
from routes.personalities import router as personalities_router
from routes.performance import router as performance_router

async def _guest_cleanup_loop():
    """Periodic background sweep for expired guest sandbox sessions."""
    while True:
        try:
            await asyncio.sleep(getattr(settings, "GUEST_CLEANUP_INTERVAL", 300))
            guest_sandbox.cleanup_expired()
        except asyncio.CancelledError:
            break
        except Exception as e:
            print(f"[Guest Sandbox Cleanup Error]: {e}")

@asynccontextmanager
async def lifespan(app: FastAPI):
    settings.APP_START_TIME = time.time()
    # Pre-warm in-process SentenceTransformer embedder
    try:
        _ = vector_store.embedder
        print("✓ Pre-warmed SentenceTransformer embedding model in memory.")
    except Exception as e:
        print(f"Embedding model pre-warm note: {e}")

    # Load initial default knowledge graph snapshot
    try:
        graph_engine.load_graph()
        print("✓ Athena Backend initialized with Supabase cloud architecture.")
    except Exception as e:
        print(f"Knowledge graph init note: {e}")

    # Spawn background guest session cleanup loop
    cleanup_task = asyncio.create_task(_guest_cleanup_loop())
    yield
    cleanup_task.cancel()

is_production = getattr(settings, "ENVIRONMENT", "production").lower() == "production"

app = FastAPI(
    title="ATHENA — Knowledge Intelligence Engine API",
    description="Production-grade Supabase Graph-RAG Backend for document ingestion, pgvector search, knowledge graphs, and normalized chat persistence.",
    version="3.0.0",
    lifespan=lifespan,
    docs_url=None if is_production else "/docs",
    redoc_url=None if is_production else "/redoc",
    openapi_url=None if is_production else "/openapi.json",
)

# Security headers middleware (SEC-LOW-04)
@app.middleware("http")
async def add_security_headers(request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
    if is_production:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response

# Attach slowapi rate limiter and middleware to enforce default_limits across all routes (SEC-03)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
app.add_middleware(SlowAPIMiddleware)

# Configurable CORS middleware (SEC-04 / SEC-HIGH-02)
allowed_origins = [o.strip() for o in settings.CORS_ORIGINS.split(",") if o.strip()]
cors_kwargs = {
    "allow_origins": allowed_origins,
    "allow_credentials": True,
    "allow_methods": ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    "allow_headers": ["Authorization", "Content-Type", "X-Guest-Token", "X-Guest-Fingerprint"],
}
# Only allow anchored localhost regex during development
if getattr(settings, "CORS_ALLOW_REGEX", "") and not is_production:
    cors_kwargs["allow_origin_regex"] = settings.CORS_ALLOW_REGEX

app.add_middleware(CORSMiddleware, **cors_kwargs)

# Include modular route handlers
app.include_router(auth_router)
app.include_router(projects_router)
app.include_router(documents_router)
app.include_router(chats_router)
app.include_router(graph_router)
app.include_router(reasoning_router)
app.include_router(settings_router)
app.include_router(guest_router)
app.include_router(personalities_router)
app.include_router(performance_router)

@app.get("/healthz", tags=["Health"])
async def healthz():
    """Lightweight liveness probe with zero external dependencies."""
    return {"status": "ok", "version": getattr(settings, "APP_VERSION", "3.0.0")}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=not is_production)
