ATHENA v4.0 — Feature Implementation Plan
7 major features to transform Athena from a document RAG engine into a full Knowledge Intelligence Platform with auto-graphing, multi-model orchestration, personality indexing, response customization, performance-aware routing, OCR, and next-generation prompts.

Current Architecture Summary
Layer	Stack	Key Files
Frontend	React + Vite + Chart.js + react-chartjs-2	
HomePage.jsx
, 
ChartEngine.jsx
, 
PromptBar.jsx
Backend	FastAPI + Python + Supabase + NetworkX + pgvector	
reasoning.py
, 
llm_client.py
, 
graph_service.py
LLM	Gemini (primary) + OpenAI (secondary)	Single-provider per request via settings.LLM_PROVIDER
Modes	20 response modes across 6 domains	
modes/
 (20 .md prompt files)
DB	Supabase PostgreSQL + pgvector + Storage	
supabase_schema.sql
Feature 1: Auto-Generate Graph & Show in Chat
Problem
Currently, ChartEngine.jsx exists but charts are only rendered on the DataVisualizerPage. The reasoning pipeline (execute_graph_rag_query) returns chart: null in every response. There is no logic to auto-detect when data should be visualized and auto-generate chart JSON for inline chat rendering.

Design
The LLM will be instructed (via an enhanced system prompt injection) to output a structured ````chartcode fence when the answer involves quantitative data. The backend will parse this from the LLM response, validate it, and return it as achartfield in the API response. The frontendHomePage.jsxwill detectmsg.chartand render` inline.

Proposed Changes
Backend
[MODIFY] 
reasoning.py
Add a chart extraction post-processor function extract_chart_from_response(answer: str) -> tuple[str, dict | None] that:
Scans the LLM response for ```chart\n{...}\n``` or ```json:chart\n{...}\n``` fenced blocks
Parses the JSON, validates it has type, labels, datasets keys
Returns (clean_answer_without_fence, chart_data) or (original_answer, None)
Call this post-processor in execute_graph_rag_query() after receiving LLM output (line ~634), before assembling the result dict
Populate result["chart"] with the extracted chart data
[MODIFY] 
model_response.md
Add a new section "CHART GENERATION PROTOCOL" instructing the LLM:
When the answer involves numeric comparisons, trends, distributions, or ranked data → emit a ```chart block
Strict JSON schema: { "type": "bar|line|pie|doughnut|radar|scatter", "title": "...", "labels": [...], "datasets": [{ "label": "...", "data": [...] }] }
When NOT to chart (qualitative answers, single values, yes/no)
[NEW] 
services/chart_extractor.py
Standalone module for chart JSON extraction, validation, and sanitization
Schema validation using Pydantic model ChartPayload
Fallback: if LLM doesn't emit a chart block but the response has a markdown table with numeric data, auto-generate a bar chart from the table
Frontend
[MODIFY] 
HomePage.jsx
In the message rendering loop (assistant messages), check msg.chart:
jsx

{msg.chart && <ChartEngine chartData={msg.chart} compactMode={true} />}
Add a chart toggle button (expand/collapse) for inline charts
Add "Download as PNG" button using Chart.js toBase64Image()
[MODIFY] 
ChartEngine.jsx
Add a new compactMode layout optimized for inline chat bubbles (max-height 320px, responsive width)
Ensure chartData prop can accept the backend's chart JSON directly without transformation
Schema
No database changes required — chart data is stored in the existing chat_messages.metadata.chart JSONB field.

Feature 2: Multi-Model Response
Problem
Currently, Athena uses a single LLM provider (settings.LLM_PROVIDER = "gemini" or "openai"). There is no ability to query multiple models simultaneously and compare/merge their outputs.

Design
Introduce a Multi-Model Orchestrator that:

