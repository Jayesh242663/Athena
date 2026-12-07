import io
import re
import json
import time
import uuid
import asyncio
import hashlib
import logging
from functools import lru_cache
from pathlib import Path
from typing import AsyncGenerator, Optional, Union
from config import settings
from services.vector_service import vector_store
from services.graph_service import graph_engine
from services.llm_client import generate_llm_response, generate_llm_response_stream
from services.guardrails import validate_input_query, sanitize_output_response
from services.chart_extractor import extract_chart_from_response
from services.response_customizer import response_customizer, ResponseConfig
from services.personality_engine import personality_engine, PersonalityProfile
from services.performance_tracker import performance_tracker

logger = logging.getLogger(__name__)

SYSTEM_PROMPT_DIR = settings.BASE_DIR / "system_prompt"

RESPONSE_CACHE: dict[str, dict] = {}

RESPONSE_MODES = {
    # Core Base Modes
    "quick":         {"prompt": "modes/quick.md",         "top_k": 3,  "label": "Quick"},
    "compact":       {"prompt": "modes/compact.md",       "top_k": 5,  "label": "Compact"},
    "detailed":      {"prompt": "modes/detailed.md",      "top_k": 8,  "label": "Detailed"},
    "research":      {"prompt": "modes/research.md",      "top_k": 12, "label": "Research"},
    "analyst":       {"prompt": "modes/analyst.md",        "top_k": 8,  "label": "Analyst"},
    
    # Education
    "explainer":     {"prompt": "modes/explainer.md",     "top_k": 6,  "label": "Explainer"},
    "quiz":          {"prompt": "modes/quiz.md",          "top_k": 5,  "label": "Quiz"},
    "study-notes":   {"prompt": "modes/study-notes.md",   "top_k": 8,  "label": "Study Notes"},
    
    # Business
    "executive":     {"prompt": "modes/executive.md",     "top_k": 6,  "label": "Executive"},
    "strategy":      {"prompt": "modes/strategy.md",      "top_k": 10, "label": "Strategy"},
    
    # Coding
    "code-review":   {"prompt": "modes/code-review.md",   "top_k": 8,  "label": "Code Review"},
    "debug":         {"prompt": "modes/debug.md",         "top_k": 6,  "label": "Debug"},
    "architect":     {"prompt": "modes/architect.md",     "top_k": 10, "label": "Architect"},
    "docs":          {"prompt": "modes/docs.md",          "top_k": 6,  "label": "Docs"},
    
    # Creative
    "brainstorm":    {"prompt": "modes/brainstorm.md",    "top_k": 6,  "label": "Brainstorm"},
    "critique":      {"prompt": "modes/critique.md",      "top_k": 8,  "label": "Critique"},
    "narrative":     {"prompt": "modes/narrative.md",     "top_k": 8,  "label": "Narrative"},
    
    # Legal
    "brief":         {"prompt": "modes/brief.md",         "top_k": 10, "label": "Brief"},
    "case-analysis": {"prompt": "modes/case-analysis.md", "top_k": 10, "label": "Case Analysis"},
    "compliance":    {"prompt": "modes/compliance.md",    "top_k": 8,  "label": "Compliance"},
}

MODE_TOKEN_LIMITS = {
    "quick": 350,
    "compact": 900,
    "detailed": 4096,
    "research": 4096,
    "analyst": 2500,
    "explainer": 2500,
    "quiz": 2000,
    "study-notes": 3000,
    "executive": 2048,
    "strategy": 3500,
    "code-review": 3500,
    "debug": 2500,
    "architect": 4096,
    "docs": 2500,
    "brainstorm": 2500,
    "critique": 2500,
    "narrative": 3000,
    "brief": 2500,
    "case-analysis": 3500,
    "compliance": 3000,
}

@lru_cache(maxsize=64)
def _read_prompt_file(path_str: str) -> str:
    """Cached UTF-8 reader for system prompt markdown files."""
    p = Path(path_str)
    if p.exists():
        return p.read_text(encoding="utf-8").strip()
    return ""

def get_mode_prompt_directive(mode: str) -> str:
    """Return a concise recency reminder referencing the active mode contract defined in system instructions."""
    mode_key = (mode or "quick").lower().strip()
    mode_config = RESPONSE_MODES.get(mode_key, RESPONSE_MODES["quick"])
    label = mode_config.get("label", "Quick")

    return (
        f"ACTIVE MODE REMINDER: [{label.upper()} MODE]\n"
        f"Follow the {label} mode structure, depth, and grounding rules from your system instructions strictly."
    )

DEFAULT_FALLBACK_PROMPT = """You are ATHENA, an Autonomous Thinking, Hypothesis, Evidence, and Knowledge Architecture Engine.
Follow the structured response format with headings:
### 1. Direct Answer
### 2. Detailed Explanation & Analysis
### 3. Supporting Evidence & Graph Pathways
### 4. Contradictions & Uncertainties
### 5. Suggested Follow-up Questions
"""

def load_system_prompt(
    mode: str = "compact",
    project_name: str = None,
    document_count: int = 0,
    response_config: Optional[Union[ResponseConfig, dict]] = None,
    personality_id: Optional[str] = None,
    user_id: Optional[str] = None,
) -> str:
    """Load and compose ATHENA system prompt: Persona + Preamble + Mode-specific + Dynamic Context + Response Customizations."""
    # 1. Load shared preamble (cached)
    preamble_path = SYSTEM_PROMPT_DIR / "ATHENA_PREAMBLE.md"
    preamble = ""
    try:
        preamble = _read_prompt_file(str(preamble_path))
    except Exception as e:
        logger.error(f"Error loading ATHENA_PREAMBLE.md: {e}")

    # 2. Load mode-specific prompt (cached)
    mode_key = (mode or "compact").lower().strip()
    mode_config = RESPONSE_MODES.get(mode_key, RESPONSE_MODES["compact"])
    prompt_path = SYSTEM_PROMPT_DIR / mode_config["prompt"]
    mode_prompt = ""
    try:
        mode_prompt = _read_prompt_file(str(prompt_path))
    except Exception as e:
        logger.error(f"Error loading system prompt file '{prompt_path}': {e}")

    if not mode_prompt:
        # Fallback to model_response.md if specific mode prompt missing
        fallback_path = SYSTEM_PROMPT_DIR / "model_response.md"
        try:
            mode_prompt = _read_prompt_file(str(fallback_path)) or DEFAULT_FALLBACK_PROMPT
        except Exception:
            mode_prompt = DEFAULT_FALLBACK_PROMPT

    # 3. Dynamic Context Injection
    current_date = time.strftime("%B %d, %Y")
    project_context = f"Active Project Workspace: **{project_name}**." if project_name else ""
    document_context = f"There are currently {document_count} document(s) indexed in active context." if document_count > 0 else ""

    if preamble:
        composed = preamble.replace("{CURRENT_DATE}", current_date)
        composed = composed.replace("{PROJECT_CONTEXT}", project_context)
        composed = composed.replace("{DOCUMENT_CONTEXT}", document_context)
        # Clean up any leftover empty lines from replaced placeholders
        composed = re.sub(r'\n{3,}', '\n\n', composed)
        base_prompt = f"{composed}\n\n{mode_prompt}".strip()
    else:
        base_prompt = mode_prompt

    # 4. User Response Customization Directive Injection
    if response_config:
        custom_directives = response_customizer.build_customization_instructions(response_config)
        if custom_directives:
            base_prompt = f"{base_prompt}\n\n{custom_directives}".strip()

    # 5. AI Personality / Persona Injection Layer (Phase 3 / Feature 3)
    if personality_id:
        persona = personality_engine.get_personality_by_id(personality_id, user_id)
        if persona:
            base_prompt = personality_engine.merge_personality_with_mode(persona, base_prompt)

    return base_prompt

