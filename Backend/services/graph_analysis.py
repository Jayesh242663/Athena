import io
import os
import csv
import json
import re
import logging
from typing import List, Dict, Any, Optional
from services.supabase_client import get_supabase
from config import settings
from services.llm_client import generate_llm_response

logger = logging.getLogger(__name__)

# Palette of 12 distinct dark-theme-tailored colors for Chart.js datasets & segments
ATHENA_COLORS = [
    {"fill": "rgba(56, 189, 248, 0.65)",  "border": "#38bdf8"},   # Sky Blue
    {"fill": "rgba(192, 132, 252, 0.65)", "border": "#c084fc"},   # Violet / Purple
    {"fill": "rgba(52, 211, 153, 0.65)",  "border": "#34d399"},   # Emerald Green
    {"fill": "rgba(248, 113, 113, 0.65)", "border": "#f87171"},   # Soft Red
    {"fill": "rgba(251, 146, 60, 0.65)",  "border": "#fb923c"},   # Orange
    {"fill": "rgba(250, 204, 21, 0.65)",  "border": "#facc15"},   # Amber Yellow
    {"fill": "rgba(129, 140, 248, 0.65)", "border": "#818cf8"},   # Indigo
    {"fill": "rgba(244, 114, 182, 0.65)", "border": "#f472b6"},   # Pink
    {"fill": "rgba(163, 230, 53, 0.65)",  "border": "#a3e635"},   # Lime
    {"fill": "rgba(34, 211, 238, 0.65)",  "border": "#22d3ee"},   # Cyan
    {"fill": "rgba(232, 121, 249, 0.65)", "border": "#e879f9"},   # Fuchsia
    {"fill": "rgba(251, 191, 36, 0.65)",  "border": "#fbbf24"},   # Gold
]

def _classify_and_profile_csv_text(csv_text: str) -> dict:
    """Parse in-memory CSV text and profile categorical vs numeric columns with summary statistics."""
    try:
        stream = io.StringIO(csv_text)
        reader = csv.DictReader(stream)
        rows = list(reader)
    except Exception as e:
        logger.error(f"Error reading CSV text: {e}")
        return {"columns": [], "rows_count": 0, "categorical": [], "numeric": [], "column_stats": {}, "rows": []}

    if not rows:
        return {"columns": [], "rows_count": 0, "categorical": [], "numeric": [], "column_stats": {}, "rows": []}

    fieldnames = [col.strip() for col in (reader.fieldnames or list(rows[0].keys()))]

    categorical_cols = []
    numeric_cols = []
    column_stats = {}

    for col in fieldnames:
        raw_vals = [str(r.get(col, "")).strip() for r in rows if r.get(col) is not None]
        non_empty = [v for v in raw_vals if v != ""]
        
        if not non_empty:
            continue

        # Test numeric parsing
        num_vals = []
        for v in non_empty:
            clean_v = v.replace("$", "").replace(",", "").replace("%", "").strip()
            try:
                num_vals.append(float(clean_v))
            except ValueError:
                pass

        is_numeric = (len(num_vals) / len(non_empty)) >= 0.65

        if is_numeric and num_vals:
            numeric_cols.append(col)
            column_stats[col] = {
                "type": "numeric",
                "count": len(num_vals),
                "min": round(min(num_vals), 2),
                "max": round(max(num_vals), 2),
                "sum": round(sum(num_vals), 2),
                "avg": round(sum(num_vals) / len(num_vals), 2),
                "sample_values": num_vals[:5]
            }
        else:
            unique_vals = list(set(non_empty))
            categorical_cols.append(col)
            column_stats[col] = {
                "type": "categorical",
                "unique_count": len(unique_vals),
                "sample_values": unique_vals[:8]
            }

    return {
        "columns": fieldnames,
        "rows_count": len(rows),
        "categorical": categorical_cols,
        "numeric": numeric_cols,
        "column_stats": column_stats,
        "rows": rows
    }

