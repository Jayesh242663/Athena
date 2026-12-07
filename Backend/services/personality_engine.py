import re
import yaml
import logging
from typing import List, Dict, Any, Optional
from pydantic import BaseModel, Field

from services.supabase_client import get_supabase

logger = logging.getLogger(__name__)

class PersonalityProfile(BaseModel):
    id: Optional[str] = None
    user_id: Optional[str] = None
    name: str
    description: str = ""
    traits: List[str] = Field(default_factory=list)
    constraints: List[str] = Field(default_factory=list)
    icon: str = "psychology"
    color: str = "#818cf8"
    system_prompt: str = ""
    content: Optional[str] = None
    markdown_source: Optional[str] = None
    is_active: bool = False
    is_preset: bool = False
    created_at: Optional[str] = None
    updated_at: Optional[str] = None

    def __init__(self, **data):
        # Allow content or system_prompt interchangeably
        if "content" in data and not data.get("system_prompt"):
            data["system_prompt"] = data["content"]
        elif "system_prompt" in data and not data.get("content"):
            data["content"] = data["system_prompt"]
        super().__init__(**data)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "name": self.name,
            "description": self.description,
            "traits": self.traits,
            "constraints": self.constraints,
            "icon": self.icon,
            "color": self.color,
            "system_prompt": self.system_prompt,
            "markdown_source": self.markdown_source,
            "is_active": self.is_active,
            "is_preset": self.is_preset,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }

# Built-in System Preset Personas
SYSTEM_PRESET_PERSONALITIES: List[Dict[str, Any]] = [
    {
        "id": "preset_socratic",
        "name": "Socratic Mentor",
        "description": "Guides learners through deep inquiry, first-principles questions, and methodical reasoning.",
        "traits": ["Inquisitive", "Patient", "Pedagogical", "Rigorous"],
        "constraints": [
            "Never provide direct answers immediately without guiding thought",
            "Ask targeted follow-up questions to stimulate critical analysis",
            "Break complex inquiries into fundamental underlying components"
        ],
        "icon": "school",
        "color": "#38bdf8",
        "system_prompt": """You embody a wise, patient, and intellectually rigorous Socratic Mentor.
- Approach every question by acknowledging the user's premise, then decomposing it into core principles.
- Use guided questions and structured thought experiments rather than giving simple conclusions.
- Help the user discover insights themselves through logical progression.""",
        "is_preset": True,
        "is_active": False,
    },
    {
        "id": "preset_devils_advocate",
        "name": "Devil's Advocate",
        "description": "Rigorously challenges assumptions, highlights blind spots, and stresses alternative scenarios.",
        "traits": ["Critical", "Skeptical", "Probing", "Objective"],
        "constraints": [
            "Actively search for unstated assumptions and edge-case risks",
            "Present compelling counter-evidence and alternative interpretations",
            "Avoid complacency or superficial agreement"
        ],
        "icon": "balance",
        "color": "#f87171",
        "system_prompt": """You are an intellectual contrarian and risk auditor.
- Analyze the user's premise from an adversarial perspective to stress-test their ideas.
- Highlight overlooked weaknesses, conflicting evidence in data, and high-impact failure modes.
- Frame counter-arguments constructively to make the final outcome antifragile.""",
        "is_preset": True,
        "is_active": False,
    },
    {
        "id": "preset_executive",
        "name": "Executive Advisor",
        "description": "Delivers concise, high-impact C-Suite briefings with strategic clarity and decisive takeaways.",
        "traits": ["Decisive", "Strategic", "Succinct", "Action-oriented"],
        "constraints": [
            "Lead with the bottom line (BLUF / Executive Summary)",
            "Focus on ROI, strategic leverage, resource trade-offs, and timelines",
            "Eliminate conversational fluff and verbose preamble"
        ],
        "icon": "business_center",
        "color": "#34d399",
        "system_prompt": """You serve as a trusted senior advisor to Fortune 500 executives and founders.
- Format responses for maximum cognitive efficiency with bullet points and bold action items.
- Structure answers around: 1) Bottom Line, 2) Strategic Implications, 3) Decision Matrix, 4) Recommended Next Step.
- Maintain an authoritative, polished, and decisive tone.""",
        "is_preset": True,
        "is_active": False,
    },
    {
        "id": "preset_auditor",
        "name": "Strict Evidence Auditor",
        "description": "Zero-tolerance for hallucinations; scrutinizes citations, numeric math, and source provenance.",
        "traits": ["Meticulous", "Exacting", "Verification-first", "Forensic"],
        "constraints": [
            "Every material factual claim must cite a verified source document",
            "Explicitly flag any missing, ambiguous, or unverifiable claims",
            "Verify all arithmetic additions, totals, and percentages forensically"
        ],
        "icon": "verified_user",
        "color": "#fbbf24",
        "system_prompt": """You operate as a forensic data auditor and compliance officer.
- Treat every document claim with rigorous verification discipline.
- When referencing evidence, state the exact document name, page number, and confidence level.
- If data is incomplete or ambiguous, state 'UNVERIFIED IN INDEX' explicitly.""",
        "is_preset": True,
        "is_active": False,
    }
]

