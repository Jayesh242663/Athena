import re
import json
import logging
from services.llm_client import generate_llm_response

logger = logging.getLogger(__name__)

SYSTEM_EXTRACTION_PROMPT = """You are an expert Knowledge Graph Extraction system.
Your task is to analyze document text and extract:
1. Entities (name, type: Person, Organization, Concept, Model, Product, Location, Event, Technology)
2. Relationships (source_entity, relation, target_entity, confidence)

Output MUST be strictly valid JSON in this format:
{
  "entities": [
    {"name": "Entity Name", "type": "Concept"}
  ],
  "relationships": [
    {"source": "Entity A", "relation": "connects_to", "target": "Entity B", "confidence": 0.9}
  ]
}"""

def fallback_heuristic_extraction(text: str) -> dict:
    """Fallback rule-based extraction when no API key is set."""
    entities = []
    relationships = []
    
    # Capitalized terms as candidate entities
    words = re.findall(r'\b[A-Z][a-zA-Z0-9_\-\.]+\b', text)
    unique_words = list(set(words))[:12]
    
    for word in unique_words:
        if len(word) > 2:
            entities.append({"name": word, "type": "Concept"})
            
    for i in range(len(entities) - 1):
        relationships.append({
            "source": entities[i]["name"],
            "relation": "related_to",
            "target": entities[i+1]["name"],
            "confidence": 0.75
        })
        
    return {"entities": entities, "relationships": relationships}

async def extract_knowledge_from_text(text: str) -> dict:
    """Extract entities and triplets from text chunk using API LLM or fallback."""
    user_prompt = f"Extract knowledge graph triplets from this text:\n\n{text}"
    
    response_text = await generate_llm_response(user_prompt, SYSTEM_EXTRACTION_PROMPT)
    
    if not response_text:
        return fallback_heuristic_extraction(text)
        
    try:
        # Clean markdown backticks if present
        clean_json = response_text.replace("```json", "").replace("```", "").strip()
        data = json.loads(clean_json)
        return {
            "entities": data.get("entities", []),
            "relationships": data.get("relationships", [])
        }
    except Exception as e:
        logger.error(f"Failed to parse LLM JSON extraction: {e}")
        return fallback_heuristic_extraction(text)