async def analyze_document_for_graphs(doc_id: str) -> Optional[dict]:
    """Inspect document structure in Supabase, extract column statistics, and generate LLM graph suggestions."""
    client = get_supabase()
    doc_res = client.table("documents").select("*").eq("id", doc_id).maybe_single().execute()
    if not doc_res or not doc_res.data:
        return None

    doc = doc_res.data
    is_csv = (doc.get("file_type") or "").lower() == "csv" or (doc.get("filename") or "").lower().endswith(".csv")
    profile = {}

    if is_csv:
        # Download raw CSV from Supabase Storage
        try:
            bucket_name = getattr(settings, "SUPABASE_STORAGE_BUCKET", "athena-documents")
            file_path = doc.get("file_path", "")
            raw_bytes = client.storage.from_(bucket_name).download(file_path)
            csv_text = raw_bytes.decode("utf-8", errors="ignore")
            profile = _classify_and_profile_csv_text(csv_text)
        except Exception as e:
            logger.warning(f"Could not download CSV from Supabase Storage: {e}")

    if not profile or not profile.get("columns"):
        # Load text chunks from Supabase
        chunk_res = client.table("document_chunks").select("content").eq("document_id", doc_id).order("chunk_index").limit(5).execute()
        chunks = chunk_res.data or []
        sample_text = "\n".join([c.get("content", "") for c in chunks])

        profile = {
            "columns": ["Section", "Metric", "Value"],
            "rows_count": len(chunks),
            "categorical": ["Section", "Metric"],
            "numeric": ["Value"],
            "column_stats": {},
            "sample_text": sample_text[:1500]
        }

    # Generate LLM Suggestions
    suggestions = await _generate_llm_graph_suggestions(doc.get("filename", "document"), profile)

    return {
        "doc_id": doc["id"],
        "filename": doc["filename"],
        "file_type": doc["file_type"],
        "file_size": doc["file_size"],
        "data_profile": {
            "rows_count": profile.get("rows_count", 0),
            "columns": profile.get("columns", []),
            "categorical_columns": profile.get("categorical", []),
            "numeric_columns": profile.get("numeric", []),
            "column_stats": profile.get("column_stats", {})
        },
        "suggestions": suggestions
    }

async def _generate_llm_graph_suggestions(filename: str, profile: dict) -> list[dict]:
    """Invoke Gemini LLM to suggest 6 diverse, high-value visualizer graph configurations for the dataset."""
    columns = profile.get("columns", [])
    categorical = profile.get("categorical", [])
    numeric = profile.get("numeric", [])
    stats = profile.get("column_stats", {})
    sample_text = profile.get("sample_text", "")

    prompt = f"""You are ATHENA Data Analytics & Visualization Engine.
Analyze the structure of the dataset '{filename}' and generate 6 highly diverse, insightful Chart.js visualization configurations.

DATASET PROFILE:
- Total Columns: {columns}
- Categorical Dimensions: {categorical}
- Numeric Metrics: {numeric}
- Column Summary Stats: {json.dumps(stats, indent=2)[:800]}
- Sample Content / Text: {sample_text[:400]}

SUPPORTED CHART TYPES:
- "bar": Vertical Bar Chart (Category comparisons)
- "horizontal_bar": Horizontal Bar Chart (Top rankings, long labels)
- "stacked_bar": Stacked Bar Chart (Part-to-whole comparisons)
- "line": Line Chart (Trends, continuous sequences)
- "area": Area Chart (Volume and cumulative distribution)
- "doughnut": Doughnut Chart (Proportional percentages)
- "radar": Radar Chart (Multi-metric competency profile)
- "polar_area": Polar Area Chart (Radial magnitude comparison)
- "scatter": Scatter Plot (2 numeric variables correlation)
- "mixed": Mixed Bar + Line Combo Chart (Bar volume with line benchmark)

OUTPUT FORMAT RULES:
- Output MUST be a valid JSON list containing exactly 6 configuration objects.
- Do NOT output any markdown, explanations, or code blocks. Output JSON only.
- Each object must match this schema:
[
  {{
    "id": "unique-id",
    "title": "Clear, professional chart title",
    "chart_type": "bar | horizontal_bar | stacked_bar | line | area | doughnut | radar | polar_area | scatter | mixed",
    "x_axis": "exact column name for X-axis / category label",
    "y_axis": ["exact numeric column name 1", "optional column 2"],
    "z_axis": null,
    "aggregation": "sum | avg | count | min | max | raw",
    "description": "1 sentence describing the business or analytical takeaway of this chart",
    "priority": "high | medium"
  }}
]
"""

    llm_raw = await generate_llm_response(prompt=prompt, system_instruction="You are an expert Data Visualization Architect. Return JSON array only.")

    if llm_raw:
        try:
            clean_str = re.sub(r'```(?:json)?\s*', '', llm_raw).strip().rstrip('`')
            parsed = json.loads(clean_str)
            if isinstance(parsed, list) and len(parsed) > 0:
                return parsed
        except Exception as e:
            logger.warning(f"Failed to parse LLM graph suggestions JSON: {e}")

    return _build_fallback_suggestions(categorical, numeric, columns)

