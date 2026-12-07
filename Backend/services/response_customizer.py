"""
Response Customizer Service for Athena v4.0.
Compiles user-defined response styling, length, tone, language, section visibility,
and custom instructions into high-priority prompt directives for the LLM.
"""

import re
import logging
from typing import Literal, Optional, Union
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)

DEFAULT_RESPONSE_CONFIG = {
    "max_length": "medium",
    "tone": "professional",
    "language": "English",
    "include_citations": True,
    "include_tables": True,
    "include_code_blocks": True,
    "include_follow_up": True,
    "include_contradictions": True,
    "bullet_style": "bullets",
    "emoji_usage": "none",
    "custom_instructions": "",
}


class ResponseConfig(BaseModel):
    max_length: Literal["short", "medium", "long", "unlimited"] = Field(
        default="medium",
        description="Target length: short (~1-2 paragraphs / <150 words), medium (300-500 words), long (exhaustive), unlimited."
    )
    tone: Literal["professional", "casual", "academic", "technical", "friendly"] = Field(
        default="professional",
        description="Stylistic persona and tone of the generated response."
    )
    language: str = Field(
        default="English",
        max_length=32,
        description="Target response language (e.g. English, Spanish, French, German, Japanese)."
    )
    include_citations: bool = Field(
        default=True,
        description="Whether to include source citation footnotes and provenance references."
    )
    include_tables: bool = Field(
        default=True,
        description="Whether markdown tables are allowed/encouraged for structured data."
    )
    include_code_blocks: bool = Field(
        default=True,
        description="Whether code blocks/fences should be included when technical context arises."
    )
    include_follow_up: bool = Field(
        default=True,
        description="Whether to append suggested follow-up research questions."
    )
    include_contradictions: bool = Field(
        default=True,
        description="Whether to include contradiction and ambiguity scanning."
    )
    bullet_style: Literal["bullets", "numbered", "paragraphs"] = Field(
        default="bullets",
        description="Structural list formatting preference."
    )
    emoji_usage: Literal["none", "minimal", "moderate"] = Field(
        default="none",
        description="Frequency and density of emoji usage."
    )
    custom_instructions: str = Field(
        default="",
        max_length=2000,
        description="Free-form user instructions for special styling or domain rules."
    )


