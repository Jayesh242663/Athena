import os
import time
import sys
import logging
from fastapi import APIRouter, Request, Depends, HTTPException

from config import settings
from services.supabase_client import get_supabase
from services.vector_service import vector_store
from services.graph_service import graph_engine
from services.reasoning import purge_response_cache
from services.llm_client import generate_llm_response, invalidate_llm_clients
from routes.deps import require_auth, get_user_id
from middleware.rate_limit import limiter
from services.response_customizer import ResponseConfig, DEFAULT_RESPONSE_CONFIG
from services.ocr_engine import ocr_engine

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Settings & Health"])

ALLOWED_OCR_ENGINES = {"auto", "tesseract", "vision_api"}
ALLOWED_OCR_LANGUAGES = {"eng", "spa", "fra", "deu", "chi_sim", "jpn", "hin"}

# ── 1. SYSTEM STATUS ──
@router.get("/api/system/status")
async def get_system_status(request: Request):
    user_id = await get_user_id(request)
    client = get_supabase()

    projects_count = 0
    docs_count = 0
    chunks_count = 0
    topology = {"total_nodes": 0, "total_edges": 0}

    if user_id:
        try:
            p_res = client.table("projects").select("id", count="exact").eq("user_id", user_id).execute()
            projects_count = p_res.count if p_res.count is not None else len(p_res.data or [])
        except Exception:
            projects_count = 0

        try:
            d_res = client.table("documents").select("id", count="exact").eq("user_id", user_id).execute()
            docs_count = d_res.count if d_res.count is not None else len(d_res.data or [])
        except Exception:
            docs_count = 0

        chunks_count = vector_store.get_chunk_count(user_id=user_id)
        topology = graph_engine.get_topology(user_id=user_id)

    return {
        "status": "online",
        "llm_provider": settings.LLM_PROVIDER,
        "api_key_configured": bool(settings.GEMINI_API_KEY or settings.OPENAI_API_KEY),
        "storage": {
            "storage_backend": "Supabase Cloud (PostgreSQL + pgvector + Storage)",
            "projects_count": projects_count,
            "documents_count": docs_count,
            "chunks_count": chunks_count,
            "vector_index_count": chunks_count,
            "graph_nodes_count": topology.get("total_nodes", 0),
            "graph_edges_count": topology.get("total_edges", 0),
        }
    }

# ── 2. SETTINGS RETRIEVAL & UPDATE ──
@router.get("/api/settings")
async def get_settings():
    """Retrieve runtime system configuration settings."""
    return {
        "llm_provider": getattr(settings, "LLM_PROVIDER", "gemini"),
        "llm_model_name": getattr(settings, "LLM_MODEL_NAME", "gemini-3.5-flash-lite"),
        "llm_temperature": float(getattr(settings, "LLM_TEMPERATURE", 0.2)),
        "llm_top_k": int(getattr(settings, "LLM_TOP_K", 8)),
        "response_cache_ttl": int(getattr(settings, "RESPONSE_CACHE_TTL", 600)),
        "min_chunk_relevance_score": float(getattr(settings, "MIN_CHUNK_RELEVANCE_SCORE", 0.4)),
        "embedding_provider": getattr(settings, "EMBEDDING_PROVIDER", "local"),
        "has_gemini_key": bool(getattr(settings, "GEMINI_API_KEY", "")),
        "has_openai_key": bool(getattr(settings, "OPENAI_API_KEY", ""))
    }

@router.put("/api/settings")
@limiter.limit("10/minute")
async def update_settings(request: Request, payload: dict, user_id: str = Depends(require_auth)):
    """Update runtime system tuning settings (development only). Secret keys cannot be mutated via HTTP."""
    # 1. Gate system settings updates behind explicit development environment check
    env = getattr(settings, "ENVIRONMENT", os.environ.get("ENVIRONMENT", "development")).lower()
    if env != "development":
        raise HTTPException(
            status_code=403,
            detail="Global system settings mutation via HTTP is disabled in production. Configure runtime environment variables at deployment or use user-scoped settings endpoints (/api/settings/response-config, /api/settings/ocr)."
        )

    # 2. Strictly reject secret keys (API keys/secrets cannot be mutated via HTTP)
    allowed_tuning_keys = {
        "LLM_PROVIDER": str,
        "LLM_MODEL_NAME": str,
        "LLM_TEMPERATURE": float,
        "LLM_TOP_K": int,
        "RESPONSE_CACHE_TTL": int,
        "MIN_CHUNK_RELEVANCE_SCORE": float,
        "OCR_ENGINE": str,
        "OCR_LANGUAGE": str,
        "OCR_CONFIDENCE_THRESHOLD": float,
    }

    unauthorized_secrets = [
        k for k in payload.keys()
        if ("KEY" in k.upper() or "SECRET" in k.upper() or "TOKEN" in k.upper())
    ]
    if unauthorized_secrets:
        raise HTTPException(
            status_code=403,
            detail=f"Runtime mutation of secret keys ({', '.join(unauthorized_secrets)}) via HTTP is prohibited. Set environment variables instead."
        )

    try:
        updated = {}
        for k, val in payload.items():
            k_upper = k.upper()
            if k_upper in allowed_tuning_keys and val is not None:
                try:
                    casted = allowed_tuning_keys[k_upper](val)
                    object.__setattr__(settings, k_upper, casted)
                    updated[k_upper] = casted
                except Exception as cast_err:
                    print(f"Error casting {k_upper}: {cast_err}")

        # Invalidate LLM client cache if provider/model changed
        if any(k in updated for k in ["LLM_PROVIDER", "LLM_MODEL_NAME"]):
            invalidate_llm_clients()

        # Audit log the configuration change in Supabase
        try:
            client = get_supabase()
            client.table("audit_logs").insert({
                "user_id": user_id,
                "action": "settings_update",
                "resource_type": "system_settings",
                "metadata": {"updated_fields": list(updated.keys()), "values": {k: ("***" if "KEY" in k else v) for k, v in updated.items()}}
            }).execute()
        except Exception as log_err:
            print(f"[Audit Log] Note: could not write settings audit log: {log_err}")

        return {"message": "Development settings updated successfully.", "updated": {k: ("***" if "KEY" in k else v) for k, v in updated.items()}}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to update settings: {str(e)}")

@router.post("/api/settings/test-connection")
@limiter.limit("10/minute")
async def test_llm_connection(request: Request, user_id: str = Depends(require_auth)):
    """Test connectivity to configured LLM provider."""
    start = time.time()
    try:
        provider = getattr(settings, "LLM_PROVIDER", "gemini").lower()
        res = await generate_llm_response("Ping test. Respond with one word: PONG.")
        latency = int((time.time() - start) * 1000)

        if res:
            return {
                "success": True,
                "provider": provider,
                "latency_ms": latency,
                "response": res.strip()[:50]
            }
        else:
            return {
                "success": False,
                "provider": provider,
                "latency_ms": latency,
                "error": "No response returned from provider. Verify API key or model availability."
            }
    except Exception as e:
        latency = int((time.time() - start) * 1000)
        return {
            "success": False,
            "provider": getattr(settings, "LLM_PROVIDER", "gemini"),
            "latency_ms": latency,
            "error": str(e)
        }

@router.post("/api/settings/purge-cache")
@limiter.limit("5/minute")
async def purge_cache_endpoint(request: Request, user_id: str = Depends(require_auth)):
    """Purge in-memory LLM response cache scoped to the authenticated user."""
    purged_count = purge_response_cache(user_id=user_id)
    return {"message": "Response cache cleared successfully.", "purged_entries": purged_count}