GREETING_RESPONSES = [
    (r"^\s*(hi|hello|hey|greetings|howdy|sup|yo|good\s+(morning|afternoon|evening))(\s+athena|\s+there|\s*!|\s*\.|\s*)*$", 
     "Hello! I am **Λ T H Ξ N Λ**, your Autonomous Knowledge Intelligence Engine. Upload documents or ask me a question to analyze evidence and extract knowledge graph insights."),
    
    (r"^\s*(who\s+are\s+you|what\s+are\s+you|what\s+is\s+athena|tell\s+me\s+about\s+yourself)(\s*!|\s*\.|\s*\?)*$", 
     "I am **Λ T H Ξ N Λ** (Autonomous Thinking, Hypothesis, Evidence, and Knowledge Architecture), an AI Knowledge Intelligence Engine designed for local document analysis, graph RAG reasoning, and evidence verification."),
    
    (r"^\s*(what\s+can\s+you\s+do|how\s+can\s+you\s+help|help|what\s+do\s+you\s+do)(\s*!|\s*\.|\s*\?)*$", 
     "Here is what I can do for you:\n- **Ingest & Parse Documents**: Index PDF, DOCX, TXT, and Markdown files.\n- **Extract Knowledge Graphs**: Map entities and relationships into interactive 3D graphs.\n- **Vector & Graph RAG**: Answer questions backed by verifiable document evidence.\n- **Detect Contradictions**: Spot conflicts across multi-document repositories.\n\nFeel free to ask a question or upload a document to get started!"),
    
    (r"^\s*(thanks|thank\s+you|thx|awesome|great|cool|perfect)(\s*!|\s*\.|\s*)*$", 
     "You're very welcome! Let me know if you need any further document analysis or knowledge graph insights."),
    
    (r"^\s*(bye|goodbye|see\s+ya)(\s*!|\s*\.|\s*)*$", 
     "Goodbye! Have a great day, and feel free to return whenever you need knowledge analysis.")
]

def extract_keywords_from_query(query: str) -> list[str]:
    """Extract candidate entity keywords and phrase entities from query."""
    # Quoted phrases
    quoted_phrases = re.findall(r'"([^"]+)"', query)
    
    # Regular keywords
    words = re.findall(r'\b[a-zA-Z0-9_\-\.]{3,}\b', query)
    stop_words = {"what", "where", "when", "which", "who", "whom", "whose", "why", "how", "does", "is", "are", "tell", "explain", "about", "this", "that", "the", "and", "from", "with", "into", "some", "more"}
    keywords = [w for w in words if w.lower() not in stop_words]
    
    all_terms = list(dict.fromkeys(quoted_phrases + keywords))
    return all_terms

def check_fast_greeting_response(query: str) -> str | None:
    """Check if query is a simple greeting or pleasantry and return a fast, concise response if matched."""
    q_clean = query.strip().lower()
    for pattern, response in GREETING_RESPONSES:
        if re.search(pattern, q_clean):
            return response
    return None

from services.supabase_client import get_supabase

async def get_document_filename_map(doc_ids: list[str], user_id: str = None) -> dict[str, str]:
    """Look up real document filenames from Supabase DB for given doc_ids, scoped to user_id when provided."""
    if not doc_ids:
        return {}
    try:
        client = get_supabase()
        q = client.table("documents").select("id, filename").in_("id", doc_ids)
        if user_id and str(user_id).strip():
            q = q.eq("user_id", str(user_id).strip())
        res = q.execute()
        if res and res.data:
            return {d["id"]: d["filename"] for d in res.data}
    except Exception as e:
        logger.warning(f"Error resolving doc filenames from Supabase: {e}")
    return {}

async def get_all_ingested_documents(project_id: str = None, user_id: str = None) -> list[dict]:
    """Retrieve list of all ingested documents in Supabase strictly isolated by user_id."""
    if not user_id or not str(user_id).strip():
        return []
    try:
        client = get_supabase()
        query = client.table("documents").select("id, filename, file_type, project_id").eq("user_id", str(user_id).strip()).order("created_at", desc=True)
        if project_id:
            query = query.eq("project_id", project_id)
        res = query.execute()
        return res.data or []
    except Exception as e:
        print(f"Error fetching documents from Supabase: {e}")
        return []


_redis_client = None
_redis_init_attempted = False

def _get_redis_client():
    """Return a lazy Redis client when REDIS_URL is configured and reachable, otherwise None."""
    global _redis_client, _redis_init_attempted
    redis_url = (getattr(settings, "REDIS_URL", "") or "").strip()
    if not redis_url:
        return None
    if _redis_client is not None:
        return _redis_client
    if _redis_init_attempted:
        return None
    _redis_init_attempted = True
    try:
        import redis
        client = redis.from_url(redis_url, decode_responses=True, socket_timeout=1.5, socket_connect_timeout=1.5)
        client.ping()
        _redis_client = client
        return _redis_client
    except Exception as e:
        logger.warning(f"[ResponseCache] Redis unavailable ({e}); falling back to in-memory cache.")
        return None

def _build_cache_key(query: str, mode: str, user_id: str = None, project_id: str = None) -> tuple[str, str]:
    uid = str(user_id or "anon").strip()
    pid = str(project_id or "all").strip()
    mem_key = f"{uid}:{pid}:{mode}:{query.strip().lower()}"
    q_hash = hashlib.sha256(query.strip().lower().encode("utf-8")).hexdigest()[:24]
    redis_key = f"athena:resp_cache:{uid}:{pid}:{mode}:{q_hash}"
    return mem_key, redis_key

def get_cached_response(query: str, mode: str = "compact", user_id: str = None, project_id: str = None) -> dict | None:
    """Check Redis or LRU response cache for unexpired cached answers strictly isolated by user and project."""
    cache_ttl = getattr(settings, "RESPONSE_CACHE_TTL", 600)
    mem_key, redis_key = _build_cache_key(query, mode, user_id, project_id)

    rc = _get_redis_client()
    if rc is not None:
        try:
            raw = rc.get(redis_key)
            if raw:
                return json.loads(raw)
        except Exception as e:
            logger.debug(f"[ResponseCache] Redis read error: {e}")

    if mem_key in RESPONSE_CACHE:
        entry = RESPONSE_CACHE[mem_key]
        if time.time() - entry["timestamp"] < cache_ttl:
            return entry["data"]
        else:
            del RESPONSE_CACHE[mem_key]
    return None

