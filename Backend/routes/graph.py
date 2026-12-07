from fastapi import APIRouter, Request, HTTPException, Depends
from services.graph_service import graph_engine
from services.graph_analysis import analyze_document_for_graphs, generate_graph_data
from services.supabase_client import get_supabase
from routes.deps import get_user_id, require_auth
from middleware.rate_limit import limiter

router = APIRouter(prefix="/api/graph", tags=["Knowledge Graph"])

@router.get("/topology")
async def get_graph_topology(doc_id: str = None, project_id: str = None, request: Request = None):
    """Export knowledge graph nodes and edges for 3D UI visual rendering (GraphPage.jsx)."""
    user_id = await get_user_id(request)
    if not user_id:
        return {"total_nodes": 0, "total_edges": 0, "nodes": [], "edges": []}
    return graph_engine.get_topology(doc_id=doc_id, user_id=user_id, project_id=project_id)

@router.get("/analyze/{doc_id}")
@limiter.limit("10/minute")
async def analyze_document_graphs(request: Request, doc_id: str, user_id: str = Depends(require_auth)):
    """Analyze document data structure and return AI-suggested Chart.js graph configurations with ownership check."""
    client = get_supabase()
    doc_res = client.table("documents").select("id").eq("id", doc_id).eq("user_id", user_id).maybe_single().execute()
    if not doc_res or not doc_res.data:
        raise HTTPException(status_code=404, detail="Document not found or access denied.")

    result = await analyze_document_for_graphs(doc_id)
    if not result:
        raise HTTPException(status_code=404, detail="Document has no analyzable data.")
    return result

@router.post("/generate")
@limiter.limit("30/minute")
async def generate_graph_endpoint(request: Request, payload: dict, user_id: str = Depends(require_auth)):
    """Generate Chart.js-compatible dataset payload for selected graph configuration with ownership check."""
    doc_id = payload.get("doc_id")
    config = payload.get("config")
    if not doc_id or not config:
        raise HTTPException(status_code=400, detail="Fields 'doc_id' and 'config' are required.")

    client = get_supabase()
    doc_res = client.table("documents").select("id").eq("id", doc_id).eq("user_id", user_id).maybe_single().execute()
    if not doc_res or not doc_res.data:
        raise HTTPException(status_code=404, detail="Document not found or access denied.")

    result = await generate_graph_data(doc_id, config)
    return result
