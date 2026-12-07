import io
import os
import uuid
import datetime
from pathlib import Path
from typing import List, Dict, Any, Optional, Tuple
from pypdf import PdfReader
import docx
from services.supabase_client import get_supabase
from config import settings

import asyncio
from services.ocr_engine import ocr_engine

IMAGE_EXTENSIONS = {"png", "jpg", "jpeg", "tiff", "tif", "bmp", "webp"}

async def parse_bytes_content_async(
    content_bytes: bytes,
    file_type: str,
    ocr_enabled: bool = True,
    ocr_language: Optional[str] = None,
    ocr_engine_choice: Optional[str] = None
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """
    Parses text from in-memory byte buffer (PDF, DOCX, Images, TXT, MD, CSV, JSON, HTML).
    Automatically identifies and routes scanned PDFs and images through the OCR Engine.
    Returns: (parsed_pages, ocr_metadata)
    """
    results = []
    clean_type = (file_type or "txt").lower().strip(".")
    ocr_meta = {
        "ocr_applied": False,
        "ocr_engine": None,
        "ocr_confidence": 1.0,
        "ocr_pages_processed": 0,
        "is_scanned": False,
    }

    try:
        # 1. Image Ingestion via OCR
        if clean_type in IMAGE_EXTENSIONS:
            mime = get_mime_type(clean_type)
            ocr_res = await ocr_engine.extract_text_from_image(
                image_bytes=content_bytes,
                language=ocr_language,
                engine=ocr_engine_choice,
                mime_type=mime
            )
            text = ocr_res.get("text", "").strip()
            if text:
                results.append({"text": text, "page": 1})
                ocr_meta["ocr_applied"] = True
                ocr_meta["ocr_engine"] = ocr_res.get("engine", "ocr")
                ocr_meta["ocr_confidence"] = ocr_res.get("confidence", 0.90)
                ocr_meta["ocr_pages_processed"] = 1

        # 2. PDF Processing (Digital vs Scanned)
        elif clean_type == "pdf":
            # Check if PDF is scanned
            is_scanned = ocr_enabled and ocr_engine.is_scanned_pdf(content_bytes)
            ocr_meta["is_scanned"] = is_scanned

            if is_scanned and ocr_enabled:
                scanned_pages = await ocr_engine.extract_text_from_scanned_pdf(
                    pdf_bytes=content_bytes,
                    language=ocr_language,
                    engine=ocr_engine_choice
                )
                if scanned_pages:
                    for p in scanned_pages:
                        if p.get("text", "").strip():
                            results.append({"text": p["text"].strip(), "page": p.get("page", 1)})
                    ocr_meta["ocr_applied"] = True
                    ocr_meta["ocr_pages_processed"] = len(scanned_pages)
                    confidences = [p.get("confidence", 0.85) for p in scanned_pages]
                    ocr_meta["ocr_confidence"] = round(sum(confidences) / max(1, len(confidences)), 2)
                    ocr_meta["ocr_engine"] = scanned_pages[0].get("engine", "ocr") if scanned_pages else "ocr"

            # If not scanned or OCR returned empty, extract digital text with PyPDF
            if not results:
                stream = io.BytesIO(content_bytes)
                reader = PdfReader(stream)
                for page_num, page in enumerate(reader.pages, start=1):
                    text = page.extract_text() or ""
                    if text.strip():
                        results.append({"text": text.strip(), "page": page_num})

        # 3. Microsoft Word (DOCX / DOC)
        elif clean_type in ["docx", "doc"]:
            stream = io.BytesIO(content_bytes)
            doc = docx.Document(stream)
            full_text = []
            for p in doc.paragraphs:
                if p.text.strip():
                    full_text.append(p.text.strip())
            if full_text:
                results.append({"text": "\n".join(full_text), "page": 1})

        # 4. Text-based formats (TXT, MD, CSV, JSON, HTML)
        else:
            text = content_bytes.decode("utf-8", errors="ignore")
            if text.strip():
                results.append({"text": text.strip(), "page": 1})

    except Exception as e:
        print(f"[Ingestion Parser] Warning parsing {clean_type} file: {e}")
        text = content_bytes.decode("utf-8", errors="ignore")
        if text.strip():
            results.append({"text": text.strip(), "page": 1})

    return results, ocr_meta

def parse_bytes_content(content_bytes: bytes, file_type: str) -> List[Dict[str, Any]]:
    """Synchronous parser for text documents and legacy callers."""
    clean_type = (file_type or "txt").lower().strip(".")
    try:
        if clean_type == "pdf":
            reader = PdfReader(io.BytesIO(content_bytes))
            return [{"text": p.extract_text() or "", "page": idx} for idx, p in enumerate(reader.pages, start=1) if (p.extract_text() or "").strip()]
        elif clean_type in ["docx", "doc"]:
            doc = docx.Document(io.BytesIO(content_bytes))
            full_text = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
            return [{"text": "\n".join(full_text), "page": 1}] if full_text else []
        elif clean_type in IMAGE_EXTENSIONS:
            # For synchronous image parsing without event loop, run tesseract directly if available
            try:
                import pytesseract
                from PIL import Image
                img = Image.open(io.BytesIO(content_bytes))
                text = pytesseract.image_to_string(img)
                return [{"text": text.strip(), "page": 1}] if text.strip() else []
            except Exception:
                return []
        else:
            text = content_bytes.decode("utf-8", errors="ignore")
            return [{"text": text.strip(), "page": 1}] if text.strip() else []
    except Exception as e:
        print(f"[Ingestion Synchronous Parser] Warning parsing {clean_type}: {e}")
        text = content_bytes.decode("utf-8", errors="ignore")
        return [{"text": text.strip(), "page": 1}] if text.strip() else []

def create_sliding_chunks(parsed_pages: List[Dict[str, Any]], chunk_size: int = 600, overlap: int = 80) -> List[Dict[str, Any]]:
    """Creates sliding window chunks with page metadata."""
    chunks = []

    for item in parsed_pages:
        text = item["text"]
        page = item["page"]

        if len(text) <= chunk_size:
            chunks.append({"content": text, "page": page})
            continue

        start = 0
        while start < len(text):
            end = start + chunk_size
            chunk_str = text[start:end]
            chunks.append({"content": chunk_str, "page": page})
            start += (chunk_size - overlap)

    return chunks

def get_mime_type(file_ext: str) -> str:
    mime_map = {
        "pdf": "application/pdf",
        "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "doc": "application/msword",
        "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "xls": "application/vnd.ms-excel",
        "txt": "text/plain",
        "md": "text/markdown",
        "csv": "text/csv",
        "tsv": "text/tab-separated-values",
        "json": "application/json",
        "html": "text/plain",  # Serve HTML uploads as plain text to prevent stored XSS
        "png": "image/png",
        "jpg": "image/jpeg",
        "jpeg": "image/jpeg",
        "webp": "image/webp",
        "tiff": "image/tiff",
        "tif": "image/tiff",
        "bmp": "image/bmp",
    }
    return mime_map.get(file_ext.lower().strip("."), "application/octet-stream")

async def save_uploaded_document(
    filename: str,
    content_bytes: bytes,
    user_id: str,
    project_id: Optional[str] = None,
    ocr_enabled: bool = True,
    ocr_engine_choice: Optional[str] = None,
    ocr_language: Optional[str] = None
) -> Dict[str, Any]:
    """
    Uploads raw file to Supabase Storage bucket 'athena-documents',
    creates database row in Supabase 'documents', parses chunks with OCR awareness,
    and returns document record and raw chunks list.
    Strictly requires authenticated user_id.
    """
    if not user_id or not str(user_id).strip():
        raise ValueError("user_id is required for persistent document ingestion")

    # Import file security utilities
    from services.file_security import (
        sanitize_filename,
        validate_file_content,
        compute_file_sha256,
        check_user_storage_quota,
        check_duplicate_file
    )

    clean_filename = sanitize_filename(filename)
    is_valid, file_ext, val_error = validate_file_content(content_bytes, clean_filename)
    if not is_valid:
        raise ValueError(f"File validation failed: {val_error}")

    uid = str(user_id).strip()

    # Check user storage quota
    quota_allowed, quota_info = check_user_storage_quota(uid, len(content_bytes))
    if not quota_allowed:
        raise ValueError(
            f"Storage quota exceeded: Upload of {quota_info['incoming_bytes'] / (1024*1024):.2f} MB would bring total to "
            f"{quota_info['new_total_mb']:.2f} MB, which exceeds your maximum quota of {quota_info['max_quota_mb']:.0f} MB."
        )

    # Compute SHA-256 checksum & detect duplicates
    checksum_sha256 = compute_file_sha256(content_bytes)
    duplicate_doc = check_duplicate_file(uid, checksum_sha256, project_id)
    is_duplicate = bool(duplicate_doc)

    doc_id = str(uuid.uuid4())
    storage_path = f"{uid}/{doc_id}_{clean_filename}"
    mime_type = get_mime_type(file_ext)

    client = get_supabase()

    # 1. Upload file bytes to Supabase Storage Bucket
    try:
        bucket_name = getattr(settings, "SUPABASE_STORAGE_BUCKET", "athena-documents")
        try:
            client.storage.get_bucket(bucket_name)
        except Exception:
            try:
                client.storage.create_bucket(bucket_name, options={"public": False})
            except Exception:
                pass

        client.storage.from_(bucket_name).upload(
            path=storage_path,
            file=content_bytes,
            file_options={"content-type": mime_type, "upsert": "true"}
        )
        print(f"[Supabase Storage] Uploaded '{clean_filename}' to path: {storage_path}")
    except Exception as storage_err:
        print(f"[Supabase Storage] Warning uploading file to cloud storage: {storage_err}")
        raise RuntimeError(f"Failed to upload '{clean_filename}' to Supabase Storage: {storage_err}")

    # 2. Parse in-memory text chunks (with OCR routing)
    parsed_pages, ocr_meta = await parse_bytes_content_async(
        content_bytes=content_bytes,
        file_type=file_ext,
        ocr_enabled=ocr_enabled,
        ocr_language=ocr_language,
        ocr_engine_choice=ocr_engine_choice
    )

    # 3. Insert record into Supabase 'documents' table
    now_iso = datetime.datetime.utcnow().isoformat()
    doc_record = {
        "id": doc_id,
        "user_id": uid,
        "project_id": project_id or None,
        "filename": clean_filename,
        "file_path": storage_path,
        "file_type": file_ext,
        "file_size": len(content_bytes),
        "mime_type": mime_type,
        "status": "processing",
        "metadata": {
            "checksum_sha256": checksum_sha256,
            "is_duplicate": is_duplicate,
            "duplicate_of_id": duplicate_doc["id"] if duplicate_doc else None,
            "ocr_applied": ocr_meta["ocr_applied"],
            "ocr_engine": ocr_meta["ocr_engine"],
            "ocr_confidence": ocr_meta["ocr_confidence"],
            "ocr_pages_processed": ocr_meta["ocr_pages_processed"],
            "is_scanned": ocr_meta["is_scanned"],
        },
        "created_at": now_iso,
        "updated_at": now_iso
    }

    try:
        client.table("documents").upsert(doc_record).execute()
    except Exception as db_err:
        print(f"[Supabase DB] Error inserting document record: {db_err}")
        raise RuntimeError(f"Failed to record document metadata in Supabase DB: {db_err}")

    raw_chunks = create_sliding_chunks(parsed_pages)

    formatted_chunks = []
    for idx, chunk_data in enumerate(raw_chunks):
        chunk_id = f"{doc_id}_c{idx}"
        formatted_chunks.append({
            "id": chunk_id,
            "document_id": doc_id,
            "user_id": uid,
            "project_id": project_id or None,
            "chunk_index": idx,
            "content": chunk_data["content"],
            "page_number": chunk_data["page"],
            "filename": clean_filename,
            "file_type": file_ext,
            "metadata": {
                "ocr_applied": ocr_meta["ocr_applied"],
                "ocr_engine": ocr_meta["ocr_engine"],
            }
        })

    return {
        "document": doc_record,
        "chunks": formatted_chunks,
        "ocr_metadata": ocr_meta
    }

def get_signed_document_url(file_path: str, expires_in: int = 3600) -> Optional[str]:
    """Generates a secure, temporary signed download URL for an uploaded file from Supabase Storage."""
    try:
        client = get_supabase()
        bucket_name = getattr(settings, "SUPABASE_STORAGE_BUCKET", "athena-documents")
        res = client.storage.from_(bucket_name).create_signed_url(
            file_path,
            expires_in=expires_in,
            options={"download": True},
        )
        if res and isinstance(res, dict) and "signedURL" in res:
            return res["signedURL"]
        elif res and hasattr(res, "signed_url"):
            return res.signed_url
        elif isinstance(res, str):
            return res
    except Exception as e:
        print(f"[Supabase Storage] Error generating signed URL for {file_path}: {e}")
    return None

def delete_stored_document_file(file_path: str):
    """Deletes uploaded raw file from Supabase Storage."""
    try:
        client = get_supabase()
        bucket_name = getattr(settings, "SUPABASE_STORAGE_BUCKET", "athena-documents")
        client.storage.from_(bucket_name).remove([file_path])
    except Exception as e:
        print(f"[Supabase Storage] Error removing file {file_path}: {e}")