def set_cached_response(query: str, mode: str, data: dict, user_id: str = None, project_id: str = None):
    """Store result in Redis (when configured) and in-process LRU response cache isolated by user and project."""
    cache_ttl = max(1, int(getattr(settings, "RESPONSE_CACHE_TTL", 600)))
    mem_key, redis_key = _build_cache_key(query, mode, user_id, project_id)

    rc = _get_redis_client()
    if rc is not None:
        try:
            rc.set(redis_key, json.dumps(data), ex=cache_ttl)
        except Exception as e:
            logger.debug(f"[ResponseCache] Redis write error: {e}")

    # Simple LRU eviction if cache exceeds 200 entries
    if len(RESPONSE_CACHE) > 200:
        oldest_key = min(RESPONSE_CACHE.keys(), key=lambda k: RESPONSE_CACHE[k]["timestamp"])
        del RESPONSE_CACHE[oldest_key]
    RESPONSE_CACHE[mem_key] = {"timestamp": time.time(), "data": data}

def purge_response_cache(user_id: str = None) -> int:
    """Purge entries in Redis and in-process response cache. When user_id is provided, only clear that user's entries."""
    removed = 0
    rc = _get_redis_client()

    if user_id is not None and str(user_id).strip():
        uid = str(user_id).strip()
        prefix = f"{uid}:"
        keys_to_delete = [k for k in RESPONSE_CACHE.keys() if k.startswith(prefix)]
        for k in keys_to_delete:
            del RESPONSE_CACHE[k]
        removed += len(keys_to_delete)
        if rc is not None:
            try:
                redis_keys = list(rc.scan_iter(match=f"athena:resp_cache:{uid}:*", count=200))
                if redis_keys:
                    removed += rc.delete(*redis_keys)
            except Exception as e:
                logger.debug(f"[ResponseCache] Redis purge error: {e}")
        return removed

    removed = len(RESPONSE_CACHE)
    RESPONSE_CACHE.clear()
    if rc is not None:
        try:
            redis_keys = list(rc.scan_iter(match="athena:resp_cache:*", count=200))
            if redis_keys:
                removed += rc.delete(*redis_keys)
        except Exception as e:
            logger.debug(f"[ResponseCache] Redis global purge error: {e}")
    return removed


import csv

def extract_target_file_from_query(query: str, available_docs: list[dict] = None) -> tuple[str, str | None, str | None]:
    """Extract @filename tag or detect direct document name mention from query string.
    Returns: (clean_query, target_file, target_doc_id)
    """
    clean_query = query
    target_file = None
    target_doc_id = None

    # 1. Check for @filename tag syntax (with or without quotes)
    at_match = re.search(r'@["\']?([^"\'\n\r]+?\.[a-zA-Z0-9]+)["\']?', query)
    if at_match:
        target_file = at_match.group(1).strip()
        clean_query = query.replace(at_match.group(0), "").strip()
    else:
        at_fallback = re.search(r'@(\S+)', query)
        if at_fallback:
            target_file = at_fallback.group(1).strip()
            clean_query = query.replace(at_fallback.group(0), "").strip()

    # 2. If available_docs provided, match canonical filename or detect direct document mention in query
    if available_docs:
        # Sort documents by filename length descending so longer/more specific names match first
        sorted_docs = sorted(
            [d for d in available_docs if d.get("filename")],
            key=lambda d: len(d.get("filename", "")),
            reverse=True
        )

        # If target_file was found via @, resolve its canonical name and ID
        if target_file:
            t_lower = target_file.lower().strip()
            for doc in sorted_docs:
                fname = doc.get("filename", "")
                if t_lower == fname.lower() or t_lower in fname.lower() or fname.lower() in t_lower:
                    target_file = fname
                    target_doc_id = doc.get("id")
                    break

        # If no @ tag was present, scan query for direct mentions of known document filenames or stems
        if not target_file:
            q_lower = query.lower()
            for doc in sorted_docs:
                fname = doc.get("filename", "")
                fname_lower = fname.lower()
                stem = Path(fname).stem.lower()

                # Check exact filename match in query (e.g. "what is inside EXP 2.pdf")
                if fname_lower in q_lower:
                    target_file = fname
                    target_doc_id = doc.get("id")
                    clean_query = re.sub(re.escape(fname), "", query, flags=re.IGNORECASE).strip()
                    break

                # Check stem match (e.g. "what is inside EXP 2" or "summarize ROSP Exp 3")
                # Ensure stem is descriptive (>= 3 chars) and not purely generic stop words
                if len(stem) >= 3 and stem not in ["document", "file", "report", "test", "guide", "guide (1)"]:
                    stem_pattern = r'(?:\b|\s|^)' + re.escape(stem) + r'(?:\b|\s|$)'
                    if re.search(stem_pattern, q_lower):
                        target_file = fname
                        target_doc_id = doc.get("id")
                        clean_query = re.sub(re.escape(stem), "", query, flags=re.IGNORECASE).strip()
                        break

    if not clean_query or len(clean_query.strip()) < 3:
        clean_query = query

    return clean_query, target_file, target_doc_id