def _build_fallback_suggestions(categorical: list, numeric: list, columns: list) -> list[dict]:
    """Generates 6 smart fallback chart suggestions based on column structure."""
    cat1 = categorical[0] if categorical else (columns[0] if columns else "Category")
    num1 = numeric[0] if numeric else "Value"
    num2 = numeric[1] if len(numeric) > 1 else num1

    return [
        {
            "id": "suggest-bar",
            "title": f"Comparative Breakdown: {num1} by {cat1}",
            "chart_type": "bar",
            "x_axis": cat1,
            "y_axis": [num1],
            "z_axis": None,
            "aggregation": "sum",
            "description": f"Direct category-by-category comparison of total {num1}.",
            "priority": "high"
        },
        {
            "id": "suggest-hbar",
            "title": f"Ranked Distribution: {num1} by {cat1}",
            "chart_type": "horizontal_bar",
            "x_axis": cat1,
            "y_axis": [num1],
            "z_axis": None,
            "aggregation": "sum",
            "description": f"Horizontal ranking of {cat1} by {num1} for fast visual comparison.",
            "priority": "high"
        },
        {
            "id": "suggest-line",
            "title": f"Sequential Trend: {num1} Profile",
            "chart_type": "line",
            "x_axis": cat1,
            "y_axis": [num1],
            "z_axis": None,
            "aggregation": "avg",
            "description": f"Smooth line trajectory demonstrating changes in average {num1}.",
            "priority": "high"
        },
        {
            "id": "suggest-pie",
            "title": f"Proportional Distribution of {num1}",
            "chart_type": "doughnut",
            "x_axis": cat1,
            "y_axis": [num1],
            "z_axis": None,
            "aggregation": "sum",
            "description": f"Percentage contribution of each {cat1} to overall {num1}.",
            "priority": "medium"
        },
        {
            "id": "suggest-scatter",
            "title": f"Correlation Matrix: {num1} vs {num2}",
            "chart_type": "scatter",
            "x_axis": num1,
            "y_axis": [num2],
            "z_axis": None,
            "aggregation": "raw",
            "description": f"Scatter distribution analyzing relationship between {num1} and {num2}.",
            "priority": "medium"
        },
        {
            "id": "suggest-mixed",
            "title": f"Dual-Metric Comparison: {num1} & {num2}",
            "chart_type": "mixed",
            "x_axis": cat1,
            "y_axis": [num1, num2],
            "z_axis": None,
            "aggregation": "avg",
            "description": f"Bar chart of {num1} overlaid with line benchmark of {num2}.",
            "priority": "medium"
        }
    ]

