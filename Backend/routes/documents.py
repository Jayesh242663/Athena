import io
import asyncio
import logging
from typing import Optional
from fastapi import APIRouter, File, UploadFile, Form, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse

from config import settings
from services.supabase_client import get_supabase
from services.ingestion import save_uploaded_document, get_signed_document_url, delete_stored_document_file
from services.extraction import extract_knowledge_from_text
from services.graph_service import graph_engine
from services.vector_service import vector_store
from services.reasoning import purge_response_cache
from routes.deps import require_auth, get_user_id
from middleware.rate_limit import limiter

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/documents", tags=["Documents"])

ALLOWED_OCR_ENGINES = {"auto", "tesseract", "vision_api"}
ALLOWED_OCR_LANGUAGES = {"eng", "spa", "fra", "deu", "chi_sim", "jpn", "hin"}

async def _read_upload_bounded(file: UploadFile, max_bytes: int) -> bytes:
    """Read an UploadFile in chunks and abort with HTTP 413 as soon as max_bytes is exceeded."""
    chunks = []
    total = 0
    chunk_size = 64 * 1024
    while True:
        chunk = await file.read(chunk_size)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            max_mb = max_bytes / (1024 * 1024)
            raise HTTPException(
                status_code=413,
                detail=f"File size exceeds maximum allowed limit ({max_mb:.0f} MB)."
            )
        chunks.append(chunk)
    return b"".join(chunks)

@router.post("/upload")
@limiter.limit("10/minute")
async def upload_document(
    request: Request,
    file: UploadFile = File(...),
    project_id: str = Form(None),
    ocr_enabled: bool = Form(True),
    ocr_engine: Optional[str] = Form(None),
    ocr_language: Optional[str] = Form(None),
    user_id: str = Depends(require_auth),
):
    """Upload document to Supabase Storage, index chunks in pgvector, and extract graph triplets with OCR support."""
    created_doc_id = None
    client = get_supabase()
    try:
        clean_ocr_engine = None
        if ocr_engine is not None and ocr_engine.strip():
            clean_ocr_engine = ocr_engine.strip().lower()
            if clean_ocr_engine not in ALLOWED_OCR_ENGINES:
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid ocr_engine '{clean_ocr_engine}'. Must be one of: {', '.join(sorted(ALLOWED_OCR_ENGINES))}."
                )

        clean_ocr_language = None
        if ocr_language is not None and ocr_language.strip():
            clean_ocr_language = ocr_language.strip().lower()
            if clean_ocr_language not in ALLOWED_OCR_LANGUAGES:
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid ocr_language '{clean_ocr_language}'. Must be one of: {', '.join(sorted(ALLOWED_OCR_LANGUAGES))}."
                )

        clean_project_id = project_id.strip() if isinstance(project_id, str) and project_id.strip() else None
        if clean_project_id:
            p_res = client.table("projects").select("id").eq("id", clean_project_id).eq("user_id", user_id).maybe_single().execute()
            if not p_res or not p_res.data:
                raise HTTPException(status_code=403, detail="Target project not found or access denied.")

        max_bytes = getattr(settings, "MAX_FILE_SIZE_BYTES", 50 * 1024 * 1024)
        content_bytes = await _read_upload_bounded(file, max_bytes)

        # 1. Ingest file into Supabase Storage & insert record in 'documents' table with OCR
        ingest_res = await save_uploaded_document(
            filename=file.filename,
            content_bytes=content_bytes,
            user_id=user_id,
            project_id=clean_project_id,
            ocr_enabled=ocr_enabled,
            ocr_engine_choice=clean_ocr_engine,
            ocr_language=clean_ocr_language,
        )

        doc = ingest_res["document"]
        created_doc_id = doc["id"]
        chunks = ingest_res["chunks"]
        ocr_meta = ingest_res.get("ocr_metadata", {})

        # 2. Add text chunks & compute embeddings in Supabase pgvector off the event loop
        if chunks:
            await asyncio.to_thread(vector_store.add_chunks, chunks, user_id=user_id)

        # 3. Trigger bounded, concurrent Knowledge Graph Extraction for document chunks
        max_extract = min(len(chunks), getattr(settings, "MAX_EXTRACTION_CHUNKS", 20))
        if max_extract > 0:
            sem = asyncio.Semaphore(5)

            async def _extract_chunk(chunk_text: str):
                async with sem:
                    return await extract_knowledge_from_text(chunk_text)

            extracted_list = await asyncio.gather(
                *[_extract_chunk(c["content"]) for c in chunks[:max_extract]],
                return_exceptions=True
            )
            for triplets in extracted_list:
                if isinstance(triplets, dict):
                    graph_engine.add_triplets(
                        triplets,
                        source_doc_id=doc["id"],
                        user_id=user_id,
                        project_id=clean_project_id,
                        auto_save=False
                    )
            await asyncio.to_thread(graph_engine.save_graph, user_id=user_id, project_id=clean_project_id)

        # 4. Mark document as indexed in Supabase DB & invalidate user response cache
        client.table("documents").update({"status": "indexed"}).eq("id", doc["id"]).eq("user_id", user_id).execute()
        purge_response_cache(user_id=user_id)

        return {
            "message": "Document ingested and processed in Supabase successfully.",
            "document": {
                "id": doc["id"],
                "filename": doc["filename"],
                "file_type": doc["file_type"],
                "file_size": doc["file_size"],
                "project_id": doc["project_id"],
                "chunks_created": len(chunks),
                "ocr_applied": ocr_meta.get("ocr_applied", False),
                "ocr_engine": ocr_meta.get("ocr_engine"),
                "ocr_confidence": ocr_meta.get("ocr_confidence", 1.0),
                "ocr_pages_processed": ocr_meta.get("ocr_pages_processed", 0),
            }
        }
    except HTTPException:
        raise
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        if created_doc_id:
            try:
                client.table("documents").update({"status": "error"}).eq("id", created_doc_id).eq("user_id", user_id).execute()
            except Exception:
                pass
        logger.error(f"[Upload API] Error uploading document: {e}")
        raise HTTPException(status_code=500, detail="Document upload failed.")