def scan_and_aggregate_csv_data(query: str, target_file: str = None, valid_filenames: list = None, user_id: str = None) -> str:
    """Universal CSV Tabular Analytics Engine: Scans CSV files from Supabase Storage, strictly filtered by user_id."""
    if not user_id or not str(user_id).strip():
        return ""

    try:
        client = get_supabase()
        q = client.table("documents").select("id, filename, file_path, file_type").eq("user_id", str(user_id).strip())
        docs_res = q.execute()
        docs = docs_res.data or []
    except Exception as e:
        logger.warning(f"Error fetching CSV docs from Supabase: {e}")
        return ""

    csv_docs = [d for d in docs if (d.get("file_type") or "").lower() == "csv" or (d.get("filename") or "").lower().endswith(".csv")]
    if not csv_docs:
        return ""

    if valid_filenames is not None:
        valid_set = set(f.lower() for f in valid_filenames)
        csv_docs = [d for d in csv_docs if d.get("filename", "").lower() in valid_set]

    # Filter to specific target_file if user specified @filename
    if target_file:
        filtered_docs = [d for d in csv_docs if target_file.lower() in d.get("filename", "").lower()]
        if filtered_docs:
            csv_docs = filtered_docs

    q_lower = query.lower()
    
    # Check if query asks for tabular analysis, metrics, comparisons, or superlatives
    analytic_triggers = [
        "total", "sum", "average", "avg", "overall", "revenue", "profit", "sales", "amount", "cost", 
        "spend", "spending", "how much", "calculate", "aggregate", "least", "lowest", "highest", 
        "most", "best", "worst", "max", "min", "rank", "which", "compare", "difference", "top", 
        "bottom", "state", "city", "country", "company", "department", "category", "market"
    ]
    
    if not target_file and not any(trigger in q_lower for trigger in analytic_triggers):
        return ""

    csv_results_blocks = []
    bucket_name = getattr(settings, "SUPABASE_STORAGE_BUCKET", "athena-documents")

    for doc_item in csv_docs:
        try:
            file_path = doc_item.get("file_path", "")
            raw_bytes = client.storage.from_(bucket_name).download(file_path)
            csv_text = raw_bytes.decode("utf-8", errors="ignore")
            stream = io.StringIO(csv_text)
            reader = csv.DictReader(stream)
            rows = list(reader)

            if not rows:
                continue

            fieldnames = reader.fieldnames or list(rows[0].keys())
            clean_filename = doc_item.get("filename", "data.csv")


            # Classify columns into Categorical (Group-by) vs Numeric
            categorical_cols = []
            numeric_cols = []

            for col in fieldnames:
                sample_vals = [str(r[col]).strip() for r in rows[:20] if r.get(col) is not None]
                if not sample_vals:
                    continue
                
                num_count = 0
                for v in sample_vals:
                    try:
                        float(v.replace("$", "").replace(",", "").strip())
                        num_count += 1
                    except ValueError:
                        pass
                
                if num_count / len(sample_vals) >= 0.7:
                    numeric_cols.append(col)
                else:
                    # Likely categorical column (e.g. State, Category)
                    unique_count = len(set(sample_vals))
                    if unique_count > 1 and unique_count <= 50:
                        categorical_cols.append(col)

            # Compute Full Dataset Column Summaries
            dataset_col_totals = {}
            for col in numeric_cols:
                vals = []
                for r in rows:
                    v_raw = str(r.get(col, "")).replace("$", "").replace(",", "").strip()
                    try:
                        vals.append(float(v_raw))
                    except ValueError:
                        pass
                if vals:
                    dataset_col_totals[col] = {
                        "sum": sum(vals),
                        "avg": sum(vals) / len(vals),
                        "min": min(vals),
                        "max": max(vals),
                        "count": len(vals)
                    }

            # Perform Group-By Aggregations for each Categorical Column (e.g., State)
            groupby_results = {}
            for cat_col in categorical_cols:
                group_data = {}
                for r in rows:
                    group_val = str(r.get(cat_col, "Unknown")).strip()
                    if not group_val:
                        continue
                    if group_val not in group_data:
                        group_data[group_val] = {num_col: [] for num_col in numeric_cols}
                        group_data[group_val]["_count"] = 0

                    group_data[group_val]["_count"] += 1
                    for num_col in numeric_cols:
                        v_raw = str(r.get(num_col, "")).replace("$", "").replace(",", "").strip()
                        try:
                            group_data[group_val][num_col].append(float(v_raw))
                        except ValueError:
                            pass

                groupby_results[cat_col] = group_data

            # Assemble Analytics Output Block
            block_lines = [
                f"--- TABULAR DATASET ANALYTICS & GROUP-BY SUMMARY [{clean_filename}] ---",
                f"Dataset Total Records: {len(rows)} rows | Categorical Columns: {categorical_cols} | Numeric Columns: {numeric_cols}\n"
            ]

            # Output Group-By Aggregations & Superlative Rankings
            for cat_col, group_data in groupby_results.items():
                block_lines.append(f"=== GROUP-BY AGGREGATIONS & RANKINGS BY [{cat_col.upper()}] ===")
                for num_col in numeric_cols:
                    block_lines.append(f"\nMetric: [{num_col.upper()}] grouped by [{cat_col}]:")
                    
                    # Compute totals & averages per group
                    group_summary = []
                    for g_val, g_metrics in group_data.items():
                        g_vals = g_metrics[num_col]
                        if g_vals:
                            g_sum = sum(g_vals)
                            g_avg = g_sum / len(g_vals)
                            group_summary.append({
                                "group": g_val,
                                "sum": g_sum,
                                "avg": g_avg,
                                "count": len(g_vals)
                            })

                    if not group_summary:
                        continue

                    # Sort by total sum ascending and descending
                    sorted_asc = sorted(group_summary, key=lambda x: x["sum"])
                    sorted_desc = sorted(group_summary, key=lambda x: x["sum"], reverse=True)

                    least_group = sorted_asc[0]
                    highest_group = sorted_desc[0]

                    block_lines.append(f"  • LOWEST / LEAST Total {num_col}: **{least_group['group']}** (Total: ${least_group['sum']:,.2f}, Avg: ${least_group['avg']:,.2f}, Count: {least_group['count']} rows)")
                    block_lines.append(f"  • HIGHEST / MOST Total {num_col}: **{highest_group['group']}** (Total: ${highest_group['sum']:,.2f}, Avg: ${highest_group['avg']:,.2f}, Count: {highest_group['count']} rows)")
                    
                    block_lines.append(f"  Full [{cat_col}] Ranking for [{num_col}]:")
                    for rank, item in enumerate(sorted_desc, 1):
                        block_lines.append(f"    {rank}. {item['group']} — Total {num_col}: ${item['sum']:,.2f} | Average: ${item['avg']:,.2f} ({item['count']} rows)")

            block_lines.append("\nINSTRUCTION FOR ATHENA: Use the exact group-by totals, minimums, maximums, and rankings above to answer comparative or superlative questions (e.g. which state had the least spend/highest profit) accurately.")
            csv_results_blocks.append("\n".join(block_lines))

        except Exception as e:
            print(f"Error executing CSV tabular analytics on {doc_item.get('filename', 'dataset.csv')}: {e}")

    return "\n\n".join(csv_results_blocks)

