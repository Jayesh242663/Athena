import os
import json
import logging
import threading
from collections import OrderedDict
from typing import Optional, List, Dict, Any
import networkx as nx
from services.supabase_client import get_supabase
from config import settings

logger = logging.getLogger(__name__)
MAX_CACHED_GRAPHS = 100

class SupabaseKnowledgeGraph:
    """
    Multi-tenant, thread-safe Knowledge Graph engine backed by Supabase 'graph_snapshots'.
    Maintains per-user / per-project isolated in-memory NetworkX graphs with LRU eviction.
    """
    def __init__(self):
        self._graphs: OrderedDict[str, nx.Graph] = OrderedDict()
        self._load_failed: set[str] = set()
        self._lock = threading.Lock()

    def _cache_set_locked(self, sid: str, graph: nx.Graph):
        if sid in self._graphs:
            self._graphs.move_to_end(sid)
        self._graphs[sid] = graph
        while len(self._graphs) > MAX_CACHED_GRAPHS:
            evicted_sid, _ = self._graphs.popitem(last=False)
            self._load_failed.discard(evicted_sid)

    def _snapshot_id(self, user_id: Optional[str] = None, project_id: Optional[str] = None) -> str:
        uid = str(user_id or "default")
        pid = str(project_id or "all")
        return f"{uid}_{pid}"

    def _get_graph(self, user_id: Optional[str] = None, project_id: Optional[str] = None) -> nx.Graph:
        """Returns the isolated NetworkX graph for the given user and project, loading from Supabase if needed."""
        sid = self._snapshot_id(user_id, project_id)
        with self._lock:
            if sid not in self._graphs:
                self._load_snapshot(sid, user_id, project_id)
            else:
                self._graphs.move_to_end(sid)
            return self._graphs.get(sid, nx.Graph())

    def _load_snapshot(self, snapshot_id: str, user_id: Optional[str] = None, project_id: Optional[str] = None):
        """Loads a graph snapshot from Supabase 'graph_snapshots' table into memory cache."""
        graph = nx.Graph()
        try:
            client = get_supabase()
            res = client.table("graph_snapshots").select("graph_json").eq("id", snapshot_id).maybe_single().execute()
            if res and res.data and res.data.get("graph_json"):
                data = res.data["graph_json"]
                edges_key = "edges" if "edges" in data else ("links" if "links" in data else "links")
                graph = nx.node_link_graph(data, edges=edges_key)
                logger.info(f"[Knowledge Graph] Loaded topology for '{snapshot_id}' ({len(graph.nodes)} nodes).")
            self._cache_set_locked(snapshot_id, graph)
            self._load_failed.discard(snapshot_id)
        except Exception as e:
            logger.warning(f"[Knowledge Graph] Error loading snapshot '{snapshot_id}' from Supabase (using in-memory fallback, blocking remote overwrite): {e}")
            self._cache_set_locked(snapshot_id, graph)
            self._load_failed.add(snapshot_id)

    @property
    def graph(self) -> nx.Graph:
        """Legacy property accessor for default graph."""
        return self._get_graph()

    @graph.setter
    def graph(self, value: nx.Graph):
        sid = self._snapshot_id()
        with self._lock:
            self._cache_set_locked(sid, value)

    def load_graph(self, user_id: Optional[str] = None, project_id: Optional[str] = None):
        """Loads graph snapshot exclusively from Supabase 'graph_snapshots' table into in-memory NetworkX."""
        sid = self._snapshot_id(user_id, project_id)
        with self._lock:
            self._load_snapshot(sid, user_id, project_id)

    def save_graph(self, user_id: str, project_id: Optional[str] = None):
        """Saves current user graph snapshot to Supabase 'graph_snapshots' table. Strictly requires user_id."""
        if not user_id or not str(user_id).strip():
            raise ValueError("user_id is required to save graph snapshot")

        g = self._get_graph(user_id, project_id)
        if g is None:
            return
        data = nx.node_link_data(g, edges="edges")

        try:
            client = get_supabase()
            uid = str(user_id).strip()
            snapshot_id = self._snapshot_id(uid, project_id)
            if snapshot_id in self._load_failed:
                logger.warning(f"[Knowledge Graph] Skipping Supabase overwrite for '{snapshot_id}' because initial snapshot load failed.")
                return
            payload = {
                "id": snapshot_id,
                "user_id": uid,
                "project_id": project_id or None,
                "graph_json": data,
                "total_nodes": len(g.nodes),
                "total_edges": len(g.edges),
            }
            client.table("graph_snapshots").upsert(payload).execute()
        except Exception as e:
            print(f"[Knowledge Graph] Warning saving graph snapshot to Supabase: {e}")

    def add_triplets(self, triplets: dict, source_doc_id: str = "", user_id: str = "", project_id: Optional[str] = None, auto_save: bool = True):
        """Add entities and relationships into user's isolated in-memory NetworkX graph and sync to Supabase."""
        if not user_id or not str(user_id).strip():
            raise ValueError("user_id is required to add triplets to knowledge graph")

        uid = str(user_id).strip()
        g = self._get_graph(uid, project_id)
        entities = triplets.get("entities", [])
        relationships = triplets.get("relationships", [])

        # Color mapping by entity type for 3D UI
        type_colors = {
          "Person": "#f87171",
          "Organization": "#fb923c",
          "Concept": "#38bdf8",
          "Model": "#c084fc",
          "Product": "#facc15",
          "Event": "#34d399",
          "Location": "#a3e635",
        }

        for ent in entities:
            name = ent.get("name")
            if name:
                etype = ent.get("type", "Concept")
                color = type_colors.get(etype, "#818cf8")
                if not g.has_node(name):
                    g.add_node(
                        name,
                        label=name,
                        type=etype,
                        color=color,
                        source_docs=[source_doc_id] if source_doc_id else []
                    )
                else:
                    current_docs = g.nodes[name].get("source_docs", [])
                    if source_doc_id and source_doc_id not in current_docs:
                        current_docs.append(source_doc_id)
                        g.nodes[name]["source_docs"] = current_docs

        for rel in relationships:
            source = rel.get("source")
            target = rel.get("target")
            rel_type = rel.get("relation") or rel.get("type") or "relates_to"
            if source and target:
                if not g.has_node(source):
                    g.add_node(source, label=source, type="Concept", color="#38bdf8", source_docs=[source_doc_id] if source_doc_id else [])
                if not g.has_node(target):
                    g.add_node(target, label=target, type="Concept", color="#38bdf8", source_docs=[source_doc_id] if source_doc_id else [])
                
                g.add_edge(source, target, relation=rel_type, strength=1.0)

        if auto_save:
            self.save_graph(user_id=user_id, project_id=project_id)

    def get_topology(self, doc_id: Optional[str] = None, user_id: Optional[str] = None, project_id: Optional[str] = None) -> dict:
        """Returns structured nodes and links for 3D force-directed canvas rendering."""
        g = self._get_graph(user_id, project_id)
        
        if doc_id:
            sub_nodes = [n for n, d in g.nodes(data=True) if doc_id in d.get("source_docs", [])]
            sub_g = g.subgraph(sub_nodes)
        else:
            sub_g = g

        nodes = []
        for n, d in sub_g.nodes(data=True):
            nodes.append({
                "id": str(n),
                "label": str(d.get("label", n)),
                "type": str(d.get("type", "Concept")),
                "color": str(d.get("color", "#38bdf8")),
                "degree": sub_g.degree(n),
                "source_docs": d.get("source_docs", [])
            })

        edges = []
        for u, v, d in sub_g.edges(data=True):
            edges.append({
                "from": str(u),
                "to": str(v),
                "relation": str(d.get("relation", "relates_to")),
                "strength": float(d.get("strength", 1.0))
            })

        return {
            "total_nodes": len(nodes),
            "total_edges": len(edges),
            "nodes": nodes,
            "edges": edges
        }

    def get_topology_for_ui(self, doc_id: Optional[str] = None, user_id: Optional[str] = None, project_id: Optional[str] = None) -> dict:
        """Alias for get_topology for UI compatibility."""
        return self.get_topology(doc_id=doc_id, user_id=user_id, project_id=project_id)

    def delete_document_nodes(self, doc_id: str, user_id: str, project_id: Optional[str] = None):
        """Prunes all entity associations for a deleted document in the user's graph."""
        if not user_id or not str(user_id).strip():
            raise ValueError("user_id is required to delete document nodes")

        uid = str(user_id).strip()
        g = self._get_graph(uid, project_id)
        nodes_to_remove = []
        for n, d in g.nodes(data=True):
            docs = d.get("source_docs", [])
            if doc_id in docs:
                docs.remove(doc_id)
                if not docs:
                    nodes_to_remove.append(n)
                else:
                    g.nodes[n]["source_docs"] = docs

        for n in nodes_to_remove:
            if g.has_node(n):
                g.remove_node(n)

        self.save_graph(user_id=uid, project_id=project_id)

    def extract_subgraph_for_query(self, query: str, matched_doc_ids: List[str] = None, max_hops: int = 1, max_nodes: int = 15, user_id: Optional[str] = None, project_id: Optional[str] = None) -> dict:
        """Finds entity subgraphs relevant to query terms and matched documents for reasoning."""
        if not user_id or not str(user_id).strip():
            return {"nodes": [], "edges": []}

        g = self._get_graph(user_id, project_id)
        if not g or len(g.nodes) == 0:
            return {"nodes": [], "edges": []}

        query_tokens = set(query.lower().split())
        seed_nodes = []

        # 1. First priority: match nodes belonging to targeted/matched documents
        if matched_doc_ids:
            matched_set = set(str(d) for d in matched_doc_ids)
            for n, d in g.nodes(data=True):
                node_docs = set(str(doc) for doc in d.get("source_docs", []))
                if matched_set.intersection(node_docs):
                    seed_nodes.append(n)
                    if len(seed_nodes) >= 15:
                        break

        # 2. Match nodes based on query tokens (including >= 3 characters)
        for node_id in g.nodes:
            if node_id in seed_nodes:
                continue
            node_str = str(node_id).lower()
            if any(token in node_str or (len(node_str) >= 3 and node_str in token) for token in query_tokens if len(token) >= 3):
                seed_nodes.append(node_id)
                if len(seed_nodes) >= 20:
                    break

        if not seed_nodes:
            return {"nodes": [], "edges": []}

        subgraph_nodes = set(seed_nodes[:10])
        for node in list(seed_nodes[:10]):
            if g.has_node(node):
                neighbors = list(g.neighbors(node))
                subgraph_nodes.update(neighbors[:4])

        subgraph_nodes = list(subgraph_nodes)[:max_nodes]
        sub_g = g.subgraph(subgraph_nodes)

        nodes = []
        for n, d in sub_g.nodes(data=True):
            nodes.append({
                "id": str(n),
                "label": str(d.get("label", n)),
                "type": str(d.get("type", "Concept")),
                "color": str(d.get("color", "#38bdf8")),
                "degree": sub_g.degree(n)
            })

        edges = []
        for u, v, d in sub_g.edges(data=True):
            edges.append({
                "from": str(u),
                "to": str(v),
                "relation": str(d.get("relation", "relates_to")),
                "strength": float(d.get("strength", 1.0))
            })

        return {"nodes": nodes, "edges": edges}

    def query_subgraph(self, query: Any, max_hops: int = 1, valid_doc_ids: List[str] = None, max_nodes: int = 15, user_id: Optional[str] = None, project_id: Optional[str] = None) -> dict:
        """Compatibility method for reasoning engine."""
        q_str = " ".join(query) if isinstance(query, (list, tuple, set)) else str(query)
        return self.extract_subgraph_for_query(q_str, matched_doc_ids=valid_doc_ids, max_hops=max_hops, max_nodes=max_nodes, user_id=user_id, project_id=project_id)

    def clear(self, user_id: str, project_id: Optional[str] = None):
        """Resets the in-memory knowledge graph for user/project and purges Supabase snapshot(s)."""
        if not user_id or not str(user_id).strip():
            raise ValueError("user_id is required to clear knowledge graph")
        uid = str(user_id).strip()
        with self._lock:
            if project_id is not None:
                sid = self._snapshot_id(uid, project_id)
                self._graphs[sid] = nx.Graph()
                self._load_failed.discard(sid)
            else:
                prefix = f"{uid}_"
                for k in [key for key in self._graphs.keys() if key.startswith(prefix)]:
                    del self._graphs[k]
                for k in [key for key in self._load_failed if key.startswith(prefix)]:
                    self._load_failed.discard(k)
                self._graphs[self._snapshot_id(uid, None)] = nx.Graph()
        try:
            client = get_supabase()
            if project_id is not None:
                snapshot_id = self._snapshot_id(uid, project_id)
                client.table("graph_snapshots").delete().eq("id", snapshot_id).eq("user_id", uid).execute()
            else:
                client.table("graph_snapshots").delete().eq("user_id", uid).execute()
        except Exception as e:
            logger.warning(f"[Knowledge Graph] Error deleting snapshot from Supabase: {e}")

graph_engine = SupabaseKnowledgeGraph()