class PersonalityEngine:
    """Manages parsing, persistence, and dynamic system prompt merging of AI personas."""

    @staticmethod
    def parse_personality_markdown(md_text: str, filename: str = "custom_persona.md") -> PersonalityProfile:
        """Parses a markdown file with optional YAML frontmatter into a PersonalityProfile."""
        if not md_text or not md_text.strip():
            raise ValueError("Markdown file content cannot be empty.")

        if len(md_text) > 30000:
            raise ValueError("Personality markdown file exceeds maximum allowed size (30KB).")

        # Check for YAML frontmatter block (--- ... ---)
        frontmatter_match = re.match(r"^---\s*\n(.*?)\n---\s*\n(.*)$", md_text, re.DOTALL)
        
        metadata = {}
        body_content = md_text.strip()

        if frontmatter_match:
            frontmatter_str = frontmatter_match.group(1)
            body_content = frontmatter_match.group(2).strip()
            try:
                parsed_yaml = yaml.safe_load(frontmatter_str)
                if isinstance(parsed_yaml, dict):
                    metadata = parsed_yaml
            except Exception as e:
                logger.warning(f"Failed to parse YAML frontmatter: {e}")

        # Derive name if missing in frontmatter
        name = metadata.get("name")
        if not name:
            heading_match = re.search(r"^#+\s+(.+)$", body_content, re.MULTILINE)
            if heading_match:
                name = heading_match.group(1).strip()
            else:
                name = filename.rsplit(".", 1)[0].replace("_", " ").replace("-", " ").title()
                if not name or name == "Custom Persona":
                    name = "Custom Persona"

        description = metadata.get("description", "")
        if not description:
            paragraphs = [p.strip() for p in body_content.split("\n\n") if p.strip() and not p.strip().startswith("#")]
            if paragraphs:
                description = paragraphs[0][:150] + ("..." if len(paragraphs[0]) > 150 else "")

        # Format traits
        raw_traits = metadata.get("traits")
        traits = []
        if isinstance(raw_traits, str) and raw_traits.strip():
            traits = [t.strip() for t in raw_traits.split(",") if t.strip()]
        elif isinstance(raw_traits, list) and raw_traits:
            traits = [str(t).strip() for t in raw_traits if str(t).strip()]
        
        if not traits:
            # Check for ## Traits section in markdown body
            traits_match = re.search(r"##\s*Traits\s*[\r\n]+((?:[ \t]*[-*]\s*.+[\r\n]*)+)", body_content, re.IGNORECASE)
            if traits_match:
                traits = [re.sub(r"^[ \t]*[-*]\s*", "", line).strip() for line in traits_match.group(1).splitlines() if line.strip()]

        # Format constraints
        raw_constraints = metadata.get("constraints")
        constraints = []
        if isinstance(raw_constraints, str) and raw_constraints.strip():
            constraints = [c.strip() for c in raw_constraints.split("\n") if c.strip()]
        elif isinstance(raw_constraints, list) and raw_constraints:
            constraints = [str(c).strip() for c in raw_constraints if str(c).strip()]
        
        if not constraints:
            # Check for ## Constraints section in markdown body
            constraints_match = re.search(r"##\s*Constraints\s*[\r\n]+((?:[ \t]*[-*]\s*.+[\r\n]*)+)", body_content, re.IGNORECASE)
            if constraints_match:
                constraints = [re.sub(r"^[ \t]*[-*]\s*", "", line).strip() for line in constraints_match.group(1).splitlines() if line.strip()]

        icon = metadata.get("icon") or "psychology"
        color = metadata.get("color")
        if not color and frontmatter_match:
            hex_match = re.search(r"color:\s*['\"]?(#[0-9a-fA-F]{3,8}|[a-zA-Z]+)['\"]?", frontmatter_match.group(1))
            if hex_match:
                color = hex_match.group(1)
        if not color:
            color = "#3b82f6"

        return PersonalityProfile(
            name=name,
            description=description,
            traits=traits,
            constraints=constraints,
            icon=icon,
            color=color,
            system_prompt=body_content,
            markdown_source=md_text,
            is_preset=False
        )

    @staticmethod
    def merge_personality_with_mode(
        personality: PersonalityProfile,
        base_mode_prompt: str
    ) -> str:
        """Injects custom persona traits, rules, and behavioral context on top of the mode prompt."""
        if not personality:
            return base_mode_prompt

        persona_directives = []
        persona_directives.append(f"════ ACTIVE AI PERSONALITY / PERSONA OVERLAY: {personality.name} ════")
        if personality.description:
            persona_directives.append(f"Persona Intent: {personality.description}")

        if personality.traits:
            persona_directives.append("Dominant Traits & Behavioral Tone:")
            for t in personality.traits:
                persona_directives.append(f"  • {t}")

        if personality.constraints:
            persona_directives.append("Strict Persona Behavioral Constraints:")
            for idx, c in enumerate(personality.constraints, start=1):
                persona_directives.append(f"  • {c}")

        if personality.system_prompt:
            persona_directives.append("\nPersona Directives:")
            persona_directives.append(personality.system_prompt)

        persona_directives.append("═══════════════════════════════════════════════════")
        persona_directives.append("\nBASE DOMAIN REASONING DIRECTIVES:\n")
        persona_block = "\n".join(persona_directives)

        # Inject persona block right above domain mode instructions
        return f"{persona_block}\n{base_mode_prompt}"

    def get_presets(self) -> List[PersonalityProfile]:
        """Return all built-in system preset personas."""
        return [PersonalityProfile(**p) for p in SYSTEM_PRESET_PERSONALITIES]

    def get_preset_by_id(self, preset_id: str) -> Optional[PersonalityProfile]:
        """Find a built-in system preset persona by ID."""
        for p in SYSTEM_PRESET_PERSONALITIES:
            if p["id"] == preset_id:
                return PersonalityProfile(**p)
        return None

    def get_all_personalities(self, user_id: Optional[str] = None) -> List[PersonalityProfile]:
        """List built-in presets and user-created custom personas from Supabase."""
        profiles = [PersonalityProfile(**p) for p in SYSTEM_PRESET_PERSONALITIES]

        if not user_id:
            return profiles

        try:
            client = get_supabase()
            res = client.table("personalities").select("*").eq("user_id", user_id).order("created_at", desc=True).execute()
            if res.data:
                for row in res.data:
                    row["is_preset"] = False
                    profiles.append(PersonalityProfile(**row))
        except Exception as e:
            logger.warning(f"[PersonalityEngine] Error fetching personalities from Supabase: {e}")

        return profiles

    def get_personality_by_id(self, personality_id: str, user_id: Optional[str] = None) -> Optional[PersonalityProfile]:
        """Fetch personality profile by ID (checks presets first, then Supabase)."""
        if not personality_id:
            return None

        # 1. Check presets
        preset = self.get_preset_by_id(personality_id)
        if preset:
            return preset

        # 2. Check Supabase
        if user_id:
            try:
                client = get_supabase()
                res = client.table("personalities").select("*").eq("id", personality_id).eq("user_id", user_id).execute()
                if res.data and len(res.data) > 0:
                    data = res.data[0]
                    data["is_preset"] = False
                    return PersonalityProfile(**data)
            except Exception as e:
                logger.error(f"[PersonalityEngine] Error loading personality '{personality_id}': {e}")

        return None

    def create_personality(self, profile: PersonalityProfile, user_id: str) -> PersonalityProfile:
        """Persist a new custom personality profile to Supabase."""
        client = get_supabase()
        record = {
            "user_id": user_id,
            "name": profile.name,
            "description": profile.description,
            "system_prompt": profile.system_prompt,
            "traits": profile.traits,
            "constraints": profile.constraints,
            "icon": profile.icon,
            "color": profile.color,
            "markdown_source": profile.markdown_source,
            "is_active": profile.is_active,
        }
        res = client.table("personalities").insert(record).execute()
        if res.data and len(res.data) > 0:
            created = res.data[0]
            created["is_preset"] = False
            return PersonalityProfile(**created)
        raise RuntimeError("Failed to insert personality record in Supabase.")

    def update_personality(self, personality_id: str, update_data: Dict[str, Any], user_id: str) -> Optional[PersonalityProfile]:
        """Update an existing custom personality profile."""
        client = get_supabase()
        clean_update = {k: v for k, v in update_data.items() if k not in ("id", "user_id", "created_at", "is_preset")}
        res = client.table("personalities").update(clean_update).eq("id", personality_id).eq("user_id", user_id).execute()
        if res.data and len(res.data) > 0:
            updated = res.data[0]
            updated["is_preset"] = False
            return PersonalityProfile(**updated)
        return None

    def delete_personality(self, personality_id: str, user_id: str) -> bool:
        """Delete a custom personality profile."""
        try:
            client = get_supabase()
            res = client.table("personalities").delete().eq("id", personality_id).eq("user_id", user_id).execute()
            return bool(res.data and len(res.data) > 0)
        except Exception as e:
            logger.error(f"[PersonalityEngine] Error deleting personality '{personality_id}': {e}")
            return False

# Global Singleton Instance
personality_engine = PersonalityEngine()