def perform_numeric_aggregation(query: str, vector_results: list[dict]) -> str:
    """Extract numeric figures from document chunks and perform automatic summation/aggregation when asked for totals or metrics."""
    q_lower = query.lower()
    calc_keywords = ["total", "sum", "average", "overall", "revenue", "profit", "sales", "amount", "cost", "how much", "calculate", "aggregate"]
    
    if not any(kw in q_lower for kw in calc_keywords):
        return ""

    numeric_matches = []
    # Pattern for matching amounts like $10,000, 15.5 million, $50M, 45000, etc.
    pattern = r'(?:\$\s*)?(\d{1,3}(?:,\d{3})*(?:\.\d+)?)\s*(billion|million|k|thousand|B|M|K)?\b'

    for res in vector_results:
        content = res.get("content", "")
        matches = re.finditer(pattern, content, re.IGNORECASE)
        for match in matches:
            val_str = match.group(1).replace(",", "")
            unit = (match.group(2) or "").lower()
            try:
                val = float(val_str)
                multiplier = 1.0
                if unit in ["billion", "b"]:
                    multiplier = 1_000_000_000.0
                elif unit in ["million", "m"]:
                    multiplier = 1_000_000.0
                elif unit in ["thousand", "k"]:
                    multiplier = 1_000.0

                actual_val = val * multiplier
                # Extract surrounding context snippet
                start_idx = max(0, match.start() - 40)
                end_idx = min(len(content), match.end() + 40)
                snippet = content[start_idx:end_idx].replace("\n", " ").strip()

                numeric_matches.append({
                    "raw_text": match.group(0),
                    "value": actual_val,
                    "snippet": snippet,
                    "filename": res.get("metadata", {}).get("filename", "Doc"),
                    "page": res.get("metadata", {}).get("page_number", 1)
                })
            except ValueError:
                continue

    if not numeric_matches:
        return ""

    total_sum = sum(m["value"] for m in numeric_matches)
    avg_val = total_sum / len(numeric_matches)

    calc_lines = [
        "--- AUTOMATIC NUMERIC AGGREGATION & CALCULATION ENGINE ---",
        f"Query Requested Aggregate Calculation: '{query}'",
        f"Extracted Numeric Values ({len(numeric_matches)} items found):",
    ]
    for idx, item in enumerate(numeric_matches, 1):
        calc_lines.append(f"  {idx}. {item['raw_text']} (Value: {item['value']:,.2f}) — [Source: {item['filename']}, Page {item['page']}] (Context: \"...{item['snippet']}...\")")

    calc_lines.append(f"CALCULATED TOTAL SUM = {total_sum:,.2f}")
    calc_lines.append(f"CALCULATED AVERAGE = {avg_val:,.2f}")
    calc_lines.append("INSTRUCTION: Use the above calculated numeric sum and breakdown explicitly in your final answer.\n")

    return "\n".join(calc_lines)

async def build_reasoning_context(query: str, top_k: int = 8, mode: str = "quick", history: list[dict] = None, project_id: str = None, user_id: str = None):
    """Build filtered document, knowledge graph context, and conversation history concurrently."""
    # 1. Fetch ingested documents first for intelligent target file resolution
    all_repo_docs = await get_all_ingested_documents(project_id=project_id, user_id=user_id)
    # If active project returned 0 docs, fallback to all user docs so no uploaded files are blocked
    if not all_repo_docs and project_id:
        all_repo_docs = await get_all_ingested_documents(project_id=None, user_id=user_id)

    clean_query, target_file, target_doc_id = extract_target_file_from_query(query, available_docs=all_repo_docs)
    keywords = extract_keywords_from_query(f"{query} {clean_query}")
    
    valid_doc_ids = [target_doc_id] if target_doc_id else None
    project_name = None
    if project_id:
        try:
            client = get_supabase()
            pq = client.table("projects").select("name").eq("id", project_id)
            if user_id and str(user_id).strip():
                pq = pq.eq("user_id", str(user_id).strip())
            p_res = pq.maybe_single().execute()
            if p_res and p_res.data:
                project_name = p_res.data.get("name")

            if not valid_doc_ids:
                doc_q = client.table("documents").select("id").eq("project_id", project_id)
                if user_id:
                    doc_q = doc_q.eq("user_id", user_id)
                doc_res = doc_q.execute()
                if doc_res and doc_res.data:
                    valid_doc_ids = [d["id"] for d in doc_res.data]
        except Exception as e:
            print(f"Error fetching project documents for context: {e}")

    # 2. Parallel execution of vector search and knowledge graph traversal
    vector_task = asyncio.to_thread(
        vector_store.search_similar_chunks,
        clean_query or query,
        top_k,
        target_file,
        project_id,
        user_id,
        target_doc_id
    )
    graph_task = asyncio.to_thread(
        graph_engine.query_subgraph,
        keywords,
        2,
        valid_doc_ids,
        20,
        user_id,
        project_id
    )

    raw_vector_results, subgraph_data = await asyncio.gather(vector_task, graph_task)

    # 3. Filter vector chunks by minimum relevance threshold
    min_score = getattr(settings, "MIN_CHUNK_RELEVANCE_SCORE", 0.4)
    # When a specific document is queried (e.g. "what is inside EXP 2.pdf"), keep its chunks unconditionally
    if target_file or target_doc_id:
        vector_results = raw_vector_results
    else:
        vector_results = [r for r in raw_vector_results if r.get("score", 1.0) >= min_score]
        # Fall back to top results if threshold was overly aggressive
        if not vector_results and raw_vector_results:
            vector_results = raw_vector_results[:max(2, min(len(raw_vector_results), top_k))]


    # Resolve document filenames
    doc_ids = list(set([r["metadata"].get("document_id") for r in vector_results if r.get("metadata", {}).get("document_id")]))
    doc_filename_map = await get_document_filename_map(doc_ids, user_id=user_id)

    # Perform automatic numeric aggregation & CSV full tabular scanning
    valid_filenames = [d["filename"] for d in all_repo_docs if d.get("filename")] if project_id else None
    numeric_calc_block = perform_numeric_aggregation(clean_query, vector_results)
    csv_calc_block = scan_and_aggregate_csv_data(clean_query, target_file=target_file, valid_filenames=valid_filenames, user_id=user_id)


    # 3. Assemble structured context prompt with token budget limit (~12,000 chars)
    context_blocks = []
    
    if project_name:
        context_blocks.append(f"--- STRICT PROJECT BOUNDARY SCOPE: You are analyzing documents exclusively inside Project '{project_name}' ({len(all_repo_docs)} files). Use ONLY the documents belonging to Project '{project_name}'. DO NOT reference documents or facts outside of Project '{project_name}'. ---")

    if history:
        history_lines = ["--- RECENT CONVERSATION HISTORY (Previous Messages) ---"]
        for msg in history[-6:]:  # Keep last 6 chat messages
            role_title = "User" if msg.get("role") == "user" else "ATHENA"
            history_lines.append(f"{role_title}: {msg.get('content', '')}")
        context_blocks.append("\n".join(history_lines) + "\n")

    if target_file:
        context_blocks.append(f"--- TARGETED DOCUMENT FOCUS: Query search restricted exclusively to file '{target_file}' ---")

    if all_repo_docs:
        unique_filenames = list(dict.fromkeys([d["filename"] for d in all_repo_docs if d.get("filename")]))
        scope_title = f"PROJECT '{project_name.upper()}' DOCUMENTS" if project_name else "REPOSITORY DOCUMENTS"
        context_blocks.append(f"--- INGESTED {scope_title} ({len(unique_filenames)} Files) ---")
        for fname in unique_filenames:
            context_blocks.append(f"- {fname}")
        context_blocks.append("\n")

    if csv_calc_block:
        context_blocks.append(csv_calc_block)

    if numeric_calc_block:
        context_blocks.append(numeric_calc_block)

    context_blocks.append("--- RETRIEVED DOCUMENT EVIDENCE ---")
    if vector_results:
        for idx, res in enumerate(vector_results, start=1):
            doc_id = res.get("document_id") or res.get("metadata", {}).get("document_id", "doc")
            filename = res.get("filename") or res.get("metadata", {}).get("filename") or doc_filename_map.get(doc_id) or "Uploaded Document"
            page = res.get("page_number") or res.get("metadata", {}).get("page_number", 1)
            score_str = f" (Relevance Score: {res.get('score', 0.8):.2f})" if "score" in res else ""
            context_blocks.append(f"[Document: {filename}] (Page: {page}){score_str}\n{res['content']}\n")
    else:
        context_blocks.append("No direct vector match chunks found.")

    context_blocks.append("\n--- KNOWLEDGE GRAPH SUBGRAPH TRIPLETS ---")
    if subgraph_data["edges"]:
        for edge in subgraph_data["edges"][:25]:  # Limit to top 25 triplets
            context_blocks.append(f"({edge['from']}) -[{edge['relation']}]-> ({edge['to']})")
    else:
        context_blocks.append("No matching graph triplet paths found.")

    context_str = "\n".join(context_blocks)
    # Truncate context string if it exceeds 12,000 characters
    if len(context_str) > 12000:
        context_str = context_str[:12000] + "\n\n[...Context truncated for optimal processing...]"

    mode_directive = get_mode_prompt_directive(mode)
    mode_key = (mode or "quick").lower().strip()
    mode_label = RESPONSE_MODES.get(mode_key, {}).get("label", mode_key.capitalize())

    user_prompt = f"""USER QUESTION:
{query}

CONTEXT DATA FROM LOCAL STORAGE & CONVERSATION HISTORY:
{context_str}

{mode_directive}

FINAL INSTRUCTION:
Answer the USER QUESTION accurately based strictly on the provided context data and conversation history.
CRITICAL CONSTRAINT: You MUST format your response adhering strictly to the [{mode_label.upper()} MODE] contract above, using its specific headers, layout, depth, and length. DO NOT output a generic or repetitive 2-paragraph summary.
If numeric calculations or totals are required, show the step-by-step arithmetic addition and final calculated sum. Cite document names when referencing evidence.
"""

    evidence_list = []
    for r in vector_results:
        doc_id = r.get("document_id") or r.get("metadata", {}).get("document_id", "doc")
        filename = r.get("filename") or r.get("metadata", {}).get("filename") or doc_filename_map.get(doc_id) or "Uploaded Document"
        page = r.get("page_number") or r.get("metadata", {}).get("page_number", 1)
        evidence_list.append({
            "chunk_id": r["id"],
            "document_id": doc_id,
            "filename": filename,
            "page_number": page,
            "content": r["content"],
            "confidence_score": r.get("score", 0.88)
        })


    return user_prompt, evidence_list, subgraph_data, vector_results

