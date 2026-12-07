import logging
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Request, HTTPException, Depends, status
from pydantic import BaseModel, Field

from routes.deps import get_current_user, require_auth, get_user_id
from services.performance_tracker import performance_tracker
from middleware.rate_limit import limiter

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/performance", tags=["Performance & Telemetry"])

class UserRatingRequest(BaseModel):
    message_id: str = Field(..., min_length=1, max_length=128)
    rating: int = Field(..., ge=-1, le=5)  # -1 (thumbs down), 0 (unrated), 1 (thumbs up), 2-5 (stars)
    feedback: Optional[str] = Field(default="", max_length=1000)
    conversation_id: Optional[str] = Field(default=None, max_length=128)

@router.post("/rate")
@limiter.limit("60/minute")
async def rate_response_endpoint(
    request: Request,
    payload: UserRatingRequest,
    user_id: str = Depends(require_auth),
):
    """Submit user feedback rating (+1 thumbs up, -1 thumbs down, or 1-5 score) and optional comments."""
    success = performance_tracker.record_user_rating(
        message_id=payload.message_id,
        rating=payload.rating,
        feedback=payload.feedback or "",
        user_id=user_id
    )

    return {
        "status": "success" if success else "recorded_locally",
        "message_id": payload.message_id,
        "rating": payload.rating,
    }

@router.get("/stats")
@limiter.limit("60/minute")
async def get_performance_stats(request: Request, user_id: str = Depends(require_auth)):
    """Retrieve aggregated performance metrics, latency distribution, satisfaction scores, and model rankings."""
    summary = performance_tracker.get_performance_summary(user_id=user_id)
    return summary

@router.get("/recommend")
@limiter.limit("60/minute")
async def get_model_recommendation(
    request: Request,
    mode: str = "quick",
    user_id: str = Depends(require_auth),
):
    """Get the highest performing recommended model for a given reasoning mode."""
    rec = performance_tracker.get_recommended_model(mode=mode, user_id=user_id)
    return rec
