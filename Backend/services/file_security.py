import re
import os
import io
import hashlib
import zipfile
from pathlib import Path
from typing import Tuple, Dict, Any, Optional

from config import settings
from services.supabase_client import get_supabase

# Known file magic signatures
MAGIC_SIGNATURES = {
    "pdf": [b"%PDF-"],
    "png": [b"\x89PNG\r\n\x1a\n"],
    "jpg": [b"\xff\xd8\xff"],
    "jpeg": [b"\xff\xd8\xff"],
    "webp": [b"RIFF"],
    "bmp": [b"BM"],
    "tiff": [b"II*\x00", b"MM\x00*"],
    "tif": [b"II*\x00", b"MM\x00*"],
    "docx": [b"PK\x03\x04"],
    "xlsx": [b"PK\x03\x04"],
    "doc": [b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"], # OLECF header
    "xls": [b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"], # OLECF header
}

def sanitize_filename(filename: str) -> str:
    """
    Sanitizes an untrusted user-supplied filename to prevent directory traversal,
    null byte injection, and illegal filesystem characters.
    """
    if not filename:
        return "unnamed_document.txt"

    # Strip null bytes and control characters
    clean = filename.replace("\x00", "").strip()

    # Extract only the basename (strips any leading directory paths like ../ or C:\)
    clean = Path(clean).name

    # Remove dangerous characters (keep alphanumerics, underscores, hyphens, and dots)
    clean = re.sub(r'[^\w\s\.\-]', '_', clean)
    # Collapse multiple spaces or dots
    clean = re.sub(r'\s+', '_', clean)
    clean = re.sub(r'\.{2,}', '.', clean)

    # Strip leading dots (prevent hidden files or empty names)
    clean = clean.lstrip(".")

    if not clean or clean == "":
        return "unnamed_document.txt"

    return clean

def compute_file_sha256(content_bytes: bytes) -> str:
    """Calculates SHA-256 cryptographic checksum of file contents."""
    hasher = hashlib.sha256()
    hasher.update(content_bytes)
    return hasher.hexdigest()

def validate_file_content(content_bytes: bytes, filename: str) -> Tuple[bool, str, str]:
    """
    Validates file extension, size limits, and binary magic bytes.
    Returns: (is_valid: bool, file_ext: str, error_msg: str)
    """
    clean_name = sanitize_filename(filename)
    parts = clean_name.rsplit(".", 1)
    if len(parts) < 2:
        return False, "", "File must have a valid extension (e.g., .pdf, .docx, .csv, .txt)."

    ext = parts[1].lower()
    allowed_exts = set(settings.ALLOWED_FILE_EXTENSIONS)

    if ext not in allowed_exts:
        return False, ext, f"File type '.{ext}' is not supported. Supported types: {', '.join(sorted(allowed_exts))}"

    # 1. Check max single-file size
    max_size = getattr(settings, "MAX_FILE_SIZE_BYTES", 52428800) # 50 MB
    if len(content_bytes) > max_size:
        max_mb = max_size / (1024 * 1024)
        actual_mb = len(content_bytes) / (1024 * 1024)
        return False, ext, f"File size ({actual_mb:.2f} MB) exceeds maximum allowed limit ({max_mb:.0f} MB)."

    if len(content_bytes) == 0:
        return False, ext, "File content is empty (0 bytes)."

    # 2. Magic byte verification for binary formats
    if ext in MAGIC_SIGNATURES:
        signatures = MAGIC_SIGNATURES[ext]
        matches = any(content_bytes.startswith(sig) for sig in signatures)
        if ext == "webp":
            matches = content_bytes.startswith(b"RIFF") and b"WEBP" in content_bytes[:16]

        if not matches:
            return False, ext, f"File content does not match expected binary format for '.{ext}'."

    # 3. ZIP-bomb & compression-ratio guard for OOXML archives (docx, xlsx)
    if ext in {"docx", "xlsx"}:
        try:
            with zipfile.ZipFile(io.BytesIO(content_bytes), "r") as zf:
                infos = zf.infolist()
                if len(infos) > 1000:
                    return False, ext, "Archive exceeds maximum allowed entry count (1000)."
                total_uncompressed = sum(info.file_size for info in infos)
                if total_uncompressed > 100 * 1024 * 1024:
                    return False, ext, "Archive uncompressed size exceeds 100 MB safety limit."
                if len(content_bytes) > 0 and (total_uncompressed / len(content_bytes)) > 100.0:
                    return False, ext, "Archive compression ratio exceeds 100:1 safety limit."
        except zipfile.BadZipFile:
            return False, ext, f"Corrupt or invalid '.{ext}' archive."

    return True, ext, ""

def check_user_storage_quota(user_id: str, incoming_bytes: int) -> Tuple[bool, Dict[str, Any]]:
    """
    Checks whether adding incoming_bytes exceeds the user's total storage quota.
    Returns: (is_allowed: bool, quota_info: dict)
    """
    max_quota = getattr(settings, "MAX_USER_STORAGE_BYTES", 1073741824) # 1.0 GB
    client = get_supabase()

    try:
        res = client.table("documents").select("file_size").eq("user_id", user_id).execute()
        current_used = sum(d.get("file_size", 0) for d in (res.data or []))
    except Exception as err:
        print(f"[File Security] Error checking user storage quota: {err}")
        current_used = 0

    new_total = current_used + incoming_bytes
    is_allowed = new_total <= max_quota

    quota_info = {
        "current_used_bytes": current_used,
        "incoming_bytes": incoming_bytes,
        "new_total_bytes": new_total,
        "new_total_mb": new_total / (1024 * 1024),
        "max_quota_bytes": max_quota,
        "current_used_mb": current_used / (1024 * 1024),
        "max_quota_mb": max_quota / (1024 * 1024),
        "usage_percentage": (new_total / max_quota) * 100.0 if max_quota > 0 else 0,
        "is_exceeded": not is_allowed
    }

    return is_allowed, quota_info

def check_duplicate_file(user_id: str, checksum_sha256: str, project_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """
    Checks if a document with the exact SHA-256 checksum has already been uploaded by this user.
    """
    client = get_supabase()
    try:
        q = client.table("documents").select("id, filename, project_id, created_at").eq("user_id", user_id).eq("metadata->>checksum_sha256", checksum_sha256)
        if project_id:
            q = q.eq("project_id", project_id)
        res = q.maybe_single().execute()
        return res.data if res and res.data else None
    except Exception:
        return None
