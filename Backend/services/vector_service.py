import os
os.environ["TF_ENABLE_ONEDNN_OPTS"] = "0"
os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"
os.environ["TRANSFORMERS_VERBOSITY"] = "error"

import json
import numpy as np
from typing import List, Dict, Any, Optional
from sentence_transformers import SentenceTransformer
from services.supabase_client import get_supabase

from config import settings

class SupabaseVectorStore:
    def __init__(self):
        self._embedder: Optional[SentenceTransformer] = None
        self.embedding_dim = 384
        self.model_name = "all-MiniLM-L6-v2"

    @property
    def embedder(self) -> SentenceTransformer:
        """Lazy-loads and caches the SentenceTransformer model in memory."""
        if self._embedder is None:
            try:
                # Fast 384-dim embedding model (~10ms per query encoding on CPU)
                self._embedder = SentenceTransformer(self.model_name)
            except Exception as e:
                print(f"[Vector Store] Error loading SentenceTransformer '{self.model_name}': {e}")
                # Fallback to direct model instantiate
                self._embedder = SentenceTransformer("sentence-transformers/all-MiniLM-L6-v2")
        return self._embedder

    def generate_embedding(self, text: str) -> List[float]:
        """Generates a 384-dimensional vector embedding for given text."""
        if not text or not text.strip():
            return [0.0] * self.embedding_dim
        vec = self.embedder.encode(text, convert_to_numpy=True, normalize_embeddings=True)
        return vec.tolist()

    def generate_embeddings_batch(self, texts: List[str]) -> List[List[float]]:
        """Generates 384-dimensional vector embeddings for a batch of text chunks."""
        if not texts:
            return []
        embeddings = self.embedder.encode(texts, batch_size=32, convert_to_numpy=True, normalize_embeddings=True)
        return [vec.tolist() for vec in embeddings]

    def add_chunks(self, chunks: List[Dict[str, Any]], user_id: str):
        """
        Embeds and stores document chunks in Supabase pgvector 'document_chunks' table.
        Strictly requires authenticated user_id.
        """
        if not user_id or not str(user_id).strip():
            raise ValueError("user_id is required to store vector chunks in database")
        if not chunks:
            return

        texts = [c.get("content", "") for c in chunks]
        embeddings = self.generate_embeddings_batch(texts)
        uid = str(user_id).strip()

        records = []
        for i, c in enumerate(chunks):
            doc_id = str(c.get("document_id", ""))
            filename = str(c.get("filename", ""))
            record = {
                "id": str(c["id"]),
                "document_id": doc_id,
                "user_id": uid,
                "project_id": str(c.get("project_id", "") or "") or None,
                "chunk_index": int(c.get("chunk_index", i)),
                "content": str(c.get("content", "")),
                "char_count": int(len(c.get("content", ""))),
                "page_number": int(c.get("page_number", 1) or 1),
                "embedding": embeddings[i],
                "metadata": {
                    "document_id": doc_id,
                    "filename": filename,
                    "file_type": str(c.get("file_type", "")),
                    "page_number": int(c.get("page_number", 1) or 1),
                }
            }
            records.append(record)

        try:
            client = get_supabase()
            # Batch upsert into Supabase pgvector table
            res = client.table("document_chunks").upsert(records).execute()
            print(f"[Vector Store] Upserted {len(records)} chunks into Supabase pgvector.")
            return res
        except Exception as e:
            print(f"[Vector Store] Error upserting chunks to Supabase: {e}")
            raise

    def search_similar_chunks(
        self,
        query: str,
        top_k: int = 8,
        target_file: Optional[str] = None,
        project_id: Optional[str] = None,
        user_id: Optional[str] = None,
        target_doc_id: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """
        Executes sub-25ms hybrid vector similarity search using in-process SentenceTransformer + Supabase.
        Strictly isolated by user_id — never falls back to cross-tenant querying.
        """
        if not query or not query.strip() or not user_id or not str(user_id).strip():
            return []

        client = get_supabase()
        results = []
        uid = str(user_id).strip()

        try:
            # 1. Direct Target Document / File Chunks Retrieval
            if target_doc_id or target_file:
                try:
                    q_doc = client.table("document_chunks").select("id, document_id, project_id, chunk_index, content, page_number, metadata").eq("user_id", uid)
                    if target_doc_id:
                        q_doc = q_doc.eq("document_id", target_doc_id).order("chunk_index", desc=False)
                    res_doc = q_doc.limit(200).execute()

                    if res_doc and res_doc.data:
                        if target_doc_id:
                            matched_chunks = res_doc.data
                        else:
                            t_lower = target_file.lower().strip()
                            # Strip extension for flexible stem matching
                            t_stem = t_lower.rsplit(".", 1)[0] if "." in t_lower else t_lower
                            matched_chunks = [
                                c for c in res_doc.data
                                if t_lower in (c.get("metadata", {}).get("filename", "")).lower()
                                or (c.get("metadata", {}).get("filename", "")).lower() in t_lower
                                or (len(t_stem) >= 3 and t_stem in (c.get("metadata", {}).get("filename", "")).lower())
                            ]

                        if matched_chunks:
                            # Sort by chunk_index to ensure logical document reading order
                            matched_chunks.sort(key=lambda c: int(c.get("chunk_index", 0)))
                            query_terms = [t.lower() for t in query.split() if len(t) >= 3]

                            for idx, c in enumerate(matched_chunks):
                                meta = c.get("metadata") or {}
                                fname = meta.get("filename") or target_file or "Document"
                                content_lower = (c.get("content") or "").lower()
                                kw_matches = sum(1 for term in query_terms if term in content_lower)
                                # Base score high so target document is never filtered out
                                base_score = 0.95 if idx == 0 else max(0.85, 0.95 - (idx * 0.01))
                                score = round(min(1.0, base_score + (kw_matches * 0.02)), 3)

                                results.append({
                                    "id": c["id"],
                                    "content": c["content"],
                                    "document_id": c["document_id"],
                                    "filename": fname,
                                    "project_id": c.get("project_id"),
                                    "page_number": c.get("page_number", 1),
                                    "chunk_index": c.get("chunk_index", 0),
                                    "vector_score": score,
                                    "score": score,
                                    "metadata": meta
                                })

                            # If target document found, return all available chunks up to top_k
                            if results:
                                # If specific search terms match some chunks better, prioritize those but keep chunk 0
                                if any(t in query.lower() for t in ["what", "how", "why", "where", "explain", "detail"]):
                                    results.sort(key=lambda x: (x["score"], -x["chunk_index"]), reverse=True)
                                return results[:top_k]
                except Exception as tf_err:
                    print(f"[Vector Store] Note on target document lookup: {tf_err}")

            # 2. Compute in-process normalized query vector (~10ms)
            query_vec_list = self.generate_embedding(query)
            query_vec = np.array(query_vec_list, dtype=np.float32)
            query_norm = np.linalg.norm(query_vec)
            if query_norm > 0:
                query_vec = query_vec / query_norm

            # 3. Try High-Performance PostgreSQL RPC 'match_document_chunks' if registered
            try:
                rpc_params = {
                    "query_embedding": query_vec_list,
                    "match_threshold": 0.0,  # Return all top cosine neighbors
                    "match_count": int(top_k * 3),
                    "filter_project_id": project_id or None,
                    "filter_user_id": uid,
                    "filter_filename": None
                }
                res = client.rpc("match_document_chunks", rpc_params).execute()

                if res and res.data:
                    query_terms = [t.lower() for t in query.split() if len(t) >= 3]
                    for row in res.data:
                        fname = row.get("filename", "")
                        if target_file and target_file.lower() not in fname.lower() and fname.lower() not in target_file.lower():
                            continue

                        raw_sim = row.get("similarity")
                        try:
                            v_score = float(raw_sim) if raw_sim is not None else 0.70
                            if np.isnan(v_score) or np.isinf(v_score):
                                v_score = 0.70
                        except Exception:
                            v_score = 0.70

                        content_lower = (row.get("content") or "").lower()
                        kw_matches = sum(1 for term in query_terms if term in content_lower)
                        kw_boost = min(0.20, kw_matches * 0.05)
                        final_score = round(float(np.clip(v_score + kw_boost, 0.0, 1.0)), 3)

                        results.append({
                            "id": row.get("id"),
                            "content": row.get("content"),
                            "document_id": row.get("document_id"),
                            "filename": fname,
                            "project_id": row.get("project_id"),
                            "page_number": row.get("page_number", 1),
                            "chunk_index": row.get("chunk_index", 0),
                            "vector_score": round(v_score, 3),
                            "score": final_score,
                            "metadata": {
                                "document_id": row.get("document_id"),
                                "filename": fname,
                                "page_number": row.get("page_number", 1)
                            }
                        })
                    if results:
                        results.sort(key=lambda x: x["score"], reverse=True)
                        return results[:top_k]
            except Exception as rpc_err:
                print(f"[Vector Store] RPC match_document_chunks note (falling back to local cosine): {rpc_err}")

            # 4. In-Process Cosine Similarity on candidate chunks from Supabase
            q_builder = client.table("document_chunks").select("id, document_id, project_id, chunk_index, content, page_number, metadata, embedding").eq("user_id", uid)
            if project_id:
                q_builder = q_builder.eq("project_id", project_id)

            table_res = q_builder.limit(max(top_k * 15, 200)).execute()
            # If project_id had 0 chunks, fallback to all user chunks
            if (not table_res or not table_res.data) and project_id:
                table_res = client.table("document_chunks").select("id, document_id, project_id, chunk_index, content, page_number, metadata, embedding").eq("user_id", uid).limit(200).execute()

            if not table_res or not table_res.data:
                return results[:top_k] if results else []

            query_terms = [t.lower() for t in query.split() if len(t) >= 3]
            scored = []

            for row in table_res.data:
                text = row.get("content", "")
                text_lower = text.lower()
                meta = row.get("metadata") or {}
                fname = meta.get("filename", "")
                doc_id = row.get("document_id") or meta.get("document_id", "doc")

                if target_file and target_file.lower() not in fname.lower() and fname.lower() not in target_file.lower():
                    continue

                # Calculate Cosine Similarity
                sim = 0.5
                raw_emb = row.get("embedding")
                if raw_emb is not None:
                    try:
                        if isinstance(raw_emb, str):
                            emb_list = json.loads(raw_emb)
                        else:
                            emb_list = list(raw_emb)
                        c_vec = np.array(emb_list, dtype=np.float32)
                        c_norm = np.linalg.norm(c_vec)
                        if c_norm > 0:
                            sim = float(np.dot(query_vec, c_vec / c_norm))
                            if np.isnan(sim) or np.isinf(sim):
                                sim = 0.5
                    except Exception:
                        sim = 0.5

                kw_matches = sum(1 for term in query_terms if term in text_lower)
                kw_boost = min(0.25, kw_matches * 0.05)
                final_score = round(float(np.clip(sim + kw_boost, 0.0, 1.0)), 3)

                scored.append({
                    "id": row.get("id"),
                    "content": text,
                    "document_id": doc_id,
                    "filename": fname,
                    "project_id": row.get("project_id"),
                    "page_number": row.get("page_number", 1),
                    "chunk_index": row.get("chunk_index", 0),
                    "vector_score": round(sim, 3),
                    "score": final_score,
                    "metadata": {
                        "document_id": doc_id,
                        "filename": fname,
                        "page_number": row.get("page_number", 1)
                    }
                })

            scored.sort(key=lambda x: x["score"], reverse=True)
            return scored[:top_k]

        except Exception as e:
            print(f"[Vector Store] Error during vector search: {e}")
            return results[:top_k] if results else []

    def delete_document_chunks(self, document_id: str, user_id: str):
        """Deletes all chunks for a specific document from Supabase. Strictly requires user_id."""
        if not user_id or not str(user_id).strip():
            raise ValueError("user_id is required to delete document chunks")
        try:
            client = get_supabase()
            res = client.table("document_chunks").delete().eq("document_id", str(document_id)).eq("user_id", str(user_id).strip()).execute()
            return res
        except Exception as e:
            print(f"[Vector Store] Error deleting chunks for document {document_id}: {e}")

    def get_chunk_count(self, user_id: Optional[str] = None) -> int:
        """Returns total vector chunk count in Supabase, returning 0 if table not yet initialized."""
        try:
            client = get_supabase()
            q = client.table("document_chunks").select("id", count="exact")
            if user_id:
                q = q.eq("user_id", str(user_id))
            res = q.execute()
            if hasattr(res, "count") and res.count is not None:
                return res.count
            return len(getattr(res, "data", []) or [])
        except Exception:
            return 0


vector_store = SupabaseVectorStore()
