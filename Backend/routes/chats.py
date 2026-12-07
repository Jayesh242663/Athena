import time
import uuid
import logging
from fastapi import APIRouter, Request, Depends, HTTPException
from services.supabase_client import get_supabase
from routes.deps import require_auth, get_user_id

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/chats", tags=["Chats"])

@router.get("")
async def get_chat_conversations(request: Request):
    """Fetch all chat conversations for authenticated user from Supabase."""
    user_id = await get_user_id(request)
    if not user_id:
        return []

    client = get_supabase()
    try:
        res = client.table("chat_conversations").select("*").eq("user_id", user_id).order("updated_at", desc=True).execute()
        conversations = res.data or []

        # Format sessions for UI
        sessions = []
        for conv in conversations:
            # Fetch latest messages for each session
            msg_res = client.table("chat_messages").select("*").eq("conversation_id", conv["id"]).eq("user_id", user_id).order("created_at", desc=False).execute()
            messages = msg_res.data or []

            # Unpack structured metadata into UI message format
            ui_messages = []
            for m in messages:
                meta = m.get("metadata") or {}
                ui_messages.append({
                    "id": m["id"],
                    "role": m["role"],
                    "content": m["content"],
                    "mode": m.get("mode", conv.get("mode", "quick")),
                    "modeLabel": meta.get("modeLabel", "Analysis"),
                    "evidence": meta.get("evidence", []),
                    "subgraph": meta.get("subgraph", {"nodes": [], "edges": []}),
                    "chart": meta.get("chart"),
                    "statistics": meta.get("statistics", {}),
                    "timestamp": meta.get("timestamp") or m.get("created_at", "")[:16].replace("T", " "),
                })

            sessions.append({
                "id": conv["id"],
                "title": conv.get("title", "New Chat"),
                "projectId": conv.get("project_id"),
                "mode": conv.get("mode", "quick"),
                "pinned": conv.get("pinned", False),
                "messages": ui_messages,
                "createdAt": conv.get("created_at"),
                "updatedAt": conv.get("updated_at"),
                "updated_at": conv.get("updated_at")
            })

        return sessions
    except Exception as e:
        print(f"[Chats API] Error fetching chat conversations: {e}")
        return []

@router.post("")
async def save_chat_conversation(payload: dict, user_id: str = Depends(require_auth)):
    """Save or update chat conversation & atomic messages in Supabase with ownership verification."""
    client = get_supabase()

    conv_id = payload.get("id") or ("session-" + str(int(time.time() * 1000)))
    title = payload.get("title", "New Chat")
    mode = payload.get("mode", "quick")
    project_id = payload.get("projectId") or None
    pinned = payload.get("pinned", False)
    messages = payload.get("messages", [])
    if not isinstance(messages, list) or len(messages) > 500:
        raise HTTPException(status_code=400, detail="Field 'messages' must be a list of at most 500 items.")
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    try:
        # Verify project ownership if project_id is supplied
        if project_id:
            proj_check = client.table("projects").select("id").eq("id", project_id).eq("user_id", user_id).maybe_single().execute()
            if not proj_check or not proj_check.data:
                raise HTTPException(status_code=403, detail="Target project not found or access denied.")

        # Check ownership if updating an existing conversation
        existing = client.table("chat_conversations").select("user_id").eq("id", conv_id).maybe_single().execute()
        if existing and existing.data and existing.data.get("user_id"):
            if str(existing.data["user_id"]) != str(user_id):
                raise HTTPException(status_code=403, detail="Cannot modify a conversation belonging to another user.")

        # 1. Upsert Conversation record
        conv_record = {
            "id": conv_id,
            "user_id": user_id,
            "project_id": project_id,
            "title": str(title)[:200],
            "mode": str(mode)[:64],
            "pinned": bool(pinned),
            "updated_at": now_iso
        }
        client.table("chat_conversations").upsert(conv_record).execute()

        # 2. Insert or update atomic messages with ownership & timestamp preservation
        if messages:
            candidate_ids = [str(m["id"]) for m in messages if isinstance(m, dict) and m.get("id")]
            existing_msg_map = {}
            if candidate_ids:
                existing_msgs_res = (
                    client.table("chat_messages")
                    .select("id, user_id, conversation_id, created_at")
                    .in_("id", candidate_ids)
                    .execute()
                )
                for row in (existing_msgs_res.data or []):
                    if str(row.get("user_id")) != str(user_id) or str(row.get("conversation_id")) != str(conv_id):
                        raise HTTPException(
                            status_code=403,
                            detail="Cannot modify a message belonging to another conversation or user."
                        )
                    existing_msg_map[str(row["id"])] = row.get("created_at")

            msg_records = []
            for m in messages:
                if not isinstance(m, dict):
                    continue
                m_id = str(m.get("id") or uuid.uuid4())
                metadata = {
                    "modeLabel": m.get("modeLabel"),
                    "evidence": m.get("evidence", []),
                    "subgraph": m.get("subgraph", {}),
                    "chart": m.get("chart"),
                    "statistics": m.get("statistics", {}),
                    "timestamp": m.get("timestamp"),
                }
                msg_records.append({
                    "id": m_id,
                    "conversation_id": conv_id,
                    "user_id": user_id,
                    "role": m.get("role", "user"),
                    "content": m.get("content", ""),
                    "mode": m.get("mode", mode),
                    "metadata": metadata,
                    "created_at": existing_msg_map.get(m_id) or now_iso
                })
            if msg_records:
                client.table("chat_messages").upsert(msg_records).execute()

        return {"id": conv_id, "title": title, "status": "saved"}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[Chats API] Error saving conversation: {e}")
        raise HTTPException(status_code=500, detail="Failed to save chat conversation.")

@router.delete("/{conversation_id}")
async def delete_chat_conversation(conversation_id: str, user_id: str = Depends(require_auth)):
    """Delete a single chat conversation from Supabase (cascades to messages)."""
    client = get_supabase()
    try:
        client.table("chat_conversations").delete().eq("id", conversation_id).eq("user_id", user_id).execute()
        return {"message": f"Conversation '{conversation_id}' deleted."}
    except Exception as e:
        logger.error(f"[Chats API] Error deleting conversation {conversation_id}: {e}")
        raise HTTPException(status_code=500, detail="Failed to delete chat conversation.")

@router.delete("")
async def clear_all_chats(user_id: str = Depends(require_auth)):
    """Clear all chat conversations for the current user."""
    client = get_supabase()
    try:
        client.table("chat_conversations").delete().eq("user_id", user_id).execute()
        return {"message": "All chat sessions cleared successfully."}
    except Exception as e:
        logger.error(f"[Chats API] Error clearing chats: {e}")
        raise HTTPException(status_code=500, detail="Failed to clear chat conversations.")
