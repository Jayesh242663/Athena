import re
import json
import logging
from typing import Literal, Optional, Any
from pydantic import BaseModel, Field, field_validator

logger = logging.getLogger(__name__)

VALID_CHART_TYPES = (
    "bar", "horizontal_bar", "stacked_bar", "line", "area", 
    "doughnut", "pie", "radar", "polar_area", "scatter", "bubble", "mixed"
)

CHART_TYPE_ALIASES = {
    "bar": "bar",
    "column": "bar",
    "barchart": "bar",
    "bar_chart": "bar",
    "horizontal_bar": "horizontal_bar",
    "horizontal-bar": "horizontal_bar",
    "horizontalbar": "horizontal_bar",
    "hbar": "horizontal_bar",
    "stacked_bar": "stacked_bar",
    "stacked-bar": "stacked_bar",
    "stacked": "stacked_bar",
    "stackedbar": "stacked_bar",
    "line": "line",
    "linechart": "line",
    "line_chart": "line",
    "trend": "line",
    "area": "area",
    "areachart": "area",
    "area_chart": "area",
    "doughnut": "doughnut",
    "donut": "doughnut",
    "donutchart": "doughnut",
    "doughnutchart": "doughnut",
    "pie": "pie",
    "piechart": "pie",
    "pie_chart": "pie",
    "radar": "radar",
    "radarchart": "radar",
    "spider": "radar",
    "polar": "polar_area",
    "polar_area": "polar_area",
    "polar-area": "polar_area",
    "polararea": "polar_area",
    "scatter": "scatter",
    "scatterplot": "scatter",
    "scatter_plot": "scatter",
    "bubble": "bubble",
    "bubblechart": "bubble",
    "mixed": "mixed",
    "combo": "mixed",
    "multiline": "line",
}

class ChartDataset(BaseModel):
    label: str = "Series"
    data: list[float | int] = Field(default_factory=list)

    @field_validator("data", mode="before")
    @classmethod
    def parse_numeric_data(cls, v: Any) -> list[float | int]:
        if not isinstance(v, list):
            return []
        parsed = []
        for item in v:
            if isinstance(item, (int, float)):
                parsed.append(item)
            elif isinstance(item, str):
                cleaned = item.replace(",", "").replace("$", "").replace("%", "").strip()
                try:
                    parsed.append(float(cleaned) if "." in cleaned else int(cleaned))
                except ValueError:
                    parsed.append(0)
            else:
                parsed.append(0)
        return parsed

class ChartPayload(BaseModel):
    chart_type: str = Field(default="bar", alias="type")
    title: str = "Data Visualization"
    labels: list[str] = Field(default_factory=list)
    datasets: list[ChartDataset] = Field(default_factory=list)
    aggregation: Optional[str] = "sum"

    model_config = {
        "populate_by_name": True,
        "extra": "ignore"
    }

    @field_validator("chart_type", mode="before")
    @classmethod
    def validate_chart_type(cls, v: Any) -> str:
        if isinstance(v, str):
            v_clean = v.strip().lower().replace(" ", "_").replace("-", "_")
            if v_clean in CHART_TYPE_ALIASES:
                return CHART_TYPE_ALIASES[v_clean]
            if v_clean in VALID_CHART_TYPES:
                return v_clean
        return "bar"

    @field_validator("labels", mode="before")
    @classmethod
    def parse_labels(cls, v: Any) -> list[str]:
        if isinstance(v, list):
            return [str(item).strip() for item in v]
        return []


def _extract_markdown_table_chart(text: str) -> Optional[dict]:
    """Fallback: Parse markdown tables and generate a chart if numeric columns exist."""
    lines = [line.strip() for line in text.split("\n") if line.strip()]
    table_lines = [line for line in lines if line.startswith("|") and line.endswith("|")]
    
    if len(table_lines) < 3:
        return None

    # Check for separator row (e.g. |---|---|)
    sep_idx = -1
    for idx, line in enumerate(table_lines[:3]):
        if re.match(r"^\|(\s*:?-+:?\s*\|)+$", line):
            sep_idx = idx
            break
            
    if sep_idx < 1:
        return None

    headers = [col.strip() for col in table_lines[sep_idx - 1].strip("|").split("|")]
    data_rows = []
    for line in table_lines[sep_idx + 1:]:
        if not (line.startswith("|") and line.endswith("|")):
            break
        cols = [col.strip() for col in line.strip("|").split("|")]
        if len(cols) == len(headers):
            data_rows.append(cols)

    if len(data_rows) < 2 or len(headers) < 2:
        return None

    # Identify label column (usually column 0) and numeric column(s)
    label_col_idx = 0
    numeric_col_indices = []
    
    for c_idx in range(1, len(headers)):
        values = []
        is_numeric = True
        for row in data_rows:
            raw_val = row[c_idx].replace(",", "").replace("$", "").replace("%", "").strip()
            try:
                values.append(float(raw_val) if "." in raw_val else int(raw_val))
            except ValueError:
                is_numeric = False
                break
        if is_numeric and len(values) == len(data_rows):
            numeric_col_indices.append((c_idx, headers[c_idx], values))

    if not numeric_col_indices:
        return None

    labels = [row[label_col_idx] for row in data_rows]
    datasets = [
        {"label": col_name, "data": col_vals}
        for _, col_name, col_vals in numeric_col_indices
    ]

    return {
        "type": "bar",
        "chart_type": "bar",
        "title": "Tabular Data Breakdown",
        "labels": labels,
        "datasets": datasets,
        "aggregation": "sum"
    }


def extract_chart_from_response(answer: str) -> tuple[str, dict | None]:
    """
    Extracts chart JSON from ```chart or ```json:chart fenced blocks in the LLM response.
    Validates with Pydantic, cleans the response string, and returns (clean_answer, chart_dict).
    Falls back to parsing markdown numeric tables if no chart block is present.
    """
    if not answer or not isinstance(answer, str):
        return answer, None

    # Regex to capture ```chart ... ``` or ```json:chart ... ``` or ```json\n{\n  "type": "bar", ...\n}```
    pattern = re.compile(r"```(?:chart|json:chart)\s*\n([\s\S]*?)\n```", re.IGNORECASE)
    match = pattern.search(answer)

    chart_data: Optional[dict] = None
    clean_answer = answer

    if match:
        raw_json_str = match.group(1).strip()
        try:
            parsed_json = json.loads(raw_json_str)
            if isinstance(parsed_json, dict):
                # Validate with Pydantic model
                payload = ChartPayload.model_validate(parsed_json)
                if payload.labels and payload.datasets:
                    chart_dict = payload.model_dump(by_alias=False)
                    chart_dict["type"] = chart_dict.get("chart_type", "bar")
                    chart_data = chart_dict
                    # Remove the chart fence from output text
                    clean_answer = pattern.sub("", answer).strip()
        except Exception as e:
            logger.warning(f"Failed to parse or validate chart JSON: {e}")

    # Fallback to markdown table analysis if no explicit chart block was extracted
    if not chart_data:
        try:
            table_chart = _extract_markdown_table_chart(clean_answer)
            if table_chart:
                chart_data = table_chart
        except Exception as e:
            logger.debug(f"Markdown table auto-chart extraction note: {e}")

    return clean_answer, chart_data
