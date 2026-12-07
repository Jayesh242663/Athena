import os
os.environ["OPENBLAS_NUM_THREADS"] = "1"
os.environ["OMP_NUM_THREADS"] = "1"
os.environ["MKL_NUM_THREADS"] = "1"

import time
import uuid
import secrets
import threading
import logging
from typing import Optional, List, Dict, Any
import numpy as np
import networkx as nx

from config import settings
from services.ingestion import parse_bytes_content, parse_bytes_content_async, create_sliding_chunks
from services.vector_service import vector_store
from services.extraction import extract_knowledge_from_text
from services.file_security import sanitize_filename

import hashlib

logger = logging.getLogger(__name__)

class GuestSession:
    """Ephemeral in-memory sandbox session for an unauthenticated visitor."""
    def __init__(self, token: str, client_id: str = ""):
        self.token: str = token
        self.client_id: str = client_id                   # Hash of IP + Fingerprint
        self.created_at: float = time.time()
        self.last_active: float = time.time()
        self.documents: List[Dict[str, Any]] = []          # [{"id", "filename", "file_type", "chunks_count"}]
        self.chunks: List[Dict[str, Any]] = []             # Flat list of all parsed chunks
        self.embeddings_matrix: Optional[np.ndarray] = None # Shape: (N, 384) normalized float32
        self.graph: nx.Graph = nx.Graph()                  # In-memory session knowledge graph
        self.question_count: int = 0
        self.document_count: int = 0
        self.messages: List[Dict[str, Any]] = []

    def touch(self):
        """Update last active timestamp to keep session alive."""
        self.last_active = time.time()

    def is_expired(self, ttl: Optional[int] = None) -> bool:
        """Checks if session has exceeded TTL inactivity limit."""
        effective_ttl = ttl or getattr(settings, "GUEST_SESSION_TTL", 1800)
        return (time.time() - self.last_active) > effective_ttl

    @property
    def remaining_questions(self) -> int:
        max_q = getattr(settings, "GUEST_MAX_QUESTIONS", 10)
        return max(0, max_q - self.question_count)

    @property
    def remaining_documents(self) -> int:
        max_d = getattr(settings, "GUEST_MAX_DOCUMENTS", 5)
        return max(0, max_d - self.document_count)

    @property
    def expires_in_seconds(self) -> int:
        ttl = getattr(settings, "GUEST_SESSION_TTL", 1800)
        elapsed = time.time() - self.last_active
        return max(0, int(ttl - elapsed))