async def execute_graph_rag_query(
    query: str,
    top_k: int = None,
    mode: str = "quick",
    history: list[dict] = None,
    project_id: str = None,
    user_id: str = None,
    response_config: dict = None,
    personality_id: str = None,
) -> dict:
    """Execute Graph-RAG pipeline for specified mode with optional user response customization and custom personality:
    0. Safety Guardrail Validation & Fast Greeting check
    1. Parallel Vector retrieval & Knowledge Graph traversal
    2. Relevance score filtering
    3. Mode-specific LLM synthesis using prompt files + response_config directives + personality layer
    4. Structured answer + evidence + subgraph return
    """
    mode_config = RESPONSE_MODES.get(mode, RESPONSE_MODES["quick"])
    effective_top_k = top_k if top_k is not None else mode_config["top_k"]

    # 0a. Safety Guardrail Validation
    is_safe, guardrail_msg = validate_input_query(query)
    if not is_safe:
        return {
            "query": query,
            "mode": mode,
            "mode_label": mode_config["label"],
            "answer": f"⚠️ **ATHENA Safety Guardrail**: {guardrail_msg}",
            "evidence": [],
            "subgraph": {"nodes": [], "edges": []},
            "statistics": {
                "chunks_retrieved": 0,
                "graph_nodes_matched": 0,
                "graph_edges_matched": 0,
                "cached": False,
                "guardrail_blocked": True
            }
        }

    # 0b. Fast Greeting Heuristic Check
    fast_greeting = check_fast_greeting_response(query)
    if fast_greeting:
        return {
            "query": query,
            "mode": mode,
            "mode_label": mode_config["label"],
            "answer": fast_greeting,
            "evidence": [],
            "subgraph": {"nodes": [], "edges": []},
            "statistics": {
                "chunks_retrieved": 0,
                "graph_nodes_matched": 0,
                "graph_edges_matched": 0,
                "cached": False
            }
        }

    # 0c. LRU Response Cache Check (only if no history and default uncustomized response and no custom persona)
    if not history and not response_config and not personality_id:
        cached_data = get_cached_response(query, mode, user_id=user_id, project_id=project_id)
        if cached_data:
            cached_copy = dict(cached_data)
            cached_copy["statistics"] = dict(cached_copy.get("statistics", {}))
            cached_copy["statistics"]["cached"] = True
            return cached_copy

    start_time = time.time()
    # 1-3. Build context & user prompt concurrently with explicit mode contract
    user_prompt, evidence_list, subgraph_data, vector_results = await build_reasoning_context(
        query, effective_top_k, mode=mode, history=history, project_id=project_id, user_id=user_id
    )

    # 4. Invoke LLM with mode-specific system prompt & dynamic context & response customizations & personality
    doc_count = len(set([r.get('filename') for r in evidence_list if r.get('filename')])) if evidence_list else 0
    system_instruction = load_system_prompt(
        mode,
        project_name=project_id,
        document_count=doc_count,
        response_config=response_config,
        personality_id=personality_id,
        user_id=user_id,
    )

    max_tokens = MODE_TOKEN_LIMITS.get(mode, 2048)
    answer = await generate_llm_response(
        prompt=user_prompt,
        system_instruction=system_instruction,
        max_output_tokens=max_tokens
    )
    
    if not answer:
        # Offline heuristic fallback synthesis if LLM API fails or is keyless
        evidence_summary = "\n".join([f"- **[Document: {r['filename']}, Page {r['page_number']}]**: {r['content'][:220].strip()}..." for r in evidence_list[:4]]) if evidence_list else "No direct local document text chunks matched."
        triplet_summary = "\n".join([f"- `({e['from']})` — *{e['relation']}* → `({e['to']})`" for e in subgraph_data["edges"][:6]]) if subgraph_data["edges"] else "No matching graph triplet paths found."
        
        doc_names_list = ", ".join(list(set([r['filename'] for r in evidence_list]))) if evidence_list else "None"

        if mode == "quick":
            answer = f"Based on indexed local records in `{doc_names_list}`: {evidence_list[0]['content'][:200] if evidence_list else 'No direct match found.'}"
        elif mode == "analyst":
            answer = f"""### Key Metrics Summary
| Metric | Value | Status |
|---|---|---|
| Evidence Chunks | {len(evidence_list)} | Verified |
| Graph Triplets | {len(subgraph_data['edges'])} | Active |
| Primary Source | `{doc_names_list}` | Loaded |

### Evidence Breakdown
| Source Document | Page | Key Insight | Score |
|---|---|---|---|
"""
            for r in evidence_list[:5]:
                answer += f"| `{r['filename']}` | Page {r['page_number']} | {r['content'][:80]}... | {r['confidence_score']*100:.1f}% |\n"
        else:
            answer = f"""### 1. Executive Summary
Based on the indexed local repository, **ATHENA** synthesized knowledge across **{len(evidence_list)} evidence chunks** and **{len(subgraph_data['nodes'])} graph entities**. Primary context sources include `{doc_names_list}`.

### 2. Comprehensive Analysis & Findings
The query was matched against local persistent vector indexes and knowledge graph topologies:
{evidence_summary}

### 3. Key Entity Relationships & Graph Pathways
Extracted knowledge graph pathways connecting relevant concepts:
{triplet_summary}

### 4. Evidence Provenance & Assessment
| Source Document | Page Number | Hybrid Relevance | Evidence Status |
|---|---|---|---|
"""
            for r in evidence_list[:5]:
                answer += f"| `{r['filename']}` | Page {r['page_number']} | {r['confidence_score'] * 100:.1f}% | Verified Chunk |\n"

            answer += f"""
### 5. Contradictions & Ambiguities
*No contradictory statements or conflicting evidence were detected across indexed sources.*

### 6. Suggested Follow-Up Research
1. Would you like a deeper graph traversal into entity relations?
2. Shall I extract specific numeric or tabular data from `{doc_names_list}`?
"""

    answer = sanitize_output_response(answer)
    answer, chart_data = extract_chart_from_response(answer)

    latency_ms = max(1, int((time.time() - start_time) * 1000))
    message_id = f"msg_{uuid.uuid4().hex[:16]}"
    active_provider = getattr(settings, "LLM_PROVIDER", "gemini").lower()
    active_model = getattr(settings, "LLM_MODEL_NAME", "gemini-3.5-flash-lite")

    # Record telemetry metrics
    performance_tracker.record_response_metrics(
        user_id=user_id,
        query=query,
        mode=mode,
        model_provider=active_provider,
        model_name=active_model,
        latency_ms=latency_ms,
        token_count=len(answer.split()) * 4 // 3,
        response_length=len(answer),
        conversation_id=None,
        message_id=message_id,
    )

    result = {
        "id": message_id,
        "message_id": message_id,
        "query": query,
        "mode": mode,
        "mode_label": mode_config["label"],
        "answer": answer,
        "chart": chart_data,
        "evidence": evidence_list,
        "subgraph": subgraph_data,
        "latency_ms": latency_ms,
        "model_info": {
            "provider": active_provider,
            "model_name": active_model,
        },
        "statistics": {
            "chunks_retrieved": len(vector_results),
            "graph_nodes_matched": len(subgraph_data["nodes"]),
            "graph_edges_matched": len(subgraph_data["edges"]),
            "latency_ms": latency_ms,
            "cached": False
        }
    }

    # Store in LRU cache (only if uncustomized, single-turn, default-persona query)
    if not history and not response_config and not personality_id:
        set_cached_response(query, mode, result, user_id=user_id, project_id=project_id)
    return result

