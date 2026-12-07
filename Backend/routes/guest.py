import logging
from fastapi import APIRouter, Request, HTTPException, UploadFile, File, Header, Depends
from typing import Optional
from config import settings
from middleware.rate_limit import limiter
from services.guest_sandbox import guest_sandbox
from services.reasoning import execute_guest_query
from services.file_security import sanitize_filename, validate_file_content
from routes.deps import require_auth

logger = logging.getLogger(__name__)

def get_real_client_ip(request: Request) -> str:
    """
    Extracts the client IP address. Only trusts X-Forwarded-For / X-Real-IP
    when TRUST_PROXY_HEADERS is explicitly enabled behind a trusted reverse proxy.
    """
    if getattr(settings, "TRUST_PROXY_HEADERS", False):
        forwarded = request.headers.get("x-forwarded-for") or request.headers.get("X-Forwarded-For")
        if forwarded:
            parts = [p.strip() for p in forwarded.split(",") if p.strip()]
            if parts:
                return parts[-1]

        real_ip = request.headers.get("x-real-ip") or request.headers.get("X-Real-IP")
        if real_ip and real_ip.strip():
            return real_ip.strip()

    if request.client and request.client.host:
        return request.client.host.strip()

    return "127.0.0.1"


router = APIRouter(prefix="/api/guest", tags=["Guest Mode (Ephemeral Sandbox)"])

@router.post("/session")
@limiter.limit("15/minute")
async def create_guest_session(
    request: Request,
    x_guest_token: Optional[str] = Header(None, alias="X-Guest-Token"),
    x_guest_fingerprint: Optional[str] = Header(None, alias="X-Guest-Fingerprint"),
):
    """
    Creates or reconnects to an ephemeral guest session.
    Enforces IP + device fingerprint ledger tracking to prevent refresh/clear bypasses.
    """
    if not getattr(settings, "GUEST_MODE_ENABLED", True):
        raise HTTPException(status_code=403, detail="Guest mode is currently disabled.")

    client_ip = get_real_client_ip(request)
    session = guest_sandbox.create_session(
        client_ip=client_ip,
        fingerprint=x_guest_fingerprint,
        existing_token=x_guest_token
    )

    usage = guest_sandbox.get_client_usage(client_ip=client_ip, fingerprint=x_guest_fingerprint)

    return {
        "session_token": session.token,
        "questions_asked": session.question_count,
        "documents_uploaded": session.document_count,
        "remaining_questions": session.remaining_questions,
        "remaining_documents": session.remaining_documents,
        "is_locked": usage.get("is_locked", False),
        "limits": {
            "max_documents": getattr(settings, "GUEST_MAX_DOCUMENTS", 5),
            "max_questions": getattr(settings, "GUEST_MAX_QUESTIONS", 10),
            "ttl_seconds": getattr(settings, "GUEST_SESSION_TTL", 1800),
            "max_file_size_bytes": getattr(settings, "GUEST_MAX_FILE_SIZE", 5 * 1024 * 1024),
        }
    }

@router.get("/status")
@limiter.limit("60/minute")
async def get_guest_session_status(
    request: Request,
    x_guest_token: Optional[str] = Header(None, alias="X-Guest-Token"),
    x_guest_fingerprint: Optional[str] = Header(None, alias="X-Guest-Fingerprint"),
):
    """Returns real-time session counters and remaining quotas."""
    client_ip = get_real_client_ip(request)
    usage = guest_sandbox.get_client_usage(client_ip=client_ip, fingerprint=x_guest_fingerprint)

    session = guest_sandbox.get_session(x_guest_token) if x_guest_token else None
    if not session:
        # Return ledger status even if memory session had expired
        return {
            "session_active": False,
            "documents_uploaded": usage["documents_uploaded"],
            "questions_asked": usage["questions_asked"],
            "remaining_documents": usage["remaining_documents"],
            "remaining_questions": usage["remaining_questions"],
            "is_locked": usage["is_locked"],
            "expires_in_seconds": 0,
            "documents": [],
            "total_chunks": 0,
            "total_graph_nodes": 0,
        }

    return {
        "session_active": True,
        "documents_uploaded": max(session.document_count, usage["documents_uploaded"]),
        "questions_asked": max(session.question_count, usage["questions_asked"]),
        "remaining_documents": min(session.remaining_documents, usage["remaining_documents"]),
        "remaining_questions": min(session.remaining_questions, usage["remaining_questions"]),
        "is_locked": usage["is_locked"] or session.remaining_questions == 0,
        "expires_in_seconds": session.expires_in_seconds,
        "documents": session.documents,
        "total_chunks": len(session.chunks),
        "total_graph_nodes": len(session.graph.nodes),
    }