class GuestSandbox:
    """
    Thread-safe in-memory singleton managing ephemeral guest sessions.
    Guarantees ZERO database operations / zero Supabase writes.
    Includes persistent device & IP ledger to prevent refresh & clear quota bypasses.
    """
    def __init__(self):
        self._sessions: Dict[str, GuestSession] = {}          # token -> GuestSession
        self._client_ledger: Dict[str, Dict[str, Any]] = {}    # client_id -> { total_questions, total_docs, last_seen, active_token }
        self._ip_ledger: Dict[str, Dict[str, Any]] = {}        # client_ip -> { total_questions, total_docs, last_seen, active_token }
        self._fp_ledger: Dict[str, Dict[str, Any]] = {}        # fingerprint -> { total_questions, total_docs, last_seen, active_token }
        self._lock = threading.Lock()

    def compute_client_id(self, client_ip: str, fingerprint: Optional[str] = None) -> str:
        """Computes a deterministic hash identifier combining IP address and hardware fingerprint."""
        raw = f"{client_ip.strip()}_{str(fingerprint or '').strip()}"
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:32]

    def get_client_usage(self, client_ip: str, fingerprint: Optional[str] = None) -> Dict[str, Any]:
        """
        Returns cumulative ledger usage across device fingerprint AND IP address.
        Cross-browser switching on the same machine/network is blocked by matching
        either the device fingerprint or the IP address.
        """
        cid = self.compute_client_id(client_ip, fingerprint)
        clean_ip = client_ip.strip() if client_ip else ""
        clean_fp = str(fingerprint or '').strip()

        with self._lock:
            # 1. Look up ledgers
            cid_entry = self._client_ledger.get(cid, {})
            ip_entry = self._ip_ledger.get(clean_ip, {}) if clean_ip else {}
            fp_entry = self._fp_ledger.get(clean_fp, {}) if clean_fp else {}

            # Cumulative usage is the maximum found across any matching identifier
            q_asked = max(
                cid_entry.get("total_questions", 0),
                ip_entry.get("total_questions", 0),
                fp_entry.get("total_questions", 0)
            )
            d_uploaded = max(
                cid_entry.get("total_documents", 0),
                ip_entry.get("total_documents", 0),
                fp_entry.get("total_documents", 0)
            )

            max_q = getattr(settings, "GUEST_MAX_QUESTIONS", 10)
            max_d = getattr(settings, "GUEST_MAX_DOCUMENTS", 5)

            return {
                "client_id": cid,
                "questions_asked": q_asked,
                "documents_uploaded": d_uploaded,
                "remaining_questions": max(0, max_q - q_asked),
                "remaining_documents": max(0, max_d - d_uploaded),
                "is_locked": q_asked >= max_q,
            }

    def _cap_ledger_locked(self, ledger: Dict[str, Dict[str, Any]], max_entries: int = 5000):
        """Evict oldest ledger entries if size exceeds max_entries (called under lock)."""
        while len(ledger) > max_entries:
            oldest_key = min(ledger.keys(), key=lambda k: ledger[k].get("last_seen", 0))
            del ledger[oldest_key]

    def create_session(
        self,
        client_ip: str = "127.0.0.1",
        fingerprint: Optional[str] = None,
        existing_token: Optional[str] = None
    ) -> GuestSession:
        """
        Creates or reconnects to an ephemeral guest session.
        Enforces dual IP + device fingerprint quota ledger tracking without sharing
        session tokens or uploaded documents across different clients on a shared IP.
        """
        cid = self.compute_client_id(client_ip, fingerprint)
        clean_ip = client_ip.strip() if client_ip else "127.0.0.1"
        clean_fp = str(fingerprint or '').strip()

        with self._lock:
            # 1. Purge expired sessions
            self._purge_expired_locked()

            # 2. Check if existing token is still active in memory AND belongs to this client
            if existing_token and existing_token in self._sessions:
                existing_session = self._sessions[existing_token]
                if not existing_session.is_expired() and (
                    not existing_session.client_id or existing_session.client_id == cid
                ):
                    existing_session.touch()
                    return existing_session

            # 3. Retrieve or initialize ledger entries across all identifiers
            now = time.time()
            self._cap_ledger_locked(self._client_ledger)
            self._cap_ledger_locked(self._ip_ledger)
            self._cap_ledger_locked(self._fp_ledger)

            cid_entry = self._client_ledger.setdefault(cid, {
                "total_questions": 0, "total_documents": 0,
                "first_seen": now, "last_seen": now, "active_token": None
            })
            ip_entry = self._ip_ledger.setdefault(clean_ip, {
                "total_questions": 0, "total_documents": 0,
                "first_seen": now, "last_seen": now, "active_token": None
            })
            fp_entry = self._fp_ledger.setdefault(clean_fp, {
                "total_questions": 0, "total_documents": 0,
                "first_seen": now, "last_seen": now, "active_token": None
            }) if clean_fp else None

            cid_entry["last_seen"] = now
            ip_entry["last_seen"] = now
            if fp_entry:
                fp_entry["last_seen"] = now

            # Sync max cumulative questions and docs across all ledgers
            max_q = max(
                cid_entry["total_questions"],
                ip_entry["total_questions"],
                (fp_entry["total_questions"] if fp_entry else 0)
            )
            max_d = max(
                cid_entry["total_documents"],
                ip_entry["total_documents"],
                (fp_entry["total_documents"] if fp_entry else 0)
            )

            # Ensure all matching ledgers reflect the highest usage count
            cid_entry["total_questions"] = max_q
            cid_entry["total_documents"] = max_d
            ip_entry["total_questions"] = max_q
            ip_entry["total_documents"] = max_d
            if fp_entry:
                fp_entry["total_questions"] = max_q
                fp_entry["total_documents"] = max_d

            # 4. Reconnect ONLY if exact client_id already owns an active session (never share tokens by IP alone)
            exact_token = cid_entry.get("active_token")
            if exact_token and exact_token in self._sessions:
                active_sess = self._sessions[exact_token]
                if not active_sess.is_expired() and active_sess.client_id == cid:
                    active_sess.touch()
                    active_sess.question_count = max(active_sess.question_count, max_q)
                    active_sess.document_count = max(active_sess.document_count, max_d)
                    return active_sess

            # 5. Enforce capacity limit
            limit_max_q = getattr(settings, "GUEST_MAX_QUESTIONS", 10)
            max_sessions = getattr(settings, "GUEST_MAX_SESSIONS", 50)
            if len(self._sessions) >= max_sessions:
                oldest_token = min(self._sessions.keys(), key=lambda t: self._sessions[t].last_active)
                del self._sessions[oldest_token]
                logger.info(f"[Guest Sandbox] Evicted oldest session {oldest_token} due to capacity limit ({max_sessions}).")

            # 6. Create new isolated session with cumulative question/doc counts restored from ledger
            token = secrets.token_urlsafe(32)
            session = GuestSession(token=token, client_id=cid)
            session.question_count = max_q
            session.document_count = max_d

            self._sessions[token] = session
            cid_entry["active_token"] = token
            ip_entry["active_token"] = token
            if fp_entry:
                fp_entry["active_token"] = token

            logger.info(f"[Guest Sandbox] Initialized session {token} for IP {clean_ip} (Questions used: {session.question_count}/{limit_max_q}). Total active: {len(self._sessions)}")
            return session

    def get_session(self, token: Optional[str]) -> Optional[GuestSession]:
        """Retrieve active guest session by token. Returns None if expired or invalid."""
        if not token:
            return None
        with self._lock:
            session = self._sessions.get(token)
            if not session:
                return None
            if session.is_expired():
                del self._sessions[token]
                logger.info(f"[Guest Sandbox] Expired session {token} purged upon access.")
                return None
            session.touch()
            return session

    def destroy_session(self, token: Optional[str]) -> bool:
        """Explicitly purge session data and free memory immediately."""
        if not token:
            return False
        with self._lock:
            if token in self._sessions:
                session = self._sessions.pop(token)
                session.chunks.clear()
                session.graph.clear()
                session.embeddings_matrix = None
                session.documents.clear()
                session.messages.clear()
                logger.info(f"[Guest Sandbox] Explicitly destroyed session {token}.")
                return True
        return False

    async def add_document(self, token: str, filename: str, content_bytes: bytes) -> Dict[str, Any]:
        """
        Parses document bytes, creates chunks, computes embeddings in-process,
        and constructs an in-memory knowledge graph. Zero DB writes.
        """
        session = self.get_session(token)
        if not session:
            raise ValueError("Guest session not found or expired. Please start a new session.")

        max_docs = getattr(settings, "GUEST_MAX_DOCUMENTS", 5)
        if session.document_count >= max_docs:
            raise ValueError(f"Guest upload quota reached (maximum {max_docs} documents).")

        max_size = getattr(settings, "GUEST_MAX_FILE_SIZE", 5 * 1024 * 1024)
        if len(content_bytes) > max_size:
            raise ValueError(f"File exceeds maximum allowed guest size ({max_size // (1024*1024)}MB).")

        clean_filename = sanitize_filename(filename)
        file_ext = clean_filename.split(".")[-1].lower() if "." in clean_filename else "txt"
        doc_id = str(uuid.uuid4())

        # 1. Parse text from bytes with OCR support
        parsed_pages, ocr_meta = await parse_bytes_content_async(content_bytes, file_ext)
        if not parsed_pages:
            raise ValueError("Could not extract any readable text from the uploaded document.")

        # 2. Create chunks
        raw_chunks = create_sliding_chunks(parsed_pages, chunk_size=600, overlap=80)
        if not raw_chunks:
            raise ValueError("Document appears to be empty.")

        chunk_texts = [c["content"] for c in raw_chunks]

        # 3. Compute vector embeddings in-process (MiniLM-L6-v2)
        new_embeddings_list = vector_store.generate_embeddings_batch(chunk_texts)
        new_embeddings = np.array(new_embeddings_list, dtype=np.float32)

        # Normalize rows for cosine dot product
        norms = np.linalg.norm(new_embeddings, axis=1, keepdims=True)
        norms[norms == 0] = 1.0
        new_embeddings = new_embeddings / norms

        # Build chunk records
        new_chunks = []
        for idx, c in enumerate(raw_chunks):
            new_chunks.append({
                "id": f"{doc_id}_{idx}",
                "document_id": doc_id,
                "filename": clean_filename,
                "content": c["content"],
                "page_number": c.get("page", 1),
                "chunk_index": idx,
            })

        # 4. Extract knowledge triplets for in-memory graph
        full_text_sample = "\n".join(chunk_texts[:4])
        try:
            triplets = await extract_knowledge_from_text(full_text_sample)
            entities = triplets.get("entities", [])
            relationships = triplets.get("relationships", [])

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
                ename = ent.get("name")
                if ename:
                    etype = ent.get("type", "Concept")
                    session.graph.add_node(
                        ename,
                        label=ename,
                        type=etype,
                        color=type_colors.get(etype, "#38bdf8"),
                        source_docs=[doc_id]
                    )

            for rel in relationships:
                src = rel.get("source")
                tgt = rel.get("target")
                rtype = rel.get("relation") or rel.get("type") or "relates_to"
                if src and tgt:
                    if not session.graph.has_node(src):
                        session.graph.add_node(src, label=src, type="Concept", color="#38bdf8", source_docs=[doc_id])
                    if not session.graph.has_node(tgt):
                        session.graph.add_node(tgt, label=tgt, type="Concept", color="#38bdf8", source_docs=[doc_id])
                    session.graph.add_edge(src, tgt, relation=rtype, strength=1.0)
        except Exception as e:
            logger.warning(f"[Guest Sandbox] Triplet extraction note for {filename}: {e}")

        # 5. Append to session data structures
        with self._lock:
            session.chunks.extend(new_chunks)
            if session.embeddings_matrix is None:
                session.embeddings_matrix = new_embeddings
            else:
                session.embeddings_matrix = np.vstack([session.embeddings_matrix, new_embeddings])

            doc_meta = {
                "id": doc_id,
                "filename": clean_filename,
                "file_type": file_ext,
                "file_size": len(content_bytes),
                "chunks_count": len(new_chunks),
                "ocr_applied": ocr_meta.get("ocr_applied", False),
                "ocr_engine": ocr_meta.get("ocr_engine"),
                "ocr_confidence": ocr_meta.get("ocr_confidence", 1.0),
            }
            session.documents.append(doc_meta)
            session.document_count += 1
            session.touch()

            # Sync ledgers across client_id, IP, and fingerprint
            now = time.time()
            if session.client_id and session.client_id in self._client_ledger:
                self._client_ledger[session.client_id]["total_documents"] = max(
                    self._client_ledger[session.client_id]["total_documents"],
                    session.document_count
                )
                self._client_ledger[session.client_id]["last_seen"] = now

            for ip, entry in self._ip_ledger.items():
                if entry.get("active_token") == token:
                    entry["total_documents"] = max(entry.get("total_documents", 0), session.document_count)
                    entry["last_seen"] = now

            for fp, entry in self._fp_ledger.items():
                if entry.get("active_token") == token:
                    entry["total_documents"] = max(entry.get("total_documents", 0), session.document_count)
                    entry["last_seen"] = now

        return {
            "document": doc_meta,
            "remaining_uploads": session.remaining_documents,
            "total_chunks": len(session.chunks),
            "graph_nodes": len(session.graph.nodes),
        }

    def search_chunks(self, token: str, query: str, top_k: int = 5) -> List[Dict[str, Any]]:
        """
        Fast in-memory cosine similarity search using NumPy dot product.
        No database or vector store RPC calls.
        """
        session = self.get_session(token)
        if not session or not session.chunks or session.embeddings_matrix is None:
            return []

        if not query or not query.strip():
            return []

        # Generate normalized query vector
        query_vec = np.array(vector_store.generate_embedding(query), dtype=np.float32)
        q_norm = np.linalg.norm(query_vec)
        if q_norm > 0:
            query_vec = query_vec / q_norm

        # Cosine similarity is dot product of normalized vectors
        scores = np.dot(session.embeddings_matrix, query_vec)

        # Get top-k indices
        top_k = min(top_k, len(session.chunks))
        top_indices = np.argsort(scores)[::-1][:top_k]

        results = []
        for idx in top_indices:
            chunk = session.chunks[idx]
            score = float(scores[idx])
            results.append({
                "id": chunk["id"],
                "document_id": chunk["document_id"],
                "filename": chunk["filename"],
                "content": chunk["content"],
                "page_number": chunk["page_number"],
                "score": score,
                "confidence_score": score,
            })
        return results

    def query_subgraph(self, token: str, query: str, max_nodes: int = 15) -> Dict[str, Any]:
        """In-memory knowledge graph lookup matching query tokens and 1-hop neighbors."""
        session = self.get_session(token)
        if not session or not session.graph or len(session.graph.nodes) == 0:
            return {"nodes": [], "edges": []}

        g = session.graph
        query_tokens = set(query.lower().split())
        seed_nodes = []

        for node_id in g.nodes:
            node_str = str(node_id).lower()
            if any(token in node_str or node_str in token for token in query_tokens if len(token) > 3):
                seed_nodes.append(node_id)

        if not seed_nodes:
            # Fall back to top degree nodes in session graph
            seed_nodes = sorted(list(g.nodes), key=lambda n: g.degree(n), reverse=True)[:5]

        subgraph_nodes = set(seed_nodes[:5])
        for node in list(seed_nodes[:5]):
            if g.has_node(node):
                subgraph_nodes.update(list(g.neighbors(node))[:3])

        subgraph_nodes = list(subgraph_nodes)[:max_nodes]
        sub_g = g.subgraph(subgraph_nodes)

        nodes = []
        for n, d in sub_g.nodes(data=True):
            nodes.append({
                "id": str(n),
                "label": str(d.get("label", n)),
                "type": str(d.get("type", "Concept")),
                "color": str(d.get("color", "#38bdf8")),
                "degree": sub_g.degree(n),
            })

        edges = []
        for u, v, d in sub_g.edges(data=True):
            edges.append({
                "from": str(u),
                "to": str(v),
                "relation": str(d.get("relation", "relates_to")),
                "strength": float(d.get("strength", 1.0)),
            })

        return {"nodes": nodes, "edges": edges}

    def increment_question(self, token: str) -> bool:
        """
        Increments the question counter. Returns True if within quota,
        or False if question quota has been exhausted.
        Guarantees quota cannot be bypassed across sessions, refreshes, or browser switches.
        """
        session = self.get_session(token)
        if not session:
            return False

        max_q = getattr(settings, "GUEST_MAX_QUESTIONS", 10)
        with self._lock:
            # 1. Check session counter
            if session.question_count >= max_q:
                return False

            cid = session.client_id
            cid_entry = self._client_ledger.get(cid) if cid else None

            # 2. Check if any connected ledger has reached quota
            if cid_entry and cid_entry.get("total_questions", 0) >= max_q:
                session.question_count = max_q
                return False

            # Search any IP or FP ledgers referencing this token
            for ip, entry in self._ip_ledger.items():
                if entry.get("active_token") == token and entry.get("total_questions", 0) >= max_q:
                    session.question_count = max_q
                    return False

            for fp, entry in self._fp_ledger.items():
                if entry.get("active_token") == token and entry.get("total_questions", 0) >= max_q:
                    session.question_count = max_q
                    return False

            # 3. Increment usage across all matching ledgers
            now = time.time()
            new_q_count = session.question_count + 1

            if cid_entry:
                cid_entry["total_questions"] = max(cid_entry.get("total_questions", 0) + 1, new_q_count)
                cid_entry["last_seen"] = now

            for ip, entry in self._ip_ledger.items():
                if entry.get("active_token") == token:
                    entry["total_questions"] = max(entry.get("total_questions", 0) + 1, new_q_count)
                    entry["last_seen"] = now

            for fp, entry in self._fp_ledger.items():
                if entry.get("active_token") == token:
                    entry["total_questions"] = max(entry.get("total_questions", 0) + 1, new_q_count)
                    entry["last_seen"] = now

            session.question_count = new_q_count
            session.touch()
            return True

    async def migrate_session_to_user(self, token: str, user_id: str, client_ip: str, fingerprint: Optional[str] = None) -> Dict[str, Any]:
        """
        Migrates in-memory session data into persistent storage under authenticated user_id.
        Verifies that caller's IP/fingerprint matches session's client_id to prevent hijacking.
        """
        if not user_id or not str(user_id).strip():
            raise ValueError("user_id is required for account migration")

        session = self.get_session(token)
        if not session:
            raise ValueError("Guest session not found or expired")

        expected_cid = self.compute_client_id(client_ip, fingerprint)
        # Verify ownership / binding
        if session.client_id and session.client_id != expected_cid:
            raise PermissionError("Client fingerprint mismatch: guest session does not belong to this client")

        migrated_docs = 0
        migrated_chunks = 0
        uid = str(user_id).strip()

        # Migrate documents and chunks into Supabase pgvector under user_id
        for doc in session.documents:
            doc_id = doc.get("id")
            fname = sanitize_filename(doc.get("filename", "migrated_doc.txt"))
            doc_chunks = [c for c in session.chunks if c.get("document_id") == doc_id]

            # 1. Insert parent metadata row in documents table BEFORE chunks (satisfies FK constraint)
            doc_persisted = False
            try:
                from services.supabase_client import get_supabase
                client = get_supabase()
                client.table("documents").upsert({
                    "id": doc_id,
                    "user_id": uid,
                    "filename": fname,
                    "file_path": f"{uid}/{doc_id}_{fname}",
                    "file_type": doc.get("file_type", "txt"),
                    "file_size": doc.get("file_size", 0),
                    "status": "indexed",
                    "metadata": {"migrated_from_guest": True}
                }).execute()
                migrated_docs += 1
                doc_persisted = True
            except Exception as err:
                logger.warning(f"Error persisting migrated doc {doc_id}: {err}")

            # 2. Ingest chunks into vector store under authenticated user_id
            if doc_persisted and doc_chunks:
                vector_store.add_chunks(doc_chunks, user_id=uid)
                migrated_chunks += len(doc_chunks)

        # Migrate session graph triplets if any
        if session.graph and len(session.graph.nodes) > 0:
            try:
                from services.graph_service import graph_engine
                triplets = {"entities": [], "relationships": []}
                for n, d in session.graph.nodes(data=True):
                    triplets["entities"].append({
                        "name": str(n),
                        "type": d.get("type", "Concept")
                    })
                for u, v, d in session.graph.edges(data=True):
                    triplets["relationships"].append({
                        "source": str(u),
                        "target": str(v),
                        "relation": d.get("relation", "related_to")
                    })
                graph_engine.add_triplets(triplets, user_id=uid, auto_save=True)
            except Exception as g_err:
                logger.warning(f"Error migrating graph triplets: {g_err}")

        # Destroy ephemeral session after successful migration
        self.destroy_session(token)

        return {
            "success": True,
            "migrated_documents": migrated_docs,
            "migrated_chunks": migrated_chunks,
        }

    def _purge_expired_locked(self) -> int:
        """Internal helper to remove expired sessions (called under lock)."""
        expired_tokens = [t for t, s in self._sessions.items() if s.is_expired()]
        for t in expired_tokens:
            del self._sessions[t]
        return len(expired_tokens)

    def cleanup_expired(self) -> int:
        """Periodic background sweep to purge expired guest sessions."""
        with self._lock:
            count = self._purge_expired_locked()
            if count > 0:
                logger.info(f"[Guest Sandbox] Cleaned up {count} expired guest sessions. Active: {len(self._sessions)}")
            return count


# Singleton instance
guest_sandbox = GuestSandbox()