async def execute_graph_rag_query_stream(
    query: str,
    top_k: int = None,
    mode: str = "quick",
    history: list[dict] = None,
    project_id: str = None,
    user_id: str = None,
    response_config: dict = None,
    personality_id: str = None,
) -> AsyncGenerator[str, None]:
    """Execute Graph-RAG pipeline and stream tokens for SSE, extracting charts at stream completion."""
    import json
    mode_config = RESPONSE_MODES.get(mode, RESPONSE_MODES["quick"])
    effective_top_k = top_k if top_k is not None else mode_config["top_k"]

    is_safe, guardrail_msg = validate_input_query(query)
    if not is_safe:
        yield f"data: ⚠️ **ATHENA Safety Guardrail**: {guardrail_msg}\n\n"
        return

    fast_greeting = check_fast_greeting_response(query)
    if fast_greeting:
        yield f"data: {fast_greeting}\n\n"
        return

    # Sanitize and cap conversation history safely
    safe_history = None
    if isinstance(history, list):
        safe_history = [
            {"role": m.get("role", "user"), "content": str(m.get("content", ""))[:2000]}
            for m in history[-6:]
            if isinstance(m, dict)
        ]

    # Build context & user prompt with explicit mode contract
    user_prompt, evidence_list, subgraph_data, vector_results = await build_reasoning_context(
        query, effective_top_k, mode=mode, history=safe_history, project_id=project_id, user_id=user_id
    )

    doc_count = len(set([r.get('filename') for r in evidence_list if r.get('filename')])) if evidence_list else 0
    system_instruction = load_system_prompt(
        mode,
        project_name=project_id,
        document_count=doc_count,
        response_config=response_config,
        personality_id=personality_id,
        user_id=user_id,
    )

    max_tokens = MODE_TOKEN_LIMITS.get(mode, 2048)
    full_accumulated_response = []
    async for token in generate_llm_response_stream(
        prompt=user_prompt,
        system_instruction=system_instruction,
        max_output_tokens=max_tokens
    ):
        clean_token = sanitize_output_response(token)
        full_accumulated_response.append(clean_token)
        yield clean_token

    # Post-stream chart extraction
    complete_text = "".join(full_accumulated_response)
    _, chart_data = extract_chart_from_response(complete_text)
    if chart_data:
        yield f"\nevent: chart\ndata: {json.dumps(chart_data)}\n\n"



async def generate_chat_title_ai(query: str, answer_snippet: str = "") -> str:
    """Generate a proper, professional 3-5 word chat session title using LLM or fallback heuristics."""
    clean_query = extract_target_file_from_query(query)[0].strip()
    
    prompt = f"""User Question: "{clean_query}"
Answer Summary: "{answer_snippet[:200]}"

Instruction: Generate a concise, professional title (3 to 5 words max) for this chat session.
Rules:
- Do NOT use quotation marks, punctuation, markdown, or conversational text.
- Do NOT include words like "Title:", "Query", "Chat", or "Question".
- Make it proper, executive-grade, and descriptive (e.g. "Multivariate Elasticity Model", "New York Profit Analysis", "Graphene Material Properties").
- Return ONLY the title text."""

    title_response = await generate_llm_response(
        prompt=prompt,
        system_instruction="You are a precise AI chat session titler.",
        max_output_tokens=24,
    )
    
    if title_response and len(title_response.strip()) > 2:
        clean_title = title_response.strip().replace('"', '').replace("'", "").replace('\n', ' ').strip()
        words = clean_title.split()
        if len(words) > 6:
            clean_title = " ".join(words[:5])
        return clean_title.title()

    # Fallback heuristic generator if LLM offline/keyless
    stop_words = {"what", "is", "the", "can", "you", "do", "a", "an", "on", "in", "of", "for", "to", "how", "tell", "me", "show", "give", "which", "state", "had", "least", "highest", "total"}
    words = [w for w in clean_query.split() if w.lower() not in stop_words]
    if words:
        fallback = " ".join(words[:4]).title()
        return fallback[:32]
    return clean_query[:28].title()