Sends the same prompt to 2–3 configured models in parallel
Returns each model's response side-by-side (comparison mode) or merges them into a synthesized consensus (synthesis mode)
User selects mode via a toggle in the PromptBar
Proposed Changes
Backend
[NEW] 
services/multi_model.py
MultiModelOrchestrator class with methods:
async query_all(prompt, system_instruction, models: list[dict]) -> list[ModelResponse]
Uses asyncio.gather() for parallel execution
Each model config: { "provider": "gemini|openai", "model_name": "...", "api_key": "..." }
Returns list of { "model_name": str, "provider": str, "response": str, "latency_ms": int, "token_count": int }
async synthesize_responses(responses: list[ModelResponse], query: str) -> str
Uses the primary model to synthesize a consensus answer from all model outputs
Highlights agreements and disagreements
[MODIFY] 
llm_client.py
Refactor generate_llm_response() to accept optional provider and model_name overrides (instead of always reading from global settings)
Add generate_llm_response_with_config(prompt, system_instruction, provider, model_name, api_key, temperature) — explicit config method
Support additional providers: "anthropic" (Claude via Anthropic SDK) as a stretch goal
[MODIFY] 
config.py
Add OPENAI_MODEL_NAME: str = "gpt-4o-mini" and GEMINI_MODEL_NAME: str = "gemini-2.5-flash" for multi-model defaults
Add MULTI_MODEL_ENABLED: bool = False feature flag
[NEW] 
routes/multi_model.py
POST /api/reason/multi-model endpoint:
Accepts { "query", "mode", "models": ["gemini-2.5-flash", "gpt-4o-mini"], "strategy": "compare|synthesize" }
Returns { "responses": [...], "synthesis": "..." }
[MODIFY] 
reasoning.py
Add execute_multi_model_query() function that wraps build_reasoning_context() + MultiModelOrchestrator.query_all()
Frontend
[MODIFY] 
PromptBar.jsx
Add a "Multi-Model" toggle button (icon: compare_arrows)
When active, show a model selector dropdown allowing 2–3 model choices
Display "Compare" / "Synthesize" strategy toggle
[MODIFY] 
HomePage.jsx
When multi-model response is received:
Compare mode: Render responses in side-by-side columns with model name badges
Synthesize mode: Show the consensus answer with an expandable "Individual Model Responses" accordion
Add model attribution badges (e.g., 🔵 Gemini / 🟢 GPT-4o) with latency indicators
[MODIFY] 
SettingsPage.jsx
Add "Multi-Model Configuration" section under AI Engine tab:
Enable/disable multi-model
Configure secondary model provider + API key
Set default comparison strategy
Schema
Add to user_settings table:

sql

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS multi_model_enabled BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS secondary_provider TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS secondary_model TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS secondary_api_key TEXT DEFAULT '';
Feature 3: Multi-Personality Index via .md File Input
Problem
Currently, Athena has a fixed system prompt (model_response.md) and 20 mode-specific prompts. Users cannot define custom AI personas/personalities by uploading their own .md instruction files.

Design
Allow users to upload .md files that define custom personality profiles (e.g., "Socratic Tutor", "Devil's Advocate", "Domain Expert in Oncology"). These are stored in Supabase and injected as a personality layer on top of the mode system prompt.

Proposed Changes
Backend
[NEW] 
routes/personalities.py
CRUD endpoints:
POST /api/personalities/upload — Upload .md file, validate, store in Supabase
GET /api/personalities — List all user personalities
GET /api/personalities/{id} — Get personality details
PUT /api/personalities/{id} — Update personality content
DELETE /api/personalities/{id} — Delete personality
POST /api/personalities/{id}/activate — Set as active personality
Validation: file must be .md, max 10KB, must contain at least one heading
[NEW] 
services/personality_engine.py
PersonalityEngine class:
load_personality(personality_id, user_id) -> str — Fetches personality markdown from Supabase
merge_personality_with_mode(personality_md, mode_prompt) -> str — Composes the final system instruction by prepending personality context above mode-specific instructions
parse_personality_metadata(md_content) -> dict — Extracts frontmatter (name, description, traits, constraints) from the .md file
Personality .md file format:
markdown

---
name: "Socratic Tutor"
description: "Guides through questions, never gives direct answers"
traits: ["questioning", "patient", "methodical"]
constraints: ["never reveal answers directly", "always ask follow-up"]
---
## Personality Instructions
You approach every query by asking clarifying questions first...
[MODIFY] 
reasoning.py
Modify load_system_prompt(mode) → load_system_prompt(mode, personality_id=None, user_id=None)
If personality_id is provided, load the personality .md from Supabase and merge it with the mode prompt
Pass personality_id through from the API route
[MODIFY] 
routes/reasoning.py
Accept optional personality_id in the /api/reason/query payload
Pass it through to execute_graph_rag_query()
Frontend
[NEW] 
PersonalityManager.jsx
Upload .md file component with drag-and-drop
List of uploaded personalities with activate/deactivate toggle
Preview panel showing parsed personality traits and instructions
Edit mode for inline editing of personality content
[MODIFY] 
PromptBar.jsx
Add a "Personality" selector (icon: psychology_alt) next to the mode selector
Shows active personality badge when one is selected
Quick-switch between personalities
[MODIFY] 
SettingsPage.jsx
Add "Personality Profiles" tab:
Upload/manage personality .md files
Set default personality per domain
Preview personality effect on system prompt
Schema
sql

