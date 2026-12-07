import os
from typing import Optional
from supabase import create_client, Client
from config import settings

_supabase_admin_client: Optional[Client] = None
_supabase_anon_client: Optional[Client] = None

def get_supabase() -> Client:
    """
    Returns admin Supabase client instance using SERVICE_ROLE_KEY if provided,
    falling back to ANON_KEY. Used for backend operations like vector inserts,
    background jobs, and storage uploads.
    """
    global _supabase_admin_client
    if _supabase_admin_client is None:
        url = settings.SUPABASE_URL or os.environ.get("SUPABASE_URL", "")
        key = (
            settings.SUPABASE_SERVICE_ROLE_KEY
            or os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
            or settings.SUPABASE_ANON_KEY
            or os.environ.get("SUPABASE_ANON_KEY", "")
        )
        if not url or not key:
            raise RuntimeError(
                "Supabase configuration missing! Please provide SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Backend/.env"
            )
        _supabase_admin_client = create_client(url, key)
    return _supabase_admin_client

def get_anon_supabase() -> Client:
    """Returns standard client initialized with anon key."""
    global _supabase_anon_client
    if _supabase_anon_client is None:
        url = settings.SUPABASE_URL or os.environ.get("SUPABASE_URL", "")
        key = settings.SUPABASE_ANON_KEY or os.environ.get("SUPABASE_ANON_KEY", "")
        if not url or not key:
            raise RuntimeError("SUPABASE_URL and SUPABASE_ANON_KEY are required.")
        _supabase_anon_client = create_client(url, key)
    return _supabase_anon_client

def get_user_supabase(access_token: str) -> Client:
    """
    Creates a user-scoped Supabase client that executes queries as the authenticated user,
    enforcing PostgreSQL Row-Level Security (RLS).
    """
    url = settings.SUPABASE_URL or os.environ.get("SUPABASE_URL", "")
    key = settings.SUPABASE_ANON_KEY or os.environ.get("SUPABASE_ANON_KEY", "")
    client = create_client(url, key)
    # Attach user access token
    client.postgrest.auth(access_token)
    return client

def verify_token_and_get_user(access_token: str) -> dict:
    """Verifies JWT with Supabase auth server and returns user payload."""
    try:
        client = get_supabase()
        user_response = client.auth.get_user(access_token)
        if user_response and user_response.user:
            return {
                "id": str(user_response.user.id),
                "email": user_response.user.email,
                "metadata": user_response.user.user_metadata or {},
            }
    except Exception as e:
        print(f"[Supabase Auth] Token verification failed: {e}")
    return None