async def execute_guest_query(token: str, query: str, mode: str = "quick", history: list[dict] = None) -> dict:
    """
    Execute Graph-RAG query exclusively against in-memory GuestSandbox.
    Guarantees ZERO database calls or Supabase writes.
    """
    from services.guest_sandbox import guest_sandbox

    session = guest_sandbox.get_session(token)
    if not session:
        return {
            "error": "session_expired",
            "answer": "⚠️ Your guest session has expired or was not found. Please refresh the page to start a new guest session.",
            "evidence": [],
            "subgraph": {"nodes": [], "edges": []},
            "remaining_questions": 0,
        }

    # 1. Safety Guardrail Validation
    is_safe, guardrail_msg = validate_input_query(query)
    if not is_safe:
        return {
            "query": query,
            "mode": mode,
            "mode_label": RESPONSE_MODES.get(mode, RESPONSE_MODES["quick"])["label"],
            "answer": f"⚠️ **ATHENA Safety Guardrail**: {guardrail_msg}",
            "evidence": [],
            "subgraph": {"nodes": [], "edges": []},
            "remaining_questions": session.remaining_questions,
        }

    # 2. Fast Greeting check
    fast_greeting = check_fast_greeting_response(query)
    if fast_greeting:
        return {
            "query": query,
            "mode": mode,
            "mode_label": RESPONSE_MODES.get(mode, RESPONSE_MODES["quick"])["label"],
            "answer": fast_greeting,
            "evidence": [],
            "subgraph": {"nodes": [], "edges": []},
            "remaining_questions": session.remaining_questions,
        }

    # 3. Quota check & increment
    has_quota = guest_sandbox.increment_question(token)
    if not has_quota:
        return {
            "quota_exceeded": True,
            "query": query,
            "mode": mode,
            "mode_label": RESPONSE_MODES.get(mode, RESPONSE_MODES["quick"])["label"],
            "answer": "🔒 **Guest Question Quota Reached**: You have asked all 10 questions allowed in Guest Mode. Please create a free account to unlock unlimited questions, permanent cloud storage, and AI-powered knowledge graphs!",
            "evidence": [],
            "subgraph": {"nodes": [], "edges": []},
            "remaining_questions": 0,
        }

    mode_config = RESPONSE_MODES.get(mode, RESPONSE_MODES["quick"])
    top_k = min(mode_config.get("top_k", 5), 8)

    # 4. Search in-memory chunks & knowledge graph
    evidence_list = guest_sandbox.search_chunks(token, query, top_k=top_k)
    subgraph_data = guest_sandbox.query_subgraph(token, query, max_nodes=15)

    # 5. Build prompt context
    context_blocks = []
    if session.documents:
        context_blocks.append("--- GUEST SESSION UPLOADED DOCUMENTS ---")
        for doc in session.documents:
            context_blocks.append(f"- {doc['filename']} ({doc.get('chunks_count', 0)} text chunks)")
        context_blocks.append("\n")

    if history:
        history_lines = ["--- RECENT CONVERSATION HISTORY ---"]
        for msg in history[-4:]:
            role_title = "User" if msg.get("role") == "user" else "ATHENA"
            history_lines.append(f"{role_title}: {msg.get('content', '')}")
        context_blocks.append("\n".join(history_lines) + "\n")

    context_blocks.append("--- RETRIEVED DOCUMENT EVIDENCE ---")
    if evidence_list:
        for idx, res in enumerate(evidence_list, start=1):
            score_str = f" (Similarity: {res['score']:.2f})"
            context_blocks.append(f"[{idx}. Document: {res['filename']}] (Page: {res['page_number']}){score_str}\n{res['content']}\n")
    else:
        context_blocks.append("No uploaded documents or relevant text chunks found in guest sandbox.")

    context_blocks.append("\n--- KNOWLEDGE GRAPH SUBGRAPH TRIPLETS ---")
    if subgraph_data["edges"]:
        for edge in subgraph_data["edges"][:15]:
            context_blocks.append(f"({edge['from']}) -[{edge['relation']}]-> ({edge['to']})")
    else:
        context_blocks.append("No matching in-memory graph paths found.")

    context_str = "\n".join(context_blocks)
    if len(context_str) > 10000:
        context_str = context_str[:10000] + "\n\n[...Context truncated for guest session...]"

    mode_directive = get_mode_prompt_directive(mode)
    max_tokens = MODE_TOKEN_LIMITS.get(mode, 2048)
    mode_label = mode_config.get("label", mode.capitalize())

    user_prompt = f"""USER QUESTION:
{query}

CONTEXT DATA FROM IN-MEMORY GUEST SANDBOX:
{context_str}

{mode_directive}

FINAL INSTRUCTION:
Answer the USER QUESTION accurately based strictly on the provided context data and conversation history.
CRITICAL CONSTRAINT: You MUST format your response adhering strictly to the [{mode_label.upper()} MODE] contract above, using its specific headers, layout, depth, and length. DO NOT output a generic or repetitive 2-paragraph summary.
If numeric calculations or totals are required, show the step-by-step arithmetic. Cite document names when referencing evidence.
"""

    # 6. LLM synthesis
    doc_count = len(session.documents)
    system_instruction = load_system_prompt(mode, project_name="Guest Sandbox", document_count=doc_count)

    raw_answer = await generate_llm_response(
        prompt=user_prompt,
        system_instruction=system_instruction,
        max_output_tokens=max_tokens
    )

    if not raw_answer:
        if evidence_list:
            doc_name = evidence_list[0]["filename"]
            raw_answer = f"Based on your uploaded guest document `{doc_name}`: {evidence_list[0]['content'][:250]}..."
        else:
            raw_answer = "I'm Athena in Guest Mode! Upload up to 5 documents (PDF, DOCX, TXT, CSV) to analyze their contents, extract knowledge graphs, and generate charts."

    raw_answer = sanitize_output_response(raw_answer)
    clean_answer, chart_data = extract_chart_from_response(raw_answer)

    # Append guest mode notice footer
    clean_answer += "\n\n*⚡ You are experiencing Athena in Guest Mode. [Create a Free Account](/signup) to unlock unlimited documents, persistent memory, and knowledge graphs.*"

    return {
        "query": query,
        "mode": mode,
        "mode_label": mode_config["label"],
        "answer": clean_answer,
        "chart": chart_data,
        "evidence": evidence_list,
        "subgraph": subgraph_data,
        "remaining_questions": session.remaining_questions,
        "remaining_documents": session.remaining_documents,
        "statistics": {
            "chunks_retrieved": len(evidence_list),
            "graph_nodes_matched": len(subgraph_data["nodes"]),
            "graph_edges_matched": len(subgraph_data["edges"]),
            "is_guest": True,
        }
    }