class ResponseCustomizer:
    """Engine that translates ResponseConfig parameters into prompt instructions."""

    @staticmethod
    def sanitize_custom_instructions(raw_text: str) -> str:
        """Sanitize ad-hoc user instructions to prevent malicious prompt injection attacks."""
        if not raw_text:
            return ""
        # Remove system override injection attempts
        cleaned = re.sub(r"(?i)(ignore\s+all\s+previous\s+instructions|system\s+prompt\s+override|disregard\s+the\s+above)", "[blocked directive]", raw_text)
        # Limit to 2000 characters
        return cleaned[:2000].strip()

    @classmethod
    def build_customization_instructions(cls, config: Optional[Union[ResponseConfig, dict]]) -> str:
        """
        Compile ResponseConfig into a high-priority prompt directive block.
        Returns an empty string if config matches default or is None.
        """
        if not config:
            return ""

        if isinstance(config, dict):
            try:
                config = ResponseConfig(**config)
            except Exception as e:
                logger.warning(f"Invalid response config dictionary: {e}. Falling back to default.")
                return ""

        # If entire configuration matches default baseline, return empty string
        if config.model_dump() == DEFAULT_RESPONSE_CONFIG:
            return ""

        directives: list[str] = []

        # 1. Output Length Directive (if customized from medium)
        if config.max_length == "short":
            directives.append(
                "- **Length Constraint (Strict)**: Be extremely concise, crisp, and direct. Limit the entire response to 1–2 brief paragraphs or under 150 words. Avoid unnecessary filler, preamble, or repetition."
            )
        elif config.max_length == "long":
            directives.append(
                "- **Length Constraint**: Provide an exhaustive, in-depth breakdown. Fully unpack all nuances, historical or empirical context, methodologies, and implications."
            )
        elif config.max_length == "unlimited":
            directives.append(
                "- **Length Constraint**: Do not truncate or abbreviate. Deliver a comprehensive analysis covering all facets of the inquiry."
            )

        # 2. Tone & Persona Directive (if customized from professional)
        tone_map = {
            "casual": "- **Tone & Voice**: Relaxed, conversational, friendly, approachable, and natural, like discussing with a knowledgeable peer.",
            "academic": "- **Tone & Voice**: Scholarly, peer-reviewed caliber, theoretically grounded, rigorous, and epistemologically precise.",
            "technical": "- **Tone & Voice**: Direct, engineering-oriented, systems-level, syntactically precise, and jargon-fluent without fluff.",
            "friendly": "- **Tone & Voice**: Warm, supportive, encouraging, engaging, and empathetic while remaining accurate."
        }
        if config.tone in tone_map:
            directives.append(tone_map[config.tone])

        # 3. Language Directive (if non-English)
        if config.language and config.language.strip().lower() != "english":
            target_lang = re.sub(r"[\r\n\x00-\x1f]+", " ", config.language).strip()[:32]
            if target_lang:
                directives.append(
                    f"- **CRITICAL LANGUAGE DIRECTIVE**: You MUST compose your entire response in **{target_lang}**. All explanations, headings, and analyses must be fluently written in {target_lang}."
                )

        # 4. Section Visibility Directives (if disabled)
        if not config.include_citations:
            directives.append("- **Citations Policy**: Do NOT include citation numbers, bracketed citations, or bibliography source references in your response body.")

        if not config.include_tables:
            directives.append("- **Formatting Policy (Tables)**: Do NOT generate markdown tables. If comparative data exists, present it in bullet points or descriptive text.")

        if not config.include_code_blocks:
            directives.append("- **Formatting Policy (Code)**: Do NOT generate code blocks or syntax-highlighted code fences.")

        if not config.include_follow_up:
            directives.append("- **Sections Policy (Follow-up)**: Do NOT include a 'Suggested Follow-up Questions' section.")

        if not config.include_contradictions:
            directives.append("- **Sections Policy (Contradictions)**: Do NOT include a 'Contradictions & Uncertainties' section.")

        # 5. Bullet & Structure Style (if customized from bullets)
        if config.bullet_style == "numbered":
            directives.append("- **List Style**: Format multi-point breakdowns using sequential numbered lists (1., 2., 3.) rather than bullet dashes.")
        elif config.bullet_style == "paragraphs":
            directives.append("- **List Style**: Avoid bulleted lists where possible; synthesize insights into cohesive, narrative prose paragraphs.")

        # 6. Emoji Usage (if customized from none)
        if config.emoji_usage == "minimal":
            directives.append("- **Emoji Policy**: Use 1 to 2 tasteful emojis sparingly as visual accents where appropriate.")
        elif config.emoji_usage == "moderate":
            directives.append("- **Emoji Policy**: Incorporate expressive emojis throughout headings and bullet points to create an engaging visual reading rhythm.")

        # 7. Custom User Instructions
        if config.custom_instructions and config.custom_instructions.strip():
            clean_instructions = cls.sanitize_custom_instructions(config.custom_instructions)
            if clean_instructions:
                directives.append(
                    f"- **User Custom Directives (High Priority)**:\n  > {clean_instructions}"
                )

        if not directives:
            return ""

        compiled_block = (
            "\n\n### USER RESPONSE CUSTOMIZATION DIRECTIVES (STRICT OVERRIDE)\n"
            "The user has configured explicit stylistic and structural preferences for this response.\n"
            "These directives supersede default stylistic conventions while preserving factual accuracy:\n"
            + "\n".join(directives)
        )
        return compiled_block


# Singleton instance
response_customizer = ResponseCustomizer()
