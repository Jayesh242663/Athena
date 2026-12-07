from fastapi import APIRouter
from config import settings

router = APIRouter(prefix="/api/auth", tags=["Authentication"])

@router.get("/config")
async def get_auth_config():
    """Returns Supabase configuration status for Frontend initialization.
    Returns the URL (public) but only confirms key presence — never returns raw secret keys.
    """
    return {
        "supabase_url": settings.SUPABASE_URL,
        "has_anon_key": bool(settings.SUPABASE_ANON_KEY),
        "is_configured": bool(settings.SUPABASE_URL and settings.SUPABASE_ANON_KEY)
    }