CREATE TABLE IF NOT EXISTS public.personalities (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  traits TEXT[] DEFAULT '{}',
  constraints TEXT[] DEFAULT '{}',
  content TEXT NOT NULL,
  is_active BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.personalities ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can manage own personalities"
  ON public.personalities FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
Feature 4: Customization of Model Response
Problem
Users currently have no control over how the model structures its response beyond selecting a mode. They can't adjust output length, tone, formatting preferences, language, or section visibility.

Design
Add a Response Customization Panel that lets users configure per-session or global response preferences. These preferences are injected as additional system prompt instructions.

Proposed Changes
Backend
[NEW] 
services/response_customizer.py
ResponseCustomizer class:
build_customization_instructions(config: ResponseConfig) -> str
Takes a ResponseConfig object and generates prompt instructions
ResponseConfig Pydantic model:
python

class ResponseConfig(BaseModel):
    max_length: Literal["short", "medium", "long", "unlimited"] = "medium"
    tone: Literal["professional", "casual", "academic", "technical", "friendly"] = "professional"
    language: str = "English"
    include_citations: bool = True
    include_tables: bool = True
    include_code_blocks: bool = True
    include_follow_up: bool = True
    include_contradictions: bool = True
    bullet_style: Literal["bullets", "numbered", "paragraphs"] = "bullets"
    emoji_usage: Literal["none", "minimal", "moderate"] = "none"
    custom_instructions: str = ""
[MODIFY] 
reasoning.py
Modify load_system_prompt() to accept an optional ResponseConfig and append customization instructions to the system prompt
Modify execute_graph_rag_query() to accept and forward response_config from the API payload
[MODIFY] 
routes/reasoning.py
Accept optional response_config: dict in the /api/reason/query payload
Deserialize into ResponseConfig and pass through
Frontend
[NEW] 
ResponseCustomizer.jsx
Slide-out panel or modal with:
Length: Slider/radio (Short / Medium / Long / Unlimited)
Tone: Dropdown (Professional, Casual, Academic, Technical, Friendly)
Language: Dropdown with 10+ language options
Sections: Toggles for Citations, Tables, Code Blocks, Follow-up, Contradictions
Format: Bullet style selector, Emoji preference
Custom Instructions: Free-text textarea for ad-hoc instructions
"Save as Default" button to persist preferences
"Reset to Defaults" button
[MODIFY] 
PromptBar.jsx
Add a "Customize" button (icon: tune) that opens the ResponseCustomizer panel
Show active customization indicator (e.g., "3 customizations active" badge)
[MODIFY] 
SettingsPage.jsx
Add "Response Defaults" section for setting global response customization preferences
Schema
Add to user_settings:

sql

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS response_config JSONB DEFAULT '{}';
Feature 5: Performance-Based Model Response
Problem
There is no telemetry or feedback loop. Athena doesn't track which model performs better for which query types, and users can't rate responses.

Design
Implement a Performance Tracking & Adaptive Routing system:

Track response quality metrics (latency, user ratings, token count)
Let users rate responses (thumbs up/down + optional feedback)
Build a performance index per model-per-mode that informs future model selection
Proposed Changes
Backend
[NEW] 
services/performance_tracker.py
PerformanceTracker class:
record_response_metrics(user_id, query, mode, model, latency_ms, token_count, response_length) — Logs each response
record_user_rating(response_id, rating, feedback) — Stores user feedback
get_model_performance_index(user_id, mode) -> dict — Returns performance stats per model per mode
get_recommended_model(user_id, mode, query_type) -> str — Recommends best model based on historical performance
get_performance_dashboard(user_id) -> dict — Returns aggregated performance analytics
[NEW] 
routes/performance.py
POST /api/performance/rate — Submit rating for a response { "message_id", "rating": 1-5, "feedback": "..." }
GET /api/performance/stats — Get aggregated performance statistics
GET /api/performance/recommend?mode=research — Get recommended model for a mode
[MODIFY] 
reasoning.py
After LLM response, call performance_tracker.record_response_metrics() with latency, token count, etc.
Optionally use get_recommended_model() to auto-select the best model for the query type when auto_model is enabled
[MODIFY] 
routes/reasoning.py
Include response_id and latency_ms in the response payload for frontend to associate ratings
Frontend
[MODIFY] 
HomePage.jsx
Add response rating buttons under each assistant message:
Thumbs up / Thumbs down icons
Optional "Give feedback" text input on thumbs down
Visual confirmation on rating submission
Show model name + latency badge on each response (e.g., ⚡ Gemini 2.5 Flash · 1.2s)
[NEW] 
PerformanceDashboard.jsx
Embedded in SettingsPage or as a standalone analytics view:
Average response time per model
User satisfaction ratings per model per mode
Total queries served per model
Recommended model indicator
Charts: Line chart of response times over time, Bar chart of ratings distribution
[MODIFY] 
SettingsPage.jsx
Add "Performance & Analytics" tab with embedded PerformanceDashboard
Toggle for "Auto-select best model" (performance-based routing)
Schema
sql

CREATE TABLE IF NOT EXISTS public.response_metrics (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  conversation_id TEXT,
  query TEXT NOT NULL,
  mode TEXT DEFAULT 'quick',
  model_provider TEXT NOT NULL,
  model_name TEXT NOT NULL,
  latency_ms INT NOT NULL,
  token_count INT DEFAULT 0,
  response_length INT DEFAULT 0,
  user_rating INT CHECK (user_rating BETWEEN 1 AND 5),
  user_feedback TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.response_metrics ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can manage own metrics"
  ON public.response_metrics FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
CREATE INDEX idx_response_metrics_user_mode ON public.response_metrics(user_id, mode);
CREATE INDEX idx_response_metrics_model ON public.response_metrics(model_provider, model_name);
Feature 6: OCR Implementation
Problem
Athena currently supports PDF (text-based), DOCX, TXT, CSV, and Markdown. Scanned PDFs, images (PNG/JPG/TIFF), and handwritten documents are not processable because there is no OCR pipeline.

Design
Add an OCR extraction pipeline that:

Detects if a PDF is image-based (scanned) or text-based
Processes image files (PNG, JPG, JPEG, TIFF, BMP, WebP) via OCR
Uses Tesseract OCR (local, free) as the primary engine
Optionally uses Gemini Vision API for higher-quality extraction as a premium fallback
Extracted text flows into the same ingestion pipeline (chunking → embedding → graph extraction)
Proposed Changes
Backend
[NEW] 
services/ocr_engine.py
OCREngine class:
is_scanned_pdf(content_bytes) -> bool — Detects if PDF has extractable text or is image-based
extract_text_from_image(image_bytes, language="eng") -> str — Uses Tesseract for OCR
extract_text_from_scanned_pdf(pdf_bytes, language="eng") -> list[dict] — Converts each page to image, runs OCR, returns per-page text
extract_text_with_vision_api(image_bytes) -> str — Uses Gemini Vision or OpenAI Vision as premium fallback
preprocess_image(image_bytes) -> bytes — Deskew, denoise, contrast enhancement using Pillow
Configuration:
OCR_ENGINE: str = "tesseract" (options: "tesseract", "vision_api", "auto")
OCR_LANGUAGE: str = "eng"
Auto mode: try Tesseract first, fall back to Vision API if confidence is low
[MODIFY] 
services/ingestion.py
Add image file type support: PNG, JPG, JPEG, TIFF, BMP, WebP
For PDF files: check if scanned → route to OCR pipeline
For image files: route directly to OCR pipeline
Extracted OCR text flows into the existing chunking + embedding pipeline
[MODIFY] 
routes/documents.py
Update allowed file types to include image formats
Add ocr_enabled: bool = True form parameter
Return ocr_pages_processed count in response
[MODIFY] 
config.py
Add OCR configuration:
python

OCR_ENGINE: str = "tesseract"
OCR_LANGUAGE: str = "eng"
OCR_CONFIDENCE_THRESHOLD: float = 0.6
[MODIFY] 
requirements.txt
Add:

pytesseract>=0.3.10
Pillow>=10.0.0
pdf2image>=1.16.3
Frontend
[MODIFY] 
LibraryPage.jsx
Show OCR badge on documents processed via OCR
Display "OCR Quality" confidence indicator
Add image file type icons
[MODIFY] 
SettingsPage.jsx
Add OCR configuration section:
OCR Engine selector (Tesseract / Vision API / Auto)
Language selector for OCR
Confidence threshold slider
WARNING

Dependency: Tesseract OCR must be installed on the system (apt install tesseract-ocr on Linux, choco install tesseract on Windows, or bundled binary). pdf2image requires poppler-utils for PDF-to-image conversion. These are OS-level dependencies that must be documented in README.

Feature 7: Enhancement of All Mode Prompts
Problem
The existing 20 mode prompts are functional but lack:

Chain-of-thought reasoning instructions
Structured output guidance for consistent parsing
Anti-hallucination guardrails in the prompts themselves
Real-world grounding (dates, current context awareness)
Domain-specific expertise depth (e.g., legal modes lack jurisdictional awareness)
Consistent citation formatting across modes
Cross-mode consistency in branding and formatting
Design
Rewrite all 20 mode prompts with:

A shared preamble block (identity, branding, anti-hallucination, citation rules)
Mode-specific deep expertise instructions
Structured output templates with clear section markers
Chart generation awareness (from Feature 1)
Current date/context awareness injection
Anti-hallucination safeguards ("If evidence doesn't exist, say so explicitly")
Proposed Changes
Backend
[MODIFY] 
model_response.md
Add anti-hallucination safeguards: explicit instructions to never fabricate data, always cite sources
Add chart generation protocol (from Feature 1)
Add date/context awareness placeholder: The current date is {CURRENT_DATE}
Add multi-model awareness: "Your output will be compared against other models"
Strengthen citation formatting with explicit examples
[MODIFY] All 20 mode prompt files in 
modes/
Each prompt will be enhanced with the following pattern:

Mode	Key Enhancements
quick.md	Add "If data is ambiguous, state the ambiguity rather than guessing". Add chart trigger for numeric answers.
compact.md	Add structured output markers. Add "Include 1 follow-up question".
detailed.md	Add chain-of-thought reasoning instruction. Add contradiction scanning. Add chart generation for data sections.
research.md	Add meta-analysis instructions, effect size awareness, p-value interpretation guidelines. Add literature taxonomy.
analyst.md	Add statistical rigor: confidence intervals, trend detection, outlier flagging. Auto-chart instruction for every table.
explainer.md	Add Bloom's Taxonomy awareness, scaffolding technique, prerequisite identification. Add analogy generation.
quiz.md	Add Bloom's level tagging per question, difficulty scaling, distractor design principles. Add answer explanation quality.
study-notes.md	Add spaced repetition cue formatting, Cornell Notes structure option, mnemonic generation.
executive.md	Add ROI/TCO estimation framework, stakeholder impact matrix, decision urgency classification.
strategy.md	Add Porter's Five Forces, Blue Ocean, Jobs-to-be-Done framework references. Add competitive landscape mapping.
code-review.md	Add OWASP Top 10 security checklist, cyclomatic complexity awareness, DRY/SOLID principles check.
debug.md	Add systematic debugging methodology (isolate → reproduce → diagnose → fix → verify). Add stack trace parsing guidance.
architect.md	Add C4 model awareness, trade-off matrices (CAP theorem, consistency vs. availability). Add Mermaid diagram generation.
docs.md	Add OpenAPI 3.1 spec formatting, JSDoc/Python docstring standards. Add usage examples requirement.
brainstorm.md	Add SCAMPER technique, lateral thinking triggers, idea clustering methodology.
critique.md	Add Rubric-based evaluation with scoring dimensions. Add constructive criticism framework.
narrative.md	Add story arc structure (Setup → Conflict → Resolution), audience awareness, tone calibration.
brief.md	Add IRAC awareness (Issue, Rule, Application, Conclusion), jurisdictional context, precedent citation format.
case-analysis.md	Add multi-jurisdiction comparison, dissenting opinion analysis, ratio decidendi extraction.
compliance.md	Add regulatory framework mapping (GDPR, SOC2, HIPAA, ISO 27001). Add risk severity matrix.
[MODIFY] 
reasoning.py
In load_system_prompt(), inject dynamic context:
{CURRENT_DATE} → current date string
{USER_DOMAIN} → user's selected domain(s)
{DOCUMENT_COUNT} → number of indexed documents
{PROJECT_NAME} → active project name if applicable
Feature 8: Guest Chat for Non-Logged-In Users
Problem
Currently, the entire application is gated behind ProtectedRoute — all routes under /* redirect unauthenticated users to /login. This means potential users cannot try Athena at all without creating an account first, creating a significant adoption barrier. There is no way to demo or experience the product before committing to sign up.

Design
Introduce a Guest Mode that allows unauthenticated visitors to:

Upload 3–5 documents (stored only in server memory / temp storage, never persisted to Supabase)
Ask up to ~10 questions (full Graph-RAG pipeline, but using ephemeral in-memory vector + graph stores)
Experience the full chat UI with all response modes
Nothing is saved to the database — no chat history, no document records, no user profile
After the quota is exhausted, a gentle CTA prompts them to sign up to unlock unlimited access
If the user closes the tab/browser, all ephemeral data is purged
Architecture: Ephemeral Sandbox Pipeline

Guest visits /try → GuestChatPage renders
  ↓
Upload doc → POST /api/guest/upload → File parsed in memory → Chunks stored in GuestSandbox (Python dict keyed by session_token)
  ↓
Ask question → POST /api/guest/query → Chunks searched via in-memory cosine similarity (no Supabase) → LLM call → Response returned
  ↓
Quota hit (10 questions or 5 docs) → Frontend shows sign-up CTA overlay
  ↓
Tab closed / TTL expired → Background cleanup purges GuestSandbox
Key principle: Zero database writes. The guest session exists entirely in backend memory with a TTL-based auto-cleanup.

Proposed Changes
Backend
[NEW] 
services/guest_sandbox.py
GuestSandbox singleton class managing ephemeral guest sessions:
python

class GuestSandbox:
    _sessions: dict[str, GuestSession]  # session_token → GuestSession
    
    class GuestSession:
        token: str
        created_at: float
        documents: list[dict]          # [{"id", "filename", "file_type", "chunks": [...]}]
        chunks: list[dict]             # Flat list of all text chunks with embeddings
        embeddings: np.ndarray         # Pre-computed embedding matrix for fast cosine search
        graph: nx.Graph                # In-memory mini knowledge graph
        question_count: int            # Counter (max 10)
        document_count: int            # Counter (max 5)
        messages: list[dict]           # In-memory chat history for context
Methods:
create_session() -> str — Generates a unique session token (UUID4), initializes empty GuestSession, returns token
get_session(token) -> GuestSession | None — Retrieves session, returns None if expired or not found
add_document(token, filename, content_bytes) -> dict — Parses document, chunks text, computes embeddings, extracts graph triplets, stores in session. Returns doc metadata. Raises QuotaExceeded if document_count >= 5
search_chunks(token, query, top_k=5) -> list[dict] — In-memory cosine similarity search against session's embeddings (using numpy dot product, no Supabase)
query_subgraph(token, query) -> dict — Queries the session's in-memory NetworkX graph
increment_question(token) -> bool — Increments question counter, returns False if quota exceeded (>= 10)
destroy_session(token) — Immediately purges all session data from memory
cleanup_expired() — Background sweep that removes sessions older than GUEST_SESSION_TTL (default: 30 minutes)
Configuration constants:
python

GUEST_MAX_DOCUMENTS = 5
GUEST_MAX_QUESTIONS = 10
GUEST_SESSION_TTL = 1800   # 30 minutes
GUEST_MAX_FILE_SIZE = 5 * 1024 * 1024  # 5MB per file
GUEST_MAX_SESSIONS = 50    # Max concurrent guest sessions (memory protection)
TTL cleanup: Register an asyncio background task in FastAPI lifespan that runs cleanup_expired() every 5 minutes
[NEW] 
routes/guest.py
POST /api/guest/session — Create a new guest session, returns { "session_token": "...", "limits": { "max_documents": 5, "max_questions": 10, "ttl_seconds": 1800 } }
POST /api/guest/upload — Upload a document to guest sandbox
Headers: X-Guest-Token: <session_token>
Body: multipart file upload
Returns: { "document": { "id", "filename", "chunks_created" }, "remaining_uploads": N }
Validates: file size (≤5MB), file type (PDF, DOCX, TXT, MD, CSV), document quota
POST /api/guest/query — Query the guest sandbox
Headers: X-Guest-Token: <session_token>
Body: { "query": "...", "mode": "quick" }
Internally: searches guest's in-memory chunks + graph, builds context, calls LLM, returns structured response
Returns: { "answer", "evidence", "subgraph", "remaining_questions": N, "chart": ... }
Validates: question quota, session validity
GET /api/guest/status — Check guest session status
Returns: { "documents_uploaded": N, "questions_asked": N, "remaining_documents": N, "remaining_questions": N, "expires_in_seconds": N }
DELETE /api/guest/session — Explicitly destroy guest session and free memory
Rate limiting: Stricter rate limits than authenticated users:
/api/guest/upload: 5/minute
/api/guest/query: 10/minute
/api/guest/session: 3/minute (prevents session flooding)
[MODIFY] 
main.py
Import and include guest_router
Add background task in lifespan() for GuestSandbox.cleanup_expired() periodic sweep:
python

async def _guest_cleanup_loop():
    while True:
        guest_sandbox.cleanup_expired()
        await asyncio.sleep(300)  # Every 5 minutes
# In lifespan():
asyncio.create_task(_guest_cleanup_loop())
[MODIFY] 
config.py
Add guest mode settings:
python

GUEST_MODE_ENABLED: bool = True
GUEST_MAX_DOCUMENTS: int = 5
GUEST_MAX_QUESTIONS: int = 10
GUEST_SESSION_TTL: int = 1800
GUEST_MAX_FILE_SIZE: int = 5242880  # 5MB
[MODIFY] 
services/reasoning.py
Add execute_guest_query() function — a stripped-down version of execute_graph_rag_query() that:
Uses GuestSandbox.search_chunks() instead of vector_store.search_similar_chunks() (no Supabase)
Uses GuestSandbox.query_subgraph() instead of graph_engine.query_subgraph() (in-memory graph)
Still uses load_system_prompt(mode) for mode-specific prompts
Still calls generate_llm_response() for the LLM call (same API)
Skips caching, skips DB filename resolution, skips project scoping
Adds a footer note: "You are using Athena in Guest Mode. Sign up to unlock unlimited documents, chat history, and advanced features."
Frontend
[NEW] 
pages/GuestChatPage.jsx
Standalone page at /try route — renders a simplified version of the chat interface:
No sidebar (clean, focused experience)
Compact header with Athena logo + "Guest Mode" badge + "Sign Up" CTA button
Document upload zone (drag-and-drop, shows uploaded doc list with count badge: 3/5 documents)
Chat interface identical to HomePage but with in-memory messages (never saved)
Mode selector (all 20 modes available)
Quota indicator bar at the top: Questions: 7/10 · Documents: 3/5 · Session expires in 24:35
Quota exhausted overlay: When 10 questions are reached, show a glassmorphic overlay:

"You've explored the limits of Guest Mode!"
"Sign up for free to unlock unlimited questions, document storage, 
 knowledge graphs, and AI-powered analytics."
[Create Free Account]   [Continue Browsing]
All state is held in React useState — no localStorage, no Supabase writes
Guest session lifecycle:
On mount → POST /api/guest/session → store session_token in state
Upload → POST /api/guest/upload with X-Guest-Token header
Query → POST /api/guest/query with X-Guest-Token header
On unmount / tab close → DELETE /api/guest/session via navigator.sendBeacon() or beforeunload
[NEW] 
components/GuestQuotaBar.jsx
Animated progress bar showing:
Questions used / remaining (circular progress or linear bar)
Documents uploaded / remaining
Session countdown timer
Subtle pulse animation when approaching quota limits
[MODIFY] 
App.jsx
Add /try as a public route (alongside /login, /signup, /reset-password):
jsx

{/* Public Guest Experience */}
<Route path="/try" element={<GuestChatPage />} />
This route is outside the <ProtectedRoute> wrapper, so no auth is required
[MODIFY] 
LoginPage.jsx
Add a "Try without account" / "Try Athena Free" link below the login form that navigates to /try
Styled as a secondary action: Don't have an account? Try Athena as a guest →
[MODIFY] 
SignupPage.jsx
Add same "Try as guest" link for users who want to explore before signing up
Schema
No database changes required. This is the core design principle — guest sessions are entirely ephemeral and in-memory. Nothing touches Supabase.

Security & Abuse Prevention
Concern	Mitigation
Memory exhaustion	GUEST_MAX_SESSIONS = 50 cap, per-file 5MB limit, TTL auto-cleanup
API abuse / scraping	Strict rate limits (5 uploads/min, 10 queries/min, 3 sessions/min)
LLM cost abuse	10 question hard limit per session, only quick and compact modes use low top_k
Session hijacking	UUID4 session tokens (128-bit entropy), tokens never stored in cookies or localStorage
IP-based flooding	Rate limit /api/guest/session to 3/minute per IP
Large file DoS	5MB file size limit enforced server-side before any processing
Open Questions
IMPORTANT

Q1 — Multi-Model Provider Scope: Should we support only Gemini + OpenAI initially, or also add Anthropic (Claude) and Groq (Llama) in v4.0?

IMPORTANT

Q2 — OCR System Dependency: Tesseract + Poppler requires OS-level installation. Should we default to Gemini Vision API for OCR instead (no OS deps, but requires API key and costs money), or make Tesseract the primary with Vision API as optional?

IMPORTANT

Q3 — Performance Routing Automation: Should "Auto-select best model" be opt-in or opt-out? Should it override user's manual model selection, or only suggest?

IMPORTANT

Q4 — Personality Persistence: Should personality profiles be shared across all projects, or project-specific? Should we support a "community personalities" marketplace later?

IMPORTANT

Q5 — Chart Generation Reliability: LLMs sometimes produce malformed JSON. Should we implement a retry mechanism (re-prompt the LLM if chart JSON is invalid), or rely solely on the markdown-table-to-chart fallback?

IMPORTANT

Q6 — Guest Mode Quotas: The plan proposes 5 documents and 10 questions. Should we adjust these limits? Also, should guest users have access to all 20 modes or only a subset (e.g., quick, compact, detailed) to reduce LLM costs?

IMPORTANT

Q7 — Guest-to-Authenticated Migration: When a guest user signs up after trying guest mode, should we offer to migrate their in-memory documents and chat history into their new account? This would require temporarily buffering data and replaying it into Supabase after signup.

Implementation Priority & Phasing
Phase	Features	Estimated Effort	Dependencies
Phase 1	Feature 7 (Prompt Enhancement)	2–3 days	None — foundational, improves all responses immediately
Phase 2	Feature 1 (Auto Chart in Chat)	3–4 days	Feature 7 (chart generation instructions in prompts)
Phase 3	Feature 8 (Guest Chat for Non-Logged-In Users)	3–4 days	None — high user-acquisition impact, can run parallel
Phase 4	Feature 4 (Response Customization)	2–3 days	None
Phase 5	Feature 6 (OCR)	3–4 days	OS-level deps (Tesseract, Poppler)
Phase 6	Feature 3 (Personality Index)	3–4 days	Feature 4 (builds on customization infra)
Phase 7	Feature 5 (Performance Tracking)	3–4 days	None
Phase 8	Feature 2 (Multi-Model)	4–5 days	Feature 5 (performance data informs routing)
Total estimated effort: 23–31 days

Verification Plan
Automated Tests
pytest tests/test_chart_extractor.py — Test chart JSON extraction from various LLM output formats
pytest tests/test_multi_model.py — Test parallel model invocation and synthesis
pytest tests/test_personality_engine.py — Test .md parsing, merging, and CRUD
pytest tests/test_response_customizer.py — Test config-to-prompt generation
pytest tests/test_performance_tracker.py — Test metrics recording and retrieval
pytest tests/test_ocr_engine.py — Test OCR on sample images and scanned PDFs
Backend server should start without errors: uvicorn main:app --reload --port 8000
Frontend should build without errors: npm run build
Manual Verification
Chart: Send queries with numeric data (e.g., "Compare revenue by state from @sales.csv") → verify inline chart renders in chat
Multi-Model: Enable multi-model, send query → verify side-by-side and synthesized responses
Personality: Upload a custom personality .md, activate it, query → verify response tone changes
Customization: Set tone to "casual", length to "short" → verify response adjusts accordingly
Performance: Rate multiple responses → verify dashboard shows accurate analytics
OCR: Upload a scanned PDF and a PNG image → verify text extraction and graph generation
Prompts: Test each of the 20 modes with a representative query → verify improved output quality, structure, and citation formatting
Guest Mode:
Open /try in an incognito window (no auth) → verify GuestChatPage loads without login redirect
Upload 5 documents → verify 6th upload is rejected with quota message
Ask 10 questions → verify 11th question shows sign-up CTA overlay
Verify no rows appear in Supabase documents, document_chunks, chat_conversations, or chat_messages tables
Close the tab → wait 30 minutes → verify backend memory is reclaimed (check /api/guest/status returns 404)
Click "Sign Up" from quota overlay → verify redirect to /signup preserves context
Open /try link from Login page → verify navigation works correctly