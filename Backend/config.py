import os
from pathlib import Path
from pydantic_settings import BaseSettings

BASE_DIR = Path(__file__).resolve().parent

class Settings(BaseSettings):
    BASE_DIR: Path = BASE_DIR
    ENVIRONMENT: str = "production"  # 'development' | 'production' | 'test'
    TRUST_PROXY_HEADERS: bool = False
    LLM_PROVIDER: str = "gemini"
    GEMINI_API_KEY: str = ""
    OPENAI_API_KEY: str = ""
    LLM_MODEL_NAME: str = "gemini-3.5-flash-lite"
    EMBEDDING_PROVIDER: str = "local"
    
    # Reasoning & LLM Performance Settings
    LLM_TEMPERATURE: float = 0.2
    LLM_TOP_K: int = 8
    RESPONSE_CACHE_TTL: int = 600
    MIN_CHUNK_RELEVANCE_SCORE: float = 0.4
    REDIS_URL: str = ""
    AUTH_TOKEN_CACHE_TTL: int = 30
    MAX_OCR_PAGES: int = 20
    MAX_EXTRACTION_CHUNKS: int = 20
    
    # Supabase Cloud Architecture & Authentication Configuration
    SUPABASE_URL: str = ""
    SUPABASE_ANON_KEY: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""
    SUPABASE_STORAGE_BUCKET: str = "athena-documents"

    # Application Info & Lifespan Status
    APP_VERSION: str = "3.0.0"
    APP_START_TIME: float = 0.0

    # Guest Mode Configuration (Phase 3 / Feature 8)
    GUEST_MODE_ENABLED: bool = True
    GUEST_MAX_DOCUMENTS: int = 5
    GUEST_MAX_QUESTIONS: int = 10
    GUEST_SESSION_TTL: int = 1800           # 30 minutes in seconds
    GUEST_MAX_FILE_SIZE: int = 5 * 1024 * 1024 # 5MB limit
    GUEST_MAX_SESSIONS: int = 50            # Memory cap on concurrent sessions
    GUEST_CLEANUP_INTERVAL: int = 300       # 5 minutes background sweep

    # OCR & Multimodal Document Vision Settings (Phase 5 / Feature 6)
    OCR_ENGINE: str = "auto"                    # 'auto' | 'tesseract' | 'vision_api'
    OCR_LANGUAGE: str = "eng"                   # 'eng', 'spa', 'fra', 'deu', 'chi_sim', 'jpn', 'hin'
    OCR_CONFIDENCE_THRESHOLD: float = 0.60      # Minimum confidence before fallback
    TESSERACT_CMD_PATH: str = ""                # Path to tesseract executable if not in system PATH

    # File Management & Storage System Limits (Phase 6)
    MAX_FILE_SIZE_BYTES: int = 50 * 1024 * 1024      # 50 MB per file limit (stress-tested)
    MAX_USER_STORAGE_BYTES: int = 1024 * 1024 * 1024 # 1.0 GB storage quota per user
    ALLOWED_FILE_EXTENSIONS: list[str] = [
        "pdf", "docx", "doc", "txt", "md", "csv", "tsv", "xlsx", "xls", "json", "html",
        "png", "jpg", "jpeg", "webp", "tiff", "bmp"
    ]

    # CORS Configuration (SEC-04)
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000,http://localhost:8000,http://127.0.0.1:8000"
    CORS_ALLOW_REGEX: str = r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$"

    class Config:
        env_file = str(BASE_DIR / ".env")
        env_file_encoding = "utf-8"
        extra = "ignore"

settings = Settings()