@router.post("/api/settings/purge-vectors")
@limiter.limit("5/minute")
async def purge_vectors_endpoint(request: Request, user_id: str = Depends(require_auth)):
    """Purge all vector embeddings for user in Supabase."""
    try:
        client = get_supabase()
        client.table("document_chunks").delete().eq("user_id", user_id).execute()
        return {"message": "Supabase pgvector chunks cleared successfully."}
    except Exception as e:
        logger.error(f"[Settings] Purge vectors failed for user {user_id}: {e}")
        raise HTTPException(status_code=500, detail="Failed to reset vector database.")

@router.post("/api/settings/purge-graph")
@limiter.limit("5/minute")
async def purge_graph_endpoint(request: Request, user_id: str = Depends(require_auth)):
    """Purge knowledge graph nodes and edges in Supabase for user."""
    try:
        graph_engine.clear(user_id=user_id)
        return {
            "message": "Knowledge Graph purged successfully."
        }
    except Exception as e:
        logger.error(f"[Settings] Purge graph failed for user {user_id}: {e}")
        raise HTTPException(status_code=500, detail="Failed to purge knowledge graph.")

@router.post("/api/settings/factory-reset")
@limiter.limit("3/minute")
async def factory_reset_endpoint(request: Request, user_id: str = Depends(require_auth)):
    """Factory Reset: Purge vector database, knowledge graph, response cache, storage files, documents, and chat history for user."""
    try:
        client = get_supabase()
        bucket_name = getattr(settings, "SUPABASE_STORAGE_BUCKET", "athena-documents")

        # 1. Purge user-scoped Cache
        purge_response_cache(user_id=user_id)

        # 2. Reset all user Graph snapshots (global + per-project)
        graph_engine.clear(user_id=user_id)

        # 3. Delete user's raw files from Supabase Storage (paginated)
        try:
            offset = 0
            while True:
                storage_items = client.storage.from_(bucket_name).list(
                    path=user_id, options={"limit": 1000, "offset": offset}
                )
                if not storage_items:
                    break
                paths = [f"{user_id}/{item['name']}" for item in storage_items if item.get("name")]
                if paths:
                    client.storage.from_(bucket_name).remove(paths)
                if len(storage_items) < 1000:
                    break
                offset += 1000
        except Exception as storage_err:
            logger.warning(f"[Settings] Storage cleanup warning during factory reset for {user_id}: {storage_err}")

        # 4. Delete Supabase DB rows for user
        client.table("chat_messages").delete().eq("user_id", user_id).execute()
        client.table("chat_conversations").delete().eq("user_id", user_id).execute()
        client.table("document_chunks").delete().eq("user_id", user_id).execute()
        client.table("documents").delete().eq("user_id", user_id).execute()
        client.table("projects").delete().eq("user_id", user_id).execute()
        for extra_table in ("personalities", "response_metrics"):
            try:
                client.table(extra_table).delete().eq("user_id", user_id).execute()
            except Exception:
                pass

        return {"message": "Factory reset complete. All vectors, knowledge graph, documents, and chat sessions wiped."}
    except Exception as e:
        logger.error(f"[Settings] Factory reset failed for user {user_id}: {e}")
        raise HTTPException(status_code=500, detail="Factory reset failed.")

@router.get("/api/settings/health")
async def get_system_health(request: Request):
    """Retrieve detailed system health, uptime, and Supabase telemetry."""
    start_time = getattr(settings, "APP_START_TIME", time.time())
    uptime_seconds = int(time.time() - start_time) if start_time > 0 else 0
    user_id = await get_user_id(request)
    client = get_supabase()

    doc_count = 0
    total_bytes = 0
    chunk_count = 0
    topology = {"total_nodes": 0, "total_edges": 0}

    if user_id:
        try:
            doc_res = client.table("documents").select("id, file_size", count="exact").eq("user_id", user_id).execute()
            doc_count = doc_res.count if doc_res.count is not None else len(doc_res.data or [])
            total_bytes = sum(d.get("file_size", 0) for d in (doc_res.data or []))
        except Exception:
            doc_count = 0
            total_bytes = 0

        chunk_count = vector_store.get_chunk_count(user_id=user_id)
        topology = graph_engine.get_topology_for_ui(user_id=user_id)

    return {
        "version": getattr(settings, "APP_VERSION", "3.0.0"),
        "python_version": f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}",
        "uptime_seconds": uptime_seconds,
        "chromadb_status": "Supabase pgvector (Online)",
        "chromadb_chunks": chunk_count,
        "graph_nodes": topology.get("total_nodes", 0),
        "graph_edges": topology.get("total_edges", 0),
        "documents_count": doc_count,
        "chunks_count": chunk_count,
        "disk_storage_bytes": total_bytes,
        "llm_provider": getattr(settings, "LLM_PROVIDER", "gemini"),
        "llm_model": getattr(settings, "LLM_MODEL_NAME", "gemini-2.5-flash")
    }

