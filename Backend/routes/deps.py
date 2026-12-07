import time
import asyncio
import hashlib
import threading
from typing import Optional
from fastapi import Request, HTTPException, status, Depends
from config import settings
from services.supabase_client import verify_token_and_get_user

_AUTH_CACHE: dict[str, tuple[float, dict]] = {}
_AUTH_CACHE_LOCK = threading.Lock()
_AUTH_CACHE_MAX = 500

async def get_current_user(request: Request) -> Optional[dict]:
    """Extracts and verifies Supabase JWT token from Authorization header without blocking the event loop."""
    auth_header = request.headers.get("authorization", "")
    if auth_header.startswith("Bearer "):
        token = auth_header.replace("Bearer ", "").strip()
        if not token:
            return None
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        now = time.time()
        ttl = getattr(settings, "AUTH_TOKEN_CACHE_TTL", 30)

        if ttl > 0:
            with _AUTH_CACHE_LOCK:
                cached = _AUTH_CACHE.get(token_hash)
                if cached and cached[0] > now:
                    return cached[1]
                elif cached:
                    del _AUTH_CACHE[token_hash]

        user = await asyncio.to_thread(verify_token_and_get_user, token)
        if user:
            if ttl > 0:
                with _AUTH_CACHE_LOCK:
                    if len(_AUTH_CACHE) >= _AUTH_CACHE_MAX:
                        oldest_key = min(_AUTH_CACHE.keys(), key=lambda k: _AUTH_CACHE[k][0])
                        del _AUTH_CACHE[oldest_key]
                    _AUTH_CACHE[token_hash] = (now + ttl, user)
            return user
    return None

async def require_auth(request: Request) -> str:
    """Returns authenticated user ID or raises HTTP 401. Use on protected/mutation endpoints."""
    user = await get_current_user(request)
    if user and user.get("id"):
        return str(user["id"])
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required. Please provide a valid session token.",
        headers={"WWW-Authenticate": "Bearer"},
    )

async def get_user_id(request: Request) -> Optional[str]:
    """Returns authenticated user ID, or None for unauthenticated/guest requests."""
    user = await get_current_user(request)
    if user and user.get("id"):
        return str(user["id"])
    return None
