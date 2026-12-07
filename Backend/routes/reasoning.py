from fastapi import APIRouter, Request, HTTPException, Depends
from fastapi.responses import StreamingResponse
from services.reasoning import execute_graph_rag_query, execute_graph_rag_query_stream, generate_chat_title_ai
from services.guardrails import validate_input_query, sanitize_output_response
from routes.deps import require_auth
from middleware.rate_limit import limiter

router = APIRouter(prefix="/api/reason", tags=["Reasoning & Graph-RAG"])

def _validate_top_k(raw_top_k) -> int | None:
    if raw_top_k is None:
        return None
    try:
        k = int(raw_top_k)
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail="Field 'top_k' must be an integer between 1 and 20.")
    if k < 1 or k > 20:
        raise HTTPException(status_code=400, detail="Field 'top_k' must be between 1 and 20.")
    return k

def _validate_history(raw_history) -> list[dict] | None:
    if raw_history is None:
        return None
    if not isinstance(raw_history, list):
        raise HTTPException(status_code=400, detail="Field 'history' must be a list.")
    validated = []
    for item in raw_history[-10:]:
        if not isinstance(item, dict):
            continue
        role = str(item.get("role", "user")).strip().lower()
        if role not in {"user", "assistant"}:
            role = "user"
        content = str(item.get("content", ""))[:2000]
        if role == "user" and content.strip():
            is_safe, guardrail_msg = validate_input_query(content)
            if not is_safe:
                raise HTTPException(status_code=400, detail=guardrail_msg)
        validated.append({"role": role, "content": content})
    return validated

@router.post("/query")
@limiter.limit("30/minute")
async def query_reasoning_engine(request: Request, payload: dict, user_id: str = Depends(require_auth)):
    """Execute Graph-RAG pipeline: returns Answer + Evidence + Subgraph with pgvector search."""
    query = payload.get("query")
    if not query or not isinstance(query, str) or not query.strip():
        raise HTTPException(status_code=400, detail="Field 'query' is required.")
    if len(query) > 10000:
        raise HTTPException(status_code=400, detail="Query length exceeds maximum limit of 10,000 characters.")

    top_k = _validate_top_k(payload.get("top_k"))
    mode = payload.get("mode", "quick")
    history = _validate_history(payload.get("history"))
    project_id = payload.get("project_id")
    response_config = payload.get("response_config")
    personality_id = payload.get("personality_id")

    result = await execute_graph_rag_query(
        query.strip(),
        top_k=top_k,
        mode=mode,
        history=history,
        project_id=project_id,
        user_id=user_id,
        response_config=response_config,
        personality_id=personality_id,
    )
    return result

@router.post("/query/stream")
@limiter.limit("30/minute")
async def query_reasoning_engine_stream(request: Request, payload: dict, user_id: str = Depends(require_auth)):
    """Execute Graph-RAG pipeline with streamed token response."""
    query = payload.get("query")
    if not query or not isinstance(query, str) or not query.strip():
        raise HTTPException(status_code=400, detail="Field 'query' is required.")
    if len(query) > 10000:
        raise HTTPException(status_code=400, detail="Query length exceeds maximum limit of 10,000 characters.")

    top_k = _validate_top_k(payload.get("top_k"))
    mode = payload.get("mode", "quick")
    history = _validate_history(payload.get("history"))
    project_id = payload.get("project_id")
    response_config = payload.get("response_config")
    personality_id = payload.get("personality_id")

    return StreamingResponse(
        execute_graph_rag_query_stream(
            query.strip(),
            top_k=top_k,
            mode=mode,
            history=history,
            project_id=project_id,
            user_id=user_id,
            response_config=response_config,
            personality_id=personality_id,
        ),
        media_type="text/event-stream"
    )

@router.post("/title")
@limiter.limit("20/minute")
async def generate_chat_title_endpoint(request: Request, payload: dict, user_id: str = Depends(require_auth)):
    """Generate proper AI chat title for multi-session chat history."""
    query = str(payload.get("query", ""))[:500]
    answer = str(payload.get("answer", ""))[:1000]
    if query.strip():
        is_safe, guardrail_msg = validate_input_query(query)
        if not is_safe:
            raise HTTPException(status_code=400, detail=guardrail_msg)
    title = await generate_chat_title_ai(query=query, answer_snippet=answer)
    return {"title": sanitize_output_response(title)}