async def generate_graph_data(doc_id: str, graph_config: dict) -> dict:
    """Generate Chart.js-compatible JSON dataset payload from Supabase Storage."""
    client = get_supabase()
    doc_res = client.table("documents").select("*").eq("id", doc_id).maybe_single().execute()
    if not doc_res or not doc_res.data:
        return {"error": "Document not found."}

    doc = doc_res.data
    chart_type = graph_config.get("chart_type", "bar")
    x_col = graph_config.get("x_axis", "")
    y_cols = graph_config.get("y_axis", [])
    if isinstance(y_cols, str):
        y_cols = [y_cols]
    z_col = graph_config.get("z_axis")
    aggregation = graph_config.get("aggregation", "sum")
    title = graph_config.get("title", f"{chart_type.upper()} Chart Visualization")

    rows = []
    is_csv = (doc.get("file_type") or "").lower() == "csv" or (doc.get("filename") or "").lower().endswith(".csv")

    if is_csv:
        try:
            bucket_name = getattr(settings, "SUPABASE_STORAGE_BUCKET", "athena-documents")
            file_path = doc.get("file_path", "")
            raw_bytes = client.storage.from_(bucket_name).download(file_path)
            csv_text = raw_bytes.decode("utf-8", errors="ignore")
            stream = io.StringIO(csv_text)
            reader = csv.DictReader(stream)
            rows = list(reader)
        except Exception as e:
            logger.error(f"Error reading CSV from Supabase Storage: {e}")

    if not rows:
        return _generate_mock_chart_data(title, chart_type, x_col or "Category", y_cols or ["Value"])

    # 1. SCATTER & BUBBLE CHART DATA GENERATION
    if chart_type in ["scatter", "bubble"]:
        x_field = x_col or (list(rows[0].keys())[0] if rows else "x")
        y_field = y_cols[0] if y_cols else (list(rows[0].keys())[1] if len(list(rows[0].keys())) > 1 else "y")
        z_field = z_col or (y_cols[1] if len(y_cols) > 1 else None)

        points = []
        for r in rows[:100]:
            try:
                xv = float(str(r.get(x_field, 0)).replace("$", "").replace(",", "").strip())
                yv = float(str(r.get(y_field, 0)).replace("$", "").replace(",", "").strip())
                point = {"x": round(xv, 2), "y": round(yv, 2)}
                if chart_type == "bubble" and z_field:
                    zv = float(str(r.get(z_field, 10)).replace("$", "").replace(",", "").strip())
                    point["r"] = max(4, min(25, round(zv / 5.0, 1)))
                elif chart_type == "bubble":
                    point["r"] = 8
                points.append(point)
            except ValueError:
                continue

        if not points:
            return {
                "error": True,
                "title": title,
                "chart_type": chart_type,
                "message": f"Cannot generate a {chart_type.title()} Chart for column '{x_field}' vs '{y_field}'.",
                "suggestion": "Select a Bar, Horizontal Bar, or Line chart instead."
            }

        color = ATHENA_COLORS[0]
        return {
            "title": title,
            "chart_type": chart_type,
            "datasets": [{
                "label": f"{y_field} vs {x_field}",
                "data": points,
                "backgroundColor": color["fill"],
                "borderColor": color["border"],
                "borderWidth": 2,
            }],
            "x_axis_label": x_field,
            "y_axis_label": y_field
        }

    # 2. STANDARD CATEGORICAL & AGGREGATED CHARTS
    groups = {}
    for r in rows:
        raw_key = str(r.get(x_col, "Unknown")).strip()
        key = raw_key if raw_key else "Unknown"
        if key not in groups:
            groups[key] = {y: [] for y in y_cols}

        for y in y_cols:
            val_str = str(r.get(y, "0")).replace("$", "").replace(",", "").replace("%", "").strip()
            try:
                groups[key][y].append(float(val_str))
            except ValueError:
                groups[key][y].append(0.0)

    # Limit labels to top 30 categories
    labels = list(groups.keys())[:30]

    datasets = []
    for idx, y_col in enumerate(y_cols):
        color = ATHENA_COLORS[idx % len(ATHENA_COLORS)]
        data_values = []

        for label in labels:
            vals = groups[label][y_col]
            if not vals:
                data_values.append(0.0)
                continue

            if aggregation == "avg":
                aggregated_val = sum(vals) / len(vals)
            elif aggregation == "count":
                aggregated_val = float(len(vals))
            elif aggregation == "min":
                aggregated_val = min(vals)
            elif aggregation == "max":
                aggregated_val = max(vals)
            else:  # sum (default)
                aggregated_val = sum(vals)

            data_values.append(round(aggregated_val, 2))

        dataset = {
            "label": y_col.title(),
            "data": data_values,
            "borderWidth": 2,
        }

        if chart_type in ["pie", "doughnut", "polar_area"]:
            dataset["backgroundColor"] = [ATHENA_COLORS[i % len(ATHENA_COLORS)]["fill"] for i in range(len(labels))]
            dataset["borderColor"] = [ATHENA_COLORS[i % len(ATHENA_COLORS)]["border"] for i in range(len(labels))]
        elif chart_type == "area":
            dataset["fill"] = True
            dataset["backgroundColor"] = color["fill"]
            dataset["borderColor"] = color["border"]
            dataset["tension"] = 0.35
        elif chart_type == "line":
            dataset["fill"] = False
            dataset["backgroundColor"] = color["fill"]
            dataset["borderColor"] = color["border"]
            dataset["tension"] = 0.3
            dataset["pointRadius"] = 4
        elif chart_type == "mixed":
            is_line = idx > 0
            dataset["type"] = "line" if is_line else "bar"
            dataset["fill"] = False
            dataset["backgroundColor"] = color["fill"]
            dataset["borderColor"] = color["border"]
            if is_line:
                dataset["tension"] = 0.35
                dataset["pointRadius"] = 5
        else:
            dataset["backgroundColor"] = color["fill"]
            dataset["borderColor"] = color["border"]
            dataset["borderRadius"] = 6

        datasets.append(dataset)

    return {
        "title": title,
        "chart_type": chart_type,
        "labels": labels,
        "datasets": datasets,
        "x_axis_label": x_col,
        "aggregation": aggregation
    }

def _generate_mock_chart_data(title: str, chart_type: str, x_col: str, y_cols: list) -> dict:
    """Fallback synthetic dataset generator for previewing visualizer UI."""
    labels = ["Alpha Core", "Beta Node", "Gamma Vector", "Delta Cluster", "Epsilon Hub"]
    color = ATHENA_COLORS[0]
    return {
        "title": title,
        "chart_type": chart_type,
        "labels": labels,
        "datasets": [{
            "label": y_cols[0] if y_cols else "Score",
            "data": [140.5, 220.8, 180.2, 310.4, 275.0],
            "backgroundColor": color["fill"],
            "borderColor": color["border"],
            "borderWidth": 2,
            "borderRadius": 6
        }]
    }