# ── 3. USER RESPONSE CONFIGURATION ──
@router.get("/api/settings/response-config")
async def get_user_response_config(request: Request):
    """Retrieve the current user's saved response customization preferences from Supabase or default."""
    user_id = await get_user_id(request)
    if not user_id:
        return {"response_config": DEFAULT_RESPONSE_CONFIG}

    client = get_supabase()
    try:
        res = client.table("user_settings").select("response_config").eq("user_id", user_id).execute()
        if res.data and len(res.data) > 0:
            config_data = res.data[0].get("response_config")
            if config_data and isinstance(config_data, dict):
                filtered = {k: config_data[k] for k in DEFAULT_RESPONSE_CONFIG if k in config_data}
                merged = {**DEFAULT_RESPONSE_CONFIG, **filtered}
                return {"response_config": merged}
    except Exception as e:
        logger.warning(f"[Settings] Could not query response_config from Supabase: {e}")

    return {"response_config": DEFAULT_RESPONSE_CONFIG}

@router.put("/api/settings/response-config")
@limiter.limit("20/minute")
async def update_user_response_config(request: Request, payload: dict, user_id: str = Depends(require_auth)):
    """Save user response customization preferences to public.user_settings."""
    try:
        # Validate through Pydantic
        valid_config = ResponseConfig(**payload)
        config_dict = valid_config.model_dump()

        client = get_supabase()
        try:
            # Preserve any user-scoped _ocr metadata stored alongside response_config
            persisted_payload = dict(config_dict)
            existing = client.table("user_settings").select("response_config").eq("user_id", user_id).execute()
            if existing.data and isinstance(existing.data[0].get("response_config"), dict):
                existing_ocr = existing.data[0]["response_config"].get("_ocr")
                if isinstance(existing_ocr, dict):
                    persisted_payload["_ocr"] = existing_ocr

            client.table("user_settings").upsert({
                "user_id": user_id,
                "response_config": persisted_payload,
                "updated_at": "now()",
            }).execute()
        except Exception as db_err:
            logger.warning(f"[Settings] Supabase upsert failed, returning validated config: {db_err}")

        return {
            "message": "Response customization preferences updated successfully.",
            "response_config": config_dict
        }
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid response configuration: {str(e)}")

def _get_default_ocr_prefs() -> dict:
    return {
        "ocr_engine": getattr(settings, "OCR_ENGINE", "auto"),
        "ocr_language": getattr(settings, "OCR_LANGUAGE", "eng"),
        "ocr_confidence_threshold": float(getattr(settings, "OCR_CONFIDENCE_THRESHOLD", 0.60)),
    }

def _load_user_ocr_prefs(user_id: str) -> dict:
    prefs = _get_default_ocr_prefs()
    try:
        client = get_supabase()
        res = client.table("user_settings").select("response_config").eq("user_id", user_id).execute()
        if res.data and isinstance(res.data[0].get("response_config"), dict):
            stored_ocr = res.data[0]["response_config"].get("_ocr")
            if isinstance(stored_ocr, dict):
                if stored_ocr.get("ocr_engine") in ALLOWED_OCR_ENGINES:
                    prefs["ocr_engine"] = stored_ocr["ocr_engine"]
                if stored_ocr.get("ocr_language") in ALLOWED_OCR_LANGUAGES:
                    prefs["ocr_language"] = stored_ocr["ocr_language"]
                thresh = stored_ocr.get("ocr_confidence_threshold")
                if isinstance(thresh, (int, float)) and 0.0 <= float(thresh) <= 1.0:
                    prefs["ocr_confidence_threshold"] = float(thresh)
    except Exception as e:
        logger.warning(f"[Settings] Could not load user OCR preferences: {e}")
    return prefs

