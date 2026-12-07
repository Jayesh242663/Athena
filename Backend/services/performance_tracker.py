import time
import logging
from typing import List, Dict, Any, Optional
from collections import defaultdict
from pydantic import BaseModel, Field

from services.supabase_client import get_supabase

logger = logging.getLogger(__name__)

class ResponseMetric(BaseModel):
    id: Optional[str] = None
    user_id: str
    message_id: str
    conversation_id: Optional[str] = None
    query: str
    mode: str = "quick"
    model_provider: str = "gemini"
    model_name: str = "gemini-2.5-flash"
    latency_ms: int = 0
    token_count: int = 0
    response_length: int = 0
    user_rating: int = 0  # -1 = thumbs down, 0 = unrated, 1 = thumbs up, 2-5 = star rating
    user_feedback: str = ""
    created_at: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "message_id": self.message_id,
            "conversation_id": self.conversation_id,
            "query": self.query,
            "mode": self.mode,
            "model_provider": self.model_provider,
            "model_name": self.model_name,
            "latency_ms": self.latency_ms,
            "token_count": self.token_count,
            "response_length": self.response_length,
            "user_rating": self.user_rating,
            "user_feedback": self.user_feedback,
            "created_at": self.created_at,
        }

class PerformanceTracker:
    """Manages telemetry logging, user feedback ratings, performance aggregation, and adaptive model routing."""

    def __init__(self):
        # In-memory buffer for local test fallback and real-time aggregation (capped at 200 items)
        self._memory_metrics: List[ResponseMetric] = []

    def record_response_metrics(
        self,
        user_id: Optional[str],
        query: str,
        mode: str,
        model_provider: str,
        model_name: str,
        latency_ms: int,
        token_count: int = 0,
        response_length: int = 0,
        conversation_id: Optional[str] = None,
        message_id: Optional[str] = None,
    ) -> ResponseMetric:
        """Log latency, token count, and model metadata for an executed query."""
        clean_user_id = str(user_id).strip() if user_id and str(user_id).strip() else "guest"
        msg_id = message_id or f"msg_{int(time.time() * 1000)}"

        metric = ResponseMetric(
            user_id=clean_user_id,
            message_id=msg_id,
            conversation_id=conversation_id,
            query=query[:500] if query else "",
            mode=mode or "quick",
            model_provider=model_provider or "gemini",
            model_name=model_name or "gemini-2.5-flash",
            latency_ms=max(1, int(latency_ms)),
            token_count=max(0, int(token_count)),
            response_length=max(0, int(response_length)),
            created_at=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        )

        # Append to in-memory buffer
        self._memory_metrics.append(metric)
        if len(self._memory_metrics) > 200:
            self._memory_metrics.pop(0)

        # Persist to Supabase if authenticated account
        if clean_user_id != "guest":
            try:
                client = get_supabase()
                record = {
                    "user_id": clean_user_id,
                    "message_id": metric.message_id,
                    "conversation_id": metric.conversation_id,
                    "query": metric.query,
                    "mode": metric.mode,
                    "model_provider": metric.model_provider,
                    "model_name": metric.model_name,
                    "latency_ms": metric.latency_ms,
                    "token_count": metric.token_count,
                    "response_length": metric.response_length,
                    "user_rating": 0,
                    "user_feedback": "",
                }
                res = client.table("response_metrics").insert(record).execute()
                if res.data and len(res.data) > 0:
                    metric.id = str(res.data[0].get("id"))
            except Exception as e:
                logger.warning(f"[PerformanceTracker] Failed to persist metric to Supabase: {e}")

        return metric

    def record_user_rating(
        self,
        message_id: str,
        rating: int,
        feedback: str = "",
        user_id: Optional[str] = None
    ) -> bool:
        """Record user feedback (e.g. +1 for thumbs up, -1 for thumbs down) on a specific response."""
        if not message_id:
            return False

        clean_user_id = str(user_id).strip() if user_id and str(user_id).strip() else None
        target_uid = clean_user_id or "guest"

        # Update in-memory buffer strictly scoped to the matching user_id
        for m in self._memory_metrics:
            if m.message_id == message_id and m.user_id == target_uid:
                m.user_rating = rating
                m.user_feedback = feedback

        if not clean_user_id:
            return True  # Guest in-memory success

        try:
            client = get_supabase()
            # 1. Update response_metrics table
            update_payload = {
                "user_rating": rating,
                "user_feedback": feedback or "",
            }
            client.table("response_metrics").update(update_payload).eq("message_id", message_id).eq("user_id", clean_user_id).execute()

            # 2. Synchronize rating with chat_messages table if exists
            try:
                chat_rating = 1 if rating > 0 else (-1 if rating < 0 else 0)
                client.table("chat_messages").update({"feedback_rating": chat_rating}).eq("id", message_id).eq("user_id", clean_user_id).execute()
            except Exception as err:
                logger.debug(f"[PerformanceTracker] Note syncing chat_messages rating: {err}")

        except Exception as e:
            logger.warning(f"[PerformanceTracker] Note persisting rating to Supabase: {e}")

        return True

    def get_performance_summary(self, user_id: Optional[str] = None) -> Dict[str, Any]:
        """Aggregate telemetry performance metrics into structured analytics and dashboard charts."""
        metrics_list: List[Dict[str, Any]] = []
        clean_user_id = str(user_id).strip() if user_id and str(user_id).strip() else None

        # Fetch from Supabase if user authenticated
        if clean_user_id:
            try:
                client = get_supabase()
                res = client.table("response_metrics").select("*").eq("user_id", clean_user_id).order("created_at", desc=True).limit(200).execute()
                if res.data:
                    metrics_list = res.data
            except Exception as e:
                logger.warning(f"[PerformanceTracker] Error fetching from Supabase, falling back to memory: {e}")

        if not metrics_list and clean_user_id:
            # Fall back to tenant-scoped in-memory metrics only when authenticated
            metrics_list = [m.to_dict() for m in self._memory_metrics if m.user_id == clean_user_id]

        total_queries = len(metrics_list)
        if total_queries == 0:
            return {
                "total_queries": 0,
                "avg_latency_ms": 0,
                "satisfaction_pct": 100,
                "total_rated": 0,
                "positive_ratings": 0,
                "negative_ratings": 0,
                "total_tokens_estimated": 0,
                "model_breakdown": [],
                "mode_breakdown": [],
                "recent_logs": [],
                "latency_distribution": {"under_1s": 0, "1s_to_2s": 0, "2s_to_4s": 0, "over_4s": 0},
            }

        total_latency = sum(m.get("latency_ms", 0) for m in metrics_list)
        avg_latency = round(total_latency / total_queries)
        total_tokens = sum(m.get("token_count", 0) for m in metrics_list)

        positive_count = sum(1 for m in metrics_list if m.get("user_rating", 0) > 0)
        negative_count = sum(1 for m in metrics_list if m.get("user_rating", 0) < 0)
        total_rated = positive_count + negative_count
        satisfaction_pct = round((positive_count / total_rated * 100)) if total_rated > 0 else 100

        # Model Breakdown
        model_groups = defaultdict(lambda: {"count": 0, "latency_sum": 0, "positive": 0, "negative": 0, "tokens": 0, "provider": ""})
        for m in metrics_list:
            m_name = m.get("model_name", "unknown")
            model_groups[m_name]["count"] += 1
            model_groups[m_name]["latency_sum"] += m.get("latency_ms", 0)
            model_groups[m_name]["tokens"] += m.get("token_count", 0)
            model_groups[m_name]["provider"] = m.get("model_provider", "gemini")
            r = m.get("user_rating", 0)
            if r > 0:
                model_groups[m_name]["positive"] += 1
            elif r < 0:
                model_groups[m_name]["negative"] += 1

        model_breakdown = []
        for m_name, stats in model_groups.items():
            cnt = stats["count"]
            m_rated = stats["positive"] + stats["negative"]
            m_sat = round((stats["positive"] / m_rated * 100)) if m_rated > 0 else 100
            model_breakdown.append({
                "model_name": m_name,
                "provider": stats["provider"],
                "count": cnt,
                "avg_latency_ms": round(stats["latency_sum"] / cnt) if cnt > 0 else 0,
                "satisfaction_pct": m_sat,
                "total_tokens": stats["tokens"],
                "positive": stats["positive"],
                "negative": stats["negative"],
            })

        # Mode Breakdown
        mode_groups = defaultdict(lambda: {"count": 0, "latency_sum": 0})
        for m in metrics_list:
            mode_name = m.get("mode", "quick")
            mode_groups[mode_name]["count"] += 1
            mode_groups[mode_name]["latency_sum"] += m.get("latency_ms", 0)

        mode_breakdown = [
            {
                "mode": mode_name,
                "count": s["count"],
                "avg_latency_ms": round(s["latency_sum"] / s["count"]) if s["count"] > 0 else 0
            }
            for mode_name, s in mode_groups.items()
        ]

        # Latency Buckets
        latency_dist = {"under_1s": 0, "1s_to_2s": 0, "2s_to_4s": 0, "over_4s": 0}
        for m in metrics_list:
            lat = m.get("latency_ms", 0)
            if lat < 1000:
                latency_dist["under_1s"] += 1
            elif lat < 2000:
                latency_dist["1s_to_2s"] += 1
            elif lat < 4000:
                latency_dist["2s_to_4s"] += 1
            else:
                latency_dist["over_4s"] += 1

        recent_logs = metrics_list[:15]

        return {
            "total_queries": total_queries,
            "avg_latency_ms": avg_latency,
            "satisfaction_pct": satisfaction_pct,
            "total_rated": total_rated,
            "positive_ratings": positive_count,
            "negative_ratings": negative_count,
            "total_tokens_estimated": total_tokens,
            "model_breakdown": model_breakdown,
            "mode_breakdown": mode_breakdown,
            "latency_distribution": latency_dist,
            "recent_logs": recent_logs,
        }

    def get_recommended_model(self, mode: str = "quick", user_id: Optional[str] = None) -> Dict[str, Any]:
        """Adaptive recommendation engine selecting the best model based on satisfaction and latency for the mode."""
        summary = self.get_performance_summary(user_id=user_id)
        models = summary.get("model_breakdown", [])

        # Default fallback recommendations if insufficient historical data
        default_recs = {
            "quick": {"model_name": "gemini-2.5-flash", "provider": "gemini", "reason": "Optimized for ultra-fast Graph-RAG retrieval and instant answers (<900ms)."},
            "compact": {"model_name": "gemini-2.5-flash", "provider": "gemini", "reason": "Balanced speed and token density for structured answers."},
            "analyst": {"model_name": "gpt-4o-mini", "provider": "openai", "reason": "High precision for financial matrices, table ranking, and tabular synthesis."},
            "research": {"model_name": "gemini-2.5-flash", "provider": "gemini", "reason": "Large context window for deep 12-chunk graph traversal."},
            "debug": {"model_name": "gpt-4o-mini", "provider": "openai", "reason": "Strong code reasoning and syntax error isolation."},
            "executive": {"model_name": "gemini-2.5-flash", "provider": "gemini", "reason": "Decisive BLUF executive summaries with fast turnarounds."},
        }

        fallback = default_recs.get(mode, default_recs["quick"])

        if not models:
            return fallback

        # Score models based on satisfaction (70% weight) and low latency (30% weight)
        best_model = None
        best_score = -1

        for m in models:
            if m["count"] < 1:
                continue
            sat = m["satisfaction_pct"]
            lat = m["avg_latency_ms"]
            # Latency score normalized (lower is better, e.g. 1000ms = 100, 3000ms = 33)
            lat_score = max(0, 100 - (lat / 50))
            score = (sat * 0.7) + (lat_score * 0.3)

            if score > best_score:
                best_score = score
                best_model = m

        if best_model:
            return {
                "model_name": best_model["model_name"],
                "provider": best_model["provider"],
                "avg_latency_ms": best_model["avg_latency_ms"],
                "satisfaction_pct": best_model["satisfaction_pct"],
                "total_queries": best_model["count"],
                "reason": f"Ranked #1 for {mode.upper()} mode ({best_model['satisfaction_pct']}% satisfaction, {best_model['avg_latency_ms']}ms avg latency).",
            }

        return fallback

# Global Singleton Instance
performance_tracker = PerformanceTracker()
