from fastapi import Request
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from config import settings

def get_rate_limit_key(request: Request) -> str:
    """Rate limit key that respects trusted reverse-proxy headers only when explicitly enabled."""
    if getattr(settings, "TRUST_PROXY_HEADERS", False):
        forwarded = request.headers.get("x-forwarded-for") or request.headers.get("X-Forwarded-For")
        if forwarded:
            parts = [p.strip() for p in forwarded.split(",") if p.strip()]
            if parts:
                return parts[-1]
        real_ip = request.headers.get("x-real-ip") or request.headers.get("X-Real-IP")
        if real_ip and real_ip.strip():
            return real_ip.strip()
    return get_remote_address(request)

_storage_uri = getattr(settings, "REDIS_URL", "") or "memory://"

# Centralized rate limiter (uses Redis when REDIS_URL is configured, falling back to memory://)
limiter = Limiter(
    key_func=get_rate_limit_key,
    default_limits=["120/minute"],
    storage_uri=_storage_uri,
)