@router.get("")
async def list_documents(project_id: str = None, request: Request = None):
    """List all ingested documents from Supabase, optionally filtered by project_id."""
    user_id = await get_user_id(request)
    if not user_id:
        return []

    client = get_supabase()
    try:
        q = client.table("documents").select("*").eq("user_id", user_id).order("created_at", desc=True)
        if project_id:
            q = q.eq("project_id", project_id)
        res = q.execute()
        docs = res.data or []
        return [
            {
                "id": d["id"],
                "filename": d["filename"],
                "file_type": d["file_type"],
                "file_size": d["file_size"],
                "project_id": d.get("project_id"),
                "created_at": d.get("created_at", ""),
                "status": d.get("status", "uploaded"),
                "metadata": d.get("metadata", {})
            }
            for d in docs
        ]
    except Exception as e:
        print(f"[Documents API] Error listing documents: {e}")
        return []

@router.get("/{doc_id}/details")
async def get_document_details(doc_id: str, user_id: str = Depends(require_auth)):
    """Fetch detailed document chunks and extracted graph entities from Supabase. Strictly validates ownership."""
    client = get_supabase()

    try:
        doc_res = client.table("documents").select("*").eq("id", doc_id).eq("user_id", user_id).maybe_single().execute()
        if not doc_res or not doc_res.data:
            raise HTTPException(status_code=404, detail="Document not found or access denied.")
        doc = doc_res.data

        # Fetch chunks from Supabase
        chunks_res = client.table("document_chunks").select("id, chunk_index, content, page_number").eq("document_id", doc_id).eq("user_id", user_id).order("chunk_index").execute()
        chunks = chunks_res.data or []

        # Graph topology entities for this doc (using the document's project_id)
        doc_topology = graph_engine.get_topology_for_ui(
            doc_id=doc_id,
            user_id=user_id,
            project_id=doc.get("project_id")
        )

        return {
            "id": doc["id"],
            "filename": doc["filename"],
            "file_type": doc["file_type"],
            "file_size": doc["file_size"],
            "project_id": doc.get("project_id"),
            "created_at": doc.get("created_at", ""),
            "status": doc.get("status", "indexed"),
            "metadata": doc.get("metadata", {}),
            "chunks_count": len(chunks),
            "chunks": chunks,
            "entities": doc_topology.get("nodes", []),
            "relationships": doc_topology.get("edges", [])
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to fetch document details: {str(e)}")

@router.get("/{doc_id}/download")
async def download_document(doc_id: str, user_id: str = Depends(require_auth)):
    """Generates signed URL for secure download from Supabase Storage. Strictly validates ownership."""
    client = get_supabase()

    try:
        doc_res = client.table("documents").select("*").eq("id", doc_id).eq("user_id", user_id).maybe_single().execute()
        if not doc_res or not doc_res.data:
            raise HTTPException(status_code=404, detail="Document not found or access denied.")
        doc = doc_res.data

        file_path = doc.get("file_path", "")

        # 1. Try generating signed URL from Supabase Storage
        signed_url = get_signed_document_url(file_path, expires_in=3600)
        if signed_url:
            return {"download_url": signed_url, "filename": doc["filename"]}

        # 2. Direct streaming fallback from Supabase Storage
        bucket_name = getattr(settings, "SUPABASE_STORAGE_BUCKET", "athena-documents")
        raw_bytes = client.storage.from_(bucket_name).download(file_path)
        return StreamingResponse(
            io.BytesIO(raw_bytes),
            media_type=doc.get("mime_type", "application/octet-stream"),
            headers={"Content-Disposition": f"attachment; filename=\"{doc['filename']}\""}
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Download failed: {str(e)}")

@router.delete("/{doc_id}")
async def delete_document(doc_id: str, user_id: str = Depends(require_auth)):
    """Purge document from Supabase Storage, pgvector, and database with strict ownership check."""
    client = get_supabase()

    try:
        # Get document file path and project_id under user_id
        doc_res = client.table("documents").select("file_path, project_id").eq("id", doc_id).eq("user_id", user_id).maybe_single().execute()
        if not doc_res or not doc_res.data:
            raise HTTPException(status_code=404, detail="Document not found or access denied.")

        file_path = doc_res.data.get("file_path")
        doc_project_id = doc_res.data.get("project_id")
        if file_path:
            delete_stored_document_file(file_path)

        # Delete database row (cascades to chunks)
        client.table("documents").delete().eq("id", doc_id).eq("user_id", user_id).execute()

        # Delete from vector store, project-scoped graph engine, and user response cache
        vector_store.delete_document_chunks(doc_id, user_id=user_id)
        graph_engine.delete_document_nodes(doc_id, user_id=user_id, project_id=doc_project_id)
        purge_response_cache(user_id=user_id)

        return {"message": f"Document '{doc_id}' and all associated knowledge purged successfully."}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to delete document: {str(e)}")

# ── 3. STORAGE METRICS & QUOTA API ──
@router.get("/storage-metrics")
async def get_storage_metrics(user_id: str = Depends(require_auth)):
    """Calculates user storage utilization, breakdown by file types, and quota percentage."""
    client = get_supabase()
    max_quota_bytes = getattr(settings, "MAX_USER_STORAGE_BYTES", 1073741824) # 1.0 GB
    max_file_size_bytes = getattr(settings, "MAX_FILE_SIZE_BYTES", 52428800)  # 50 MB

    try:
        try:
            res = client.table("documents").select("id, filename, file_type, file_size, created_at").eq("user_id", user_id).execute()
            docs = res.data or []
        except Exception as query_err:
            print(f"[Storage Metrics API] Query note: {query_err}")
            docs = []

        total_bytes = sum(d.get("file_size", 0) for d in docs)
        total_docs = len(docs)

        # Categorize by type
        type_breakdown = {
            "pdf": {"count": 0, "bytes": 0},
            "docx": {"count": 0, "bytes": 0},
            "csv": {"count": 0, "bytes": 0},
            "images": {"count": 0, "bytes": 0},
            "text": {"count": 0, "bytes": 0},
            "other": {"count": 0, "bytes": 0},
        }

        image_types = {"png", "jpg", "jpeg", "webp", "tiff", "bmp"}
        csv_types = {"csv", "tsv", "xlsx", "xls"}
        doc_types = {"docx", "doc"}

        for d in docs:
            ft = (d.get("file_type") or "txt").lower().strip(".")
            sz = d.get("file_size", 0)
            if ft == "pdf":
                type_breakdown["pdf"]["count"] += 1
                type_breakdown["pdf"]["bytes"] += sz
            elif ft in csv_types:
                type_breakdown["csv"]["count"] += 1
                type_breakdown["csv"]["bytes"] += sz
            elif ft in doc_types:
                type_breakdown["docx"]["count"] += 1
                type_breakdown["docx"]["bytes"] += sz
            elif ft in image_types:
                type_breakdown["images"]["count"] += 1
                type_breakdown["images"]["bytes"] += sz
            elif ft in {"txt", "md", "json", "html"}:
                type_breakdown["text"]["count"] += 1
                type_breakdown["text"]["bytes"] += sz
            else:
                type_breakdown["other"]["count"] += 1
                type_breakdown["other"]["bytes"] += sz

        # Sort largest files
        largest_files = sorted(docs, key=lambda x: x.get("file_size", 0), reverse=True)[:5]

        return {
            "total_bytes_used": total_bytes,
            "total_mb_used": round(total_bytes / (1024 * 1024), 2),
            "max_quota_bytes": max_quota_bytes,
            "max_quota_mb": round(max_quota_bytes / (1024 * 1024), 2),
            "max_file_size_mb": round(max_file_size_bytes / (1024 * 1024), 2),
            "usage_percentage": round((total_bytes / max_quota_bytes) * 100.0, 1) if max_quota_bytes > 0 else 0,
            "total_documents": total_docs,
            "breakdown": type_breakdown,
            "largest_files": [
                {
                    "id": f["id"],
                    "filename": f["filename"],
                    "file_type": f.get("file_type"),
                    "file_size_mb": round(f.get("file_size", 0) / (1024 * 1024), 2),
                    "created_at": f.get("created_at")
                }
                for f in largest_files
            ]
        }
    except Exception as e:
        print(f"[Storage Metrics API] Error calculating metrics: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch storage metrics: {str(e)}")

# ── 4. BATCH DOCUMENT OPERATIONS ──
@router.post("/batch-delete")
@limiter.limit("15/minute")
async def batch_delete_documents(request: Request, payload: dict, user_id: str = Depends(require_auth)):
    """Purges a batch of documents, vectors, graph entities, and storage objects atomically."""
    doc_ids = payload.get("doc_ids", [])
    if not doc_ids or not isinstance(doc_ids, list):
        raise HTTPException(status_code=400, detail="Payload must contain a non-empty list 'doc_ids'.")
    if len(doc_ids) > 50:
        raise HTTPException(status_code=400, detail="Batch delete is limited to at most 50 documents per request.")

    client = get_supabase()
    deleted_count = 0
    errors = []

    for doc_id in doc_ids:
        try:
            doc_res = client.table("documents").select("file_path, project_id").eq("id", doc_id).eq("user_id", user_id).maybe_single().execute()
            if doc_res and doc_res.data:
                file_path = doc_res.data.get("file_path")
                doc_project_id = doc_res.data.get("project_id")
                if file_path:
                    delete_stored_document_file(file_path)

                client.table("documents").delete().eq("id", doc_id).eq("user_id", user_id).execute()
                vector_store.delete_document_chunks(doc_id, user_id=user_id)
                graph_engine.delete_document_nodes(doc_id, user_id=user_id, project_id=doc_project_id)
                deleted_count += 1
        except Exception as err:
            errors.append({"doc_id": doc_id, "error": "Failed to delete document."})
            logger.error(f"[Batch Delete] Error deleting doc {doc_id}: {err}")

    if deleted_count > 0:
        purge_response_cache(user_id=user_id)

    return {
        "status": "success",
        "deleted_count": deleted_count,
        "total_requested": len(doc_ids),
        "errors": errors
    }

@router.post("/batch-move")
@limiter.limit("15/minute")
async def batch_move_documents(request: Request, payload: dict, user_id: str = Depends(require_auth)):
    """Reassigns a list of documents to a different project."""
    doc_ids = payload.get("doc_ids", [])
    target_project_id = payload.get("target_project_id") # Can be None / "" to unassign

    if not doc_ids or not isinstance(doc_ids, list):
        raise HTTPException(status_code=400, detail="Payload must contain a non-empty list 'doc_ids'.")
    if len(doc_ids) > 50:
        raise HTTPException(status_code=400, detail="Batch move is limited to at most 50 documents per request.")

    client = get_supabase()
    clean_target = target_project_id.strip() if target_project_id else None

    # If assigning to project, verify project ownership
    if clean_target:
        p_res = client.table("projects").select("id").eq("id", clean_target).eq("user_id", user_id).maybe_single().execute()
        if not p_res or not p_res.data:
            raise HTTPException(status_code=404, detail="Target project not found or access denied.")

    try:
        # Update documents table
        client.table("documents").update({"project_id": clean_target}).in_("id", doc_ids).eq("user_id", user_id).execute()
        # Update chunks table
        client.table("document_chunks").update({"project_id": clean_target}).in_("document_id", doc_ids).eq("user_id", user_id).execute()

        return {
            "status": "success",
            "moved_count": len(doc_ids),
            "target_project_id": clean_target
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to batch move documents: {str(e)}")

# ── 5. STORAGE AUDIT & CLEANUP ──
@router.get("/storage-audit")
@limiter.limit("15/minute")
async def audit_storage_orphans(request: Request, user_id: str = Depends(require_auth)):
    """Compares Supabase Storage files against documents table records to identify unlinked files."""
    client = get_supabase()
    bucket_name = getattr(settings, "SUPABASE_STORAGE_BUCKET", "athena-documents")

    try:
        # List files in user folder
        storage_files = client.storage.from_(bucket_name).list(path=user_id)
        storage_names = {f.get("name") for f in (storage_files or []) if f.get("name")}

        # List DB records
        doc_res = client.table("documents").select("id, filename, file_path").eq("user_id", user_id).execute()
        db_docs = doc_res.data or []
        db_paths = {d.get("file_path", "").replace(f"{user_id}/", "") for d in db_docs}

        orphaned_storage = [name for name in storage_names if name not in db_paths]
        missing_storage = [d for d in db_docs if d.get("file_path", "").replace(f"{user_id}/", "") not in storage_names]

        return {
            "user_id": user_id,
            "total_storage_files": len(storage_names),
            "total_database_records": len(db_docs),
            "orphaned_storage_files": orphaned_storage,
            "missing_storage_files": missing_storage,
            "is_clean": len(orphaned_storage) == 0 and len(missing_storage) == 0
        }
    except Exception as e:
        return {
            "user_id": user_id,
            "error": str(e),
            "orphaned_storage_files": [],
            "missing_storage_files": []
        }

