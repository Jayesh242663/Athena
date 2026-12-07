import logging
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Request, HTTPException, UploadFile, File, Form, Depends, status
from pydantic import BaseModel, Field

from routes.deps import get_current_user, require_auth, get_user_id
from services.personality_engine import personality_engine, PersonalityProfile
from middleware.rate_limit import limiter

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/personalities", tags=["Personality Profiles"])

class CreatePersonalityRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    description: Optional[str] = ""
    system_prompt: str = Field(..., min_length=10)
    traits: Optional[List[str]] = Field(default_factory=list)
    constraints: Optional[List[str]] = Field(default_factory=list)
    icon: Optional[str] = "psychology"
    color: Optional[str] = "#3b82f6"
    markdown_source: Optional[str] = None

class UpdatePersonalityRequest(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=100)
    description: Optional[str] = None
    system_prompt: Optional[str] = Field(None, min_length=10)
    traits: Optional[List[str]] = None
    constraints: Optional[List[str]] = None
    icon: Optional[str] = None
    color: Optional[str] = None
    markdown_source: Optional[str] = None

class ParseMarkdownRequest(BaseModel):
    markdown: str

@router.get("", response_model=List[Dict[str, Any]])
@limiter.limit("60/minute")
async def list_personalities(request: Request):
    """Retrieve all available personality profiles (built-in presets + user's saved custom profiles)."""
    user = await get_current_user(request)
    user_id = str(user["id"]) if user and user.get("id") else None
    
    profiles = personality_engine.get_all_personalities(user_id=user_id)
    return [p.to_dict() for p in profiles]

@router.get("/{personality_id}")
@limiter.limit("60/minute")
async def get_personality(request: Request, personality_id: str):
    """Retrieve a single personality profile by ID."""
    user = await get_current_user(request)
    user_id = str(user["id"]) if user and user.get("id") else None
    
    profile = personality_engine.get_personality_by_id(personality_id, user_id=user_id)
    if not profile:
        raise HTTPException(status_code=404, detail="Personality profile not found.")
    return profile.to_dict()

@router.post("/parse")
@limiter.limit("30/minute")
async def parse_markdown_endpoint(request: Request, payload: ParseMarkdownRequest):
    """Preview/validate a personality markdown file without saving it."""
    if not payload.markdown or not payload.markdown.strip():
        raise HTTPException(status_code=400, detail="Markdown content is required.")
    
    try:
        profile = personality_engine.parse_personality_markdown(payload.markdown)
        return profile.to_dict()
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to parse personality markdown: {str(e)}")

@router.post("/upload")
@limiter.limit("20/minute")
async def upload_personality_file(
    request: Request,
    file: UploadFile = File(...)
):
    """Upload a .md file containing YAML frontmatter to create a custom AI personality.
    
    Strictly reserved for authenticated users.
    """
    user = await get_current_user(request)
    if not user or not user.get("id"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Custom personality upload is strictly reserved for authenticated accounts. Please log in or create an account."
        )
    user_id = str(user["id"])

    if not file.filename.lower().endswith((".md", ".markdown", ".txt")):
        raise HTTPException(status_code=400, detail="Only Markdown (.md) or text files are accepted.")

    try:
        content_bytes = await file.read()
        markdown_text = content_bytes.decode("utf-8", errors="ignore")
        if not markdown_text.strip():
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")

        profile = personality_engine.parse_personality_markdown(markdown_text)
        created_profile = personality_engine.create_personality(profile, user_id=user_id)
        return created_profile.to_dict()
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error uploading personality file: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to upload personality: {str(e)}")

@router.post("")
@limiter.limit("20/minute")
async def create_personality_endpoint(
    request: Request,
    payload: CreatePersonalityRequest
):
    """Create a new custom AI personality profile.
    
    Strictly reserved for authenticated users.
    """
    user = await get_current_user(request)
    if not user or not user.get("id"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Custom personality creation is strictly reserved for authenticated accounts. Please log in."
        )
    user_id = str(user["id"])

    try:
        profile = PersonalityProfile(
            id="",
            name=payload.name,
            description=payload.description or "",
            system_prompt=payload.system_prompt,
            traits=payload.traits or [],
            constraints=payload.constraints or [],
            icon=payload.icon or "psychology",
            color=payload.color or "#3b82f6",
            markdown_source=payload.markdown_source,
            is_preset=False
        )
        created_profile = personality_engine.create_personality(profile, user_id=user_id)
        return created_profile.to_dict()
    except Exception as e:
        logger.error(f"Error creating personality: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to create personality: {str(e)}")

@router.put("/{personality_id}")
@limiter.limit("20/minute")
async def update_personality_endpoint(
    request: Request,
    personality_id: str,
    payload: UpdatePersonalityRequest
):
    """Update an existing custom AI personality profile."""
    user = await get_current_user(request)
    if not user or not user.get("id"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Modifying custom personalities is strictly reserved for authenticated accounts."
        )
    user_id = str(user["id"])

    if personality_id.startswith("preset_"):
        raise HTTPException(status_code=400, detail="Built-in preset personalities cannot be modified.")

    try:
        update_data = {k: v for k, v in payload.dict().items() if v is not None}
        updated = personality_engine.update_personality(personality_id, update_data, user_id=user_id)
        if not updated:
            raise HTTPException(status_code=404, detail="Personality profile not found or access denied.")
        return updated.to_dict()
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error updating personality {personality_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to update personality: {str(e)}")

@router.delete("/{personality_id}")
@limiter.limit("20/minute")
async def delete_personality_endpoint(
    request: Request,
    personality_id: str
):
    """Delete a custom AI personality profile."""
    user = await get_current_user(request)
    if not user or not user.get("id"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Deleting custom personalities is strictly reserved for authenticated accounts."
        )
    user_id = str(user["id"])

    if personality_id.startswith("preset_"):
        raise HTTPException(status_code=400, detail="Built-in preset personalities cannot be deleted.")

    success = personality_engine.delete_personality(personality_id, user_id=user_id)
    if not success:
        raise HTTPException(status_code=404, detail="Personality profile not found or access denied.")
    return {"status": "deleted", "id": personality_id}