@router.post("/upload")
@limiter.limit("10/minute")
async def upload_guest_document(
    request: Request,
    file: UploadFile = File(...),
    x_guest_token: Optional[str] = Header(None, alias="X-Guest-Token"),
    x_guest_fingerprint: Optional[str] = Header(None, alias="X-Guest-Fingerprint"),
):
    """
    Upload a document into the in-memory guest sandbox.
    Parses text, computes embeddings, extracts graph nodes. Zero DB writes.
    Enforces device/IP quota ledger and document limits.
    """
    if not x_guest_token:
        raise HTTPException(status_code=400, detail="X-Guest-Token header is required.")

    client_ip = get_real_client_ip(request)
    usage = guest_sandbox.get_client_usage(client_ip=client_ip, fingerprint=x_guest_fingerprint)
    if usage.get("is_locked"):
        raise HTTPException(
            status_code=403,
            detail="Guest question quota has been exhausted. Please sign in or create an account."
        )

    if usage.get("remaining_documents", 0) <= 0:
        raise HTTPException(
            status_code=403,
            detail="Guest document upload quota (5 documents) has been reached. Please sign in or create an account."
        )

    session = guest_sandbox.get_session(x_guest_token)
    if not session:
        raise HTTPException(status_code=404, detail="Guest session not found or expired.")

    if session.remaining_documents <= 0:
        raise HTTPException(
            status_code=403,
            detail="Guest document upload quota (5 documents) has been reached. Please sign in or create an account."
        )

    # Sanitize filename & validate extension
    filename = sanitize_filename(file.filename or "uploaded_document.txt")
    file_ext = filename.split(".")[-1].lower() if "." in filename else "txt"
    allowed_exts = {"pdf", "docx", "doc", "txt", "md", "csv", "json", "png", "jpg", "jpeg", "webp", "bmp", "tiff", "tif"}
    if file_ext not in allowed_exts:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file format '{file_ext}'. Supported: {', '.join(sorted(allowed_exts))}"
        )

    # Stream-read content bytes up to guest limit to prevent OOM
    max_size = getattr(settings, "GUEST_MAX_FILE_SIZE", 5 * 1024 * 1024)
    chunks = []
    total = 0
    while True:
        chunk = await file.read(64 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > max_size:
            raise HTTPException(
                status_code=413,
                detail=f"File exceeds maximum allowed guest size of {max_size // (1024 * 1024)}MB."
            )
        chunks.append(chunk)
    content_bytes = b"".join(chunks)

    # Verify binary magic signatures
    is_valid, _, val_err = validate_file_content(content_bytes, filename)
    if not is_valid:
        raise HTTPException(status_code=400, detail=val_err)

    try:
        result = await guest_sandbox.add_document(x_guest_token, filename, content_bytes)
        return result
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        logger.error(f"[Guest Upload] Error ingesting guest document: {e}")
        raise HTTPException(status_code=500, detail="Error ingesting guest document.")

@router.post("/query")
@limiter.limit("20/minute")
async def query_guest_engine(
    request: Request,
    payload: dict,
    x_guest_token: Optional[str] = Header(None, alias="X-Guest-Token"),
    x_guest_fingerprint: Optional[str] = Header(None, alias="X-Guest-Fingerprint"),
):
    """
    Execute Graph-RAG query exclusively against in-memory guest sandbox.
    Zero DB writes. Validates device/IP quota ledger.
    """
    token = x_guest_token or payload.get("guest_token")
    if not token:
        raise HTTPException(status_code=400, detail="X-Guest-Token header or 'guest_token' field is required.")

    client_ip = get_real_client_ip(request)
    usage = guest_sandbox.get_client_usage(client_ip=client_ip, fingerprint=x_guest_fingerprint)
    if usage.get("is_locked"):
        return {
            "quota_exceeded": True,
            "error": "quota_exhausted",
            "answer": "🔒 **Guest Question Quota Reached**: You have asked all 10 questions allowed in Guest Mode. Please create a free account to unlock unlimited questions, permanent cloud storage, and AI-powered knowledge graphs!",
            "evidence": [],
            "subgraph": {"nodes": [], "edges": []},
            "remaining_questions": 0,
        }

    query = payload.get("query")
    if not query or not isinstance(query, str) or not query.strip():
        raise HTTPException(status_code=400, detail="Field 'query' is required.")
    if len(query) > 4000:
        raise HTTPException(status_code=400, detail="Query length exceeds maximum guest limit of 4,000 characters.")

    session = guest_sandbox.get_session(token)
    if session and session.client_id:
        expected_cid = guest_sandbox.compute_client_id(client_ip, x_guest_fingerprint)
        if session.client_id != expected_cid:
            raise HTTPException(status_code=403, detail="Guest session token does not match this client.")

    mode = payload.get("mode", "quick")
    history = payload.get("history")

    result = await execute_guest_query(token, query=query.strip(), mode=mode, history=history)
    return result

@router.post("/migrate")
@limiter.limit("10/minute")
async def migrate_guest_session_to_account(
    request: Request,
    payload: dict,
    user_id: str = Depends(require_auth),
    x_guest_token: Optional[str] = Header(None, alias="X-Guest-Token"),
    x_guest_fingerprint: Optional[str] = Header(None, alias="X-Guest-Fingerprint"),
):
    """
    Migrates ephemeral guest sandbox session data into authenticated user's account in Supabase.
    Strictly verifies client IP and device fingerprint to prevent guest data hijacking.
    """
    token = x_guest_token or payload.get("guest_token")
    if not token:
        raise HTTPException(status_code=400, detail="X-Guest-Token header or 'guest_token' is required for migration.")

    client_ip = get_real_client_ip(request)
    try:
        result = await guest_sandbox.migrate_session_to_user(
            token=token,
            user_id=user_id,
            client_ip=client_ip,
            fingerprint=x_guest_fingerprint
        )
        return {
            "message": "Guest session data migrated successfully to your account.",
            "migrated": result
        }
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    except ValueError as ve:
        raise HTTPException(status_code=404, detail=str(ve))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to migrate guest session: {str(e)}")

@router.delete("/session")
@limiter.limit("30/minute")
async def destroy_guest_session(
    request: Request,
    x_guest_token: Optional[str] = Header(None, alias="X-Guest-Token")
):
    """
    Explicitly destroys the ephemeral guest sandbox session and frees all allocated memory.
    """
    token = x_guest_token or request.query_params.get("token")
    if not token:
        # Check body if sent via sendBeacon
        try:
            body = await request.json()
            token = body.get("guest_token") or body.get("session_token")
        except Exception:
            token = None

    if token:
        destroyed = guest_sandbox.destroy_session(token)
        return {"destroyed": destroyed}
    return {"destroyed": False}
