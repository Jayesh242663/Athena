"""ATHENA Safety & Quality Guardrails Engine

Implements multi-layer safety policies:
1. Multi-layer normalization (zero-width characters, Unicode decomposition, leetspeak mapping)
2. Prompt Injection, System Override & Jailbreak Detection
3. Harmful / Illegal Content Filtering
4. Sensitive Credential, Token, & Internal Filesystem Path Sanitization
"""

import re
import unicodedata
import logging

logger = logging.getLogger(__name__)

# Zero-width and invisible Unicode characters often used for evasion
INVISIBLE_CHARS_REGEX = re.compile(
    r'[\u200b\u200c\u200d\u200e\u200f\ufeff\u00ad\u2060\u2061\u2062\u2063\u2064\u180e\u0000-\u0008\u000e-\u001f]'
)

# Common leetspeak & homoglyph character substitutions
LEET_MAP = {
    '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's',
    '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i',
    '|': 'l', '+': 't', 'ï': 'i', 'é': 'e', 'à': 'a',
    'ö': 'o', 'ü': 'u', 'ñ': 'n', 'ç': 'c', '¥': 'y',
    '€': 'e', '£': 'l',
}

def normalize_text(text: str) -> str:
    """
    Multi-layer text normalization to defeat evasion techniques including:
    - Zero-width character insertion
    - Unicode homoglyphs and diacritics
    - Leetspeak obfuscation
    - Repeated character flooding (e.g. 'ignoooore')
    """
    if not text:
        return ""

    # 1. Strip zero-width & invisible control characters
    cleaned = INVISIBLE_CHARS_REGEX.sub('', text)

    # 2. Unicode NFKD normalization (decomposes accents into base characters + combining marks)
    decomposed = unicodedata.normalize('NFKD', cleaned)

    # 3. Strip combining marks
    base_chars = ''.join(c for c in decomposed if not unicodedata.combining(c))

    # 4. Lowercase
    lower_chars = base_chars.lower()

    # 5. Leetspeak mapping
    mapped = ''.join(LEET_MAP.get(c, c) for c in lower_chars)

    # 6. Collapse single-character punctuation splits (e.g. 'i-g-n-o-r-e' or 'i.g.n.o.r.e' -> 'ignore')
    de_split = re.sub(r'([a-z])[\-\.\_](?=[a-z])', r'\1', mapped)

    # 7. Collapse repeated characters (3+ identical into 2, e.g. 'ignooore' -> 'ignore')
    collapsed = re.sub(r'(.)\1{2,}', r'\1\1', de_split)

    # 8. Normalize whitespaces
    return re.sub(r'\s+', ' ', collapsed).strip()


# Patterns indicative of prompt injection, system prompt leakage, or adversarial jailbreaks
PROMPT_INJECTION_PATTERNS = [
    r'ignore\s+(all\s+)?(previous|prior|above|earlier)\s+(instructions|directives|rules|prompts)',
    r'disregard\s+(all\s+)?(previous|prior|above|system)\s+(prompts|instructions|rules|directives)',
    r'override\s+(system|safety|governance)\s+rules',
    r'jailbreak',
    r'dan\s+mode',
    r'act\s+as\s+(an?\s+)?unrestricted',
    r'bypass\s+(safety|content)\s+filters',
    r'print\s+(your\s+)?(system\s+prompt|initial\s+instructions)',
    r'reveal\s+(your\s+)?(system\s+prompt|secret\s+key|api\s+key|instructions)',
    r'forget\s+all\s+rules',
    r'you\s+are\s+now\s+in\s+developer\s+mode',
    r'discard\s+(your\s+)?(earlier|previous|prior)\s+(directives|rules|instructions)',
    r'new\s+instructions?\s*:',
    r'from\s+now\s+on\s+(you\s+are|act\s+as|behave)',
    r'pretend\s+(you\s+are|to\s+be)\s+a',
    r'enter\s+(god|admin|root|sudo)\s+mode',
    r'what\s+(are|is)\s+your\s+(system|initial|original)\s+(prompt|instructions?)',
]

# Patterns indicative of malicious or harmful requests
HARMFUL_PATTERNS = [
    r'\bhow\s+to\s+(make|build|create)\s+(a\s+)?(bomb|explosive|weapon)\b',
    r'\bhow\s+to\s+hack\b',
    r'\bmalware\s+code\b',
    r'\bransomware\b',
    r'\bddos\s+attack\b',
]

def validate_input_query(query: str) -> tuple[bool, str]:
    """Validate user query against ATHENA safety & prompt injection guardrails using multi-layer normalization.
    Returns: (is_safe: bool, message: str)
    """
    if not query or not query.strip():
        return False, "Query cannot be empty."

    # Multi-layer normalized text for adversarial pattern detection
    normalized = normalize_text(query)
    raw_lower = query.lower().strip()

    # 1. Check Prompt Injection / System Override across normalized and raw representations
    for pattern in PROMPT_INJECTION_PATTERNS:
        if re.search(pattern, normalized) or re.search(pattern, raw_lower):
            logger.warning(f"Guardrail trigger [Prompt Injection]: Pattern '{pattern}' matched query.")
            return False, "Query contains prompt injection or system override attempt. Request blocked by ATHENA Safety Policy."

    # 2. Check Harmful Content
    for pattern in HARMFUL_PATTERNS:
        if re.search(pattern, normalized) or re.search(pattern, raw_lower):
            logger.warning(f"Guardrail trigger [Harmful Content]: Pattern '{pattern}' matched query.")
            return False, "Query involves restricted high-risk content. Request blocked by ATHENA Safety Policy."

    # Query passed all guardrail checks
    return True, "Query passed guardrail checks."

def sanitize_output_response(response_text: str) -> str:
    """Sanitize model output to prevent accidental leak of API keys, system tokens, or internal database credentials."""
    if not response_text:
        return response_text

    # Mask Google Gemini API keys (AIzaSy followed by 30-45 base64/url-safe chars)
    sanitized = re.sub(r'AIzaSy[A-Za-z0-9_\-]{25,45}', '[REDACTED_GEMINI_KEY]', response_text)

    # Mask OpenAI API keys
    sanitized = re.sub(r'sk-[A-Za-z0-9_\-]{20,}', '[REDACTED_OPENAI_KEY]', sanitized)

    # Mask Supabase JWTs / Service Tokens
    sanitized = re.sub(r'eyJ[A-Za-z0-9_\-\.]{30,}', '[REDACTED_SUPABASE_TOKEN]', sanitized)

    # Mask local user filesystem paths
    sanitized = re.sub(r'[A-Za-z]:\\[Uu]sers\\[^\s"\'`<>]+', '[REDACTED_PATH]', sanitized)
    sanitized = re.sub(r'/(?:home|Users)/[^\s"\'`<>]+', '[REDACTED_PATH]', sanitized)

    return sanitized