# ── 4. OCR & DOCUMENT VISION CONFIGURATION ──
@router.get("/api/settings/ocr")
@limiter.limit("30/minute")
async def get_ocr_settings(request: Request, user_id: str = Depends(require_auth)):
    """Retrieve per-user OCR preferences and system host diagnostics."""
    prefs = _load_user_ocr_prefs(user_id)
    diag = ocr_engine.get_system_diagnostics()
    return {
        "ocr_engine": prefs["ocr_engine"],
        "ocr_language": prefs["ocr_language"],
        "ocr_confidence_threshold": prefs["ocr_confidence_threshold"],
        "diagnostics": diag
    }

@router.put("/api/settings/ocr")
@limiter.limit("10/minute")
async def update_ocr_settings(request: Request, payload: dict, user_id: str = Depends(require_auth)):
    """Update per-user OCR preferences safely without mutating global server configuration."""
    if "tesseract_cmd_path" in payload:
        raise HTTPException(
            status_code=403,
            detail="Tesseract executable path cannot be modified via HTTP. Configure TESSERACT_CMD_PATH via server environment variables."
        )

    prefs = _load_user_ocr_prefs(user_id)

    if "ocr_engine" in payload and payload["ocr_engine"] is not None:
        engine = str(payload["ocr_engine"]).strip().lower()
        if engine not in ALLOWED_OCR_ENGINES:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid ocr_engine '{engine}'. Must be one of: {', '.join(sorted(ALLOWED_OCR_ENGINES))}."
            )
        prefs["ocr_engine"] = engine

    if "ocr_language" in payload and payload["ocr_language"] is not None:
        lang = str(payload["ocr_language"]).strip().lower()
        if lang not in ALLOWED_OCR_LANGUAGES:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid ocr_language '{lang}'. Must be one of: {', '.join(sorted(ALLOWED_OCR_LANGUAGES))}."
            )
        prefs["ocr_language"] = lang

    if "ocr_confidence_threshold" in payload and payload["ocr_confidence_threshold"] is not None:
        try:
            val = float(payload["ocr_confidence_threshold"])
        except (ValueError, TypeError):
            raise HTTPException(status_code=400, detail="ocr_confidence_threshold must be a numeric value between 0.0 and 1.0.")
        if not (0.0 <= val <= 1.0):
            raise HTTPException(status_code=400, detail="ocr_confidence_threshold must be between 0.0 and 1.0.")
        prefs["ocr_confidence_threshold"] = val

    # Persist per-user OCR preferences in public.user_settings (never mutate global settings)
    try:
        client = get_supabase()
        existing_rc = dict(DEFAULT_RESPONSE_CONFIG)
        existing = client.table("user_settings").select("response_config").eq("user_id", user_id).execute()
        if existing.data and isinstance(existing.data[0].get("response_config"), dict):
            existing_rc = dict(existing.data[0]["response_config"])
        existing_rc["_ocr"] = prefs
        client.table("user_settings").upsert({
            "user_id": user_id,
            "response_config": existing_rc,
            "updated_at": "now()",
        }).execute()
    except Exception as db_err:
        logger.warning(f"[Settings] Could not persist user OCR preferences to Supabase: {db_err}")

    diag = ocr_engine.get_system_diagnostics()
    return {
        "message": "OCR settings updated successfully.",
        "ocr_engine": prefs["ocr_engine"],
        "ocr_language": prefs["ocr_language"],
        "ocr_confidence_threshold": prefs["ocr_confidence_threshold"],
        "diagnostics": diag
    }

