import time
import uuid
from fastapi import APIRouter, Request, Depends, HTTPException
from services.supabase_client import get_supabase
from services.graph_service import graph_engine
from routes.deps import require_auth, get_user_id

router = APIRouter(prefix="/api/projects", tags=["Projects"])

@router.post("")
async def create_project(payload: dict, user_id: str = Depends(require_auth)):
    """Create a new Project container in Supabase."""
    name = payload.get("name")
    if not name or not name.strip():
        raise HTTPException(status_code=400, detail="Field 'name' is required.")

    project_id = "proj-" + str(uuid.uuid4())[:8]
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    p_data = {
        "id": project_id,
        "user_id": user_id,
        "name": name.strip(),
        "description": payload.get("description", "").strip(),
        "color": payload.get("color", "#38bdf8"),
        "created_at": now_iso,
        "updated_at": now_iso
    }

    try:
        client = get_supabase()
        client.table("projects").insert(p_data).execute()
        return p_data
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to create project in Supabase: {str(e)}")

@router.get("")
async def list_projects(request: Request):
    """List all projects for authenticated user with document counts."""
    user_id = await get_user_id(request)
    if not user_id:
        return []

    client = get_supabase()
    try:
        res = client.table("projects").select("*").eq("user_id", user_id).order("created_at", desc=True).execute()
        projects = res.data or []

        result = []
        for p in projects:
            doc_cnt_res = client.table("documents").select("id", count="exact").eq("project_id", p["id"]).eq("user_id", user_id).execute()
            doc_count = doc_cnt_res.count if doc_cnt_res.count is not None else len(doc_cnt_res.data or [])

            result.append({
                "id": p["id"],
                "name": p["name"],
                "description": p.get("description", ""),
                "color": p.get("color", "#38bdf8"),
                "created_at": p.get("created_at", ""),
                "documents_count": doc_count
            })
        return result
    except Exception as e:
        print(f"[Projects API] Error listing projects: {e}")
        return []

@router.delete("/{project_id}")
async def delete_project(project_id: str, user_id: str = Depends(require_auth)):
    """Delete a project and disassociate or cascade its documents."""
    client = get_supabase()
    try:
        client.table("projects").delete().eq("id", project_id).eq("user_id", user_id).execute()
        try:
            graph_engine.clear(user_id=user_id, project_id=project_id)
        except Exception:
            pass
        return {"message": f"Project '{project_id}' deleted successfully."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to delete project: {str(e)}")
