import os
import json
import hashlib
import logging
import warnings
from config import settings

import asyncio
from typing import AsyncGenerator, Optional

logger = logging.getLogger(__name__)

# Suppress google-genai non-text part warnings globally
warnings.filterwarnings("ignore", message=".*non-text parts.*")
warnings.filterwarnings("ignore", category=UserWarning)

# Module-level client singletons & per-key pools
_gemini_client = None
_openai_client = None
_gemini_clients: dict = {}
_openai_clients: dict = {}

def invalidate_llm_clients():
    """Reset cached LLM client singletons so they re-initialize with fresh API keys."""
    global _gemini_client, _openai_client
    _gemini_client = None
    _openai_client = None
    _gemini_clients.clear()
    _openai_clients.clear()
    logger.info("Invalidated LLM client singletons.")

def get_gemini_client(api_key: str):
    global _gemini_client
    key_hash = hashlib.sha256((api_key or "").encode("utf-8")).hexdigest()
    if key_hash not in _gemini_clients:
        from google import genai
        _gemini_clients[key_hash] = genai.Client(api_key=api_key)
    _gemini_client = _gemini_clients[key_hash]
    return _gemini_client

def get_openai_client(api_key: str):
    global _openai_client
    key_hash = hashlib.sha256((api_key or "").encode("utf-8")).hexdigest()
    if key_hash not in _openai_clients:
        from openai import AsyncOpenAI
        _openai_clients[key_hash] = AsyncOpenAI(api_key=api_key, timeout=30.0)
    _openai_client = _openai_clients[key_hash]
    return _openai_client

def _extract_gemini_text(response_or_chunk) -> str:
    """Safely extracts text parts from GenAI responses/chunks without triggering thought_signature warnings."""
    if not response_or_chunk:
        return ""
    try:
        if hasattr(response_or_chunk, "candidates") and response_or_chunk.candidates:
            candidate = response_or_chunk.candidates[0]
            if hasattr(candidate, "content") and hasattr(candidate.content, "parts"):
                parts = [part.text for part in candidate.content.parts if hasattr(part, "text") and part.text]
                if parts:
                    return "".join(parts)
        if hasattr(response_or_chunk, "text") and response_or_chunk.text:
            return response_or_chunk.text
    except Exception:
        pass
    return ""

def _call_gemini_sync(client, model_name: str, prompt: str, system_instruction: str, temperature: float, max_output_tokens: Optional[int] = None) -> str:
    """Synchronous execution of Gemini API call to be run in thread pool."""
    from google.genai import types

    kwargs = {"temperature": temperature}
    if system_instruction:
        kwargs["system_instruction"] = system_instruction
    if max_output_tokens:
        kwargs["max_output_tokens"] = max_output_tokens

    config = types.GenerateContentConfig(**kwargs)

    response = client.models.generate_content(
        model=model_name,
        contents=prompt,
        config=config,
    )

    result_text = _extract_gemini_text(response)
    return result_text if result_text else None

def normalize_gemini_model(model_name: str) -> str:
    """Map deprecated or mistyped model names to active Gemini models."""
    if not model_name:
        return getattr(settings, "LLM_MODEL_NAME", "gemini-3.5-flash-lite")
    m = model_name.strip()
    m_lower = m.lower()
    # Handle deprecated 2.5 models
    if "2.5-flash" in m_lower:
        return "gemini-3.5-flash-lite"
    # Handle requested 3.6-flash-lite (Google's Flash Lite is gemini-3.5-flash-lite)
    if "3.6-flash-lite" in m_lower or "3.6-lite" in m_lower:
        return "gemini-3.5-flash-lite"
    return m

async def generate_llm_response(prompt: str, system_instruction: str = "", max_output_tokens: Optional[int] = None) -> str:
    """Generate LLM response using configured API provider (Gemini or OpenAI)."""
    return await generate_llm_response_with_config(
        prompt=prompt,
        system_instruction=system_instruction,
        provider=settings.LLM_PROVIDER,
        model_name=settings.LLM_MODEL_NAME,
        api_key=None,
        temperature=getattr(settings, "LLM_TEMPERATURE", 0.2),
        max_output_tokens=max_output_tokens,
    )

async def generate_llm_response_with_config(
    prompt: str,
    system_instruction: str = "",
    provider: str = "gemini",
    model_name: str = None,
    api_key: str = None,
    temperature: float = 0.2,
    max_output_tokens: Optional[int] = None,
) -> str:
    """Generate LLM response with explicitly provided model config, provider, and API key."""
    provider_str = (provider or "gemini").lower().strip()

    # 1. Gemini API
    if provider_str == "gemini":
        key = api_key or settings.GEMINI_API_KEY or os.environ.get("GEMINI_API_KEY", "")
        if not key:
            logger.warning("Gemini API key not provided.")
            return None

        try:
            client = get_gemini_client(key)
            target_model = normalize_gemini_model(model_name or settings.LLM_MODEL_NAME)
            return await asyncio.wait_for(
                asyncio.to_thread(
                    _call_gemini_sync, client, target_model, prompt, system_instruction, temperature, max_output_tokens
                ),
                timeout=45.0,
            )
        except Exception as e:
            logger.error(f"Gemini API ({target_model if 'target_model' in locals() else model_name}) error: {e}")
            return None

    # 2. OpenAI API
    elif provider_str in ("openai", "chatgpt"):
        key = api_key or settings.OPENAI_API_KEY or os.environ.get("OPENAI_API_KEY", "")
        if not key:
            logger.warning("OpenAI API key not provided.")
            return None

        try:
            client = get_openai_client(key)
            target_model = model_name or "gpt-4o-mini"

            messages = []
            if system_instruction:
                messages.append({"role": "system", "content": system_instruction})
            messages.append({"role": "user", "content": prompt})

            create_kwargs = {
                "model": target_model,
                "messages": messages,
                "temperature": temperature,
            }
            if max_output_tokens:
                create_kwargs["max_tokens"] = max_output_tokens

            response = await client.chat.completions.create(**create_kwargs)
            return response.choices[0].message.content
        except Exception as e:
            logger.error(f"OpenAI API ({model_name}) error: {e}")
            return None

    # 3. Anthropic API (Claude) - Optional stretch goal support
    elif provider_str in ("anthropic", "claude"):
        key = api_key or os.environ.get("ANTHROPIC_API_KEY", "")
        if not key:
            logger.warning("Anthropic API key not provided.")
            return None
        try:
            import anthropic
            client = anthropic.AsyncAnthropic(api_key=key, timeout=30.0)
            target_model = model_name or "claude-3-5-sonnet-20241022"
            response = await client.messages.create(
                model=target_model,
                max_tokens=max_output_tokens or 4096,
                system=system_instruction or "",
                messages=[{"role": "user", "content": prompt}],
                temperature=temperature,
            )
            return response.content[0].text if response.content else ""
        except Exception as e:
            logger.error(f"Anthropic API ({model_name}) error: {e}")
            return None

    return None

async def generate_llm_response_stream(prompt: str, system_instruction: str = "", max_output_tokens: Optional[int] = None) -> AsyncGenerator[str, None]:
    """Stream LLM response tokens asynchronously."""
    provider = settings.LLM_PROVIDER.lower()

    if provider == "gemini":
        api_key = settings.GEMINI_API_KEY or os.environ.get("GEMINI_API_KEY", "")
        if not api_key:
            yield ""
            return

        try:
            from google.genai import types
            client = get_gemini_client(api_key)
            model_name = normalize_gemini_model(settings.LLM_MODEL_NAME)
            temperature = getattr(settings, "LLM_TEMPERATURE", 0.2)

            kwargs = {"temperature": temperature}
            if system_instruction:
                kwargs["system_instruction"] = system_instruction
            if max_output_tokens:
                kwargs["max_output_tokens"] = max_output_tokens

            config = types.GenerateContentConfig(**kwargs)
            loop = asyncio.get_running_loop()
            queue: asyncio.Queue = asyncio.Queue()

            def _stream_worker():
                try:
                    stream_response = client.models.generate_content_stream(
                        model=model_name,
                        contents=prompt,
                        config=config,
                    )
                    for chunk in stream_response:
                        chunk_text = _extract_gemini_text(chunk)
                        if chunk_text:
                            loop.call_soon_threadsafe(queue.put_nowait, chunk_text)
                except Exception as worker_err:
                    logger.error(f"Gemini API streaming worker error: {worker_err}")
                finally:
                    loop.call_soon_threadsafe(queue.put_nowait, None)

            worker_task = asyncio.create_task(asyncio.to_thread(_stream_worker))
            try:
                while True:
                    item = await asyncio.wait_for(queue.get(), timeout=45.0)
                    if item is None:
                        break
                    yield item
            finally:
                await worker_task
        except Exception as e:
            logger.error(f"Gemini API streaming error: {e}")
            yield ""

    elif provider == "openai":
        api_key = settings.OPENAI_API_KEY or os.environ.get("OPENAI_API_KEY", "")
        if not api_key:
            yield ""
            return

        try:
            client = get_openai_client(api_key)
            model_name = settings.LLM_MODEL_NAME or "gpt-4o-mini"
            temperature = getattr(settings, "LLM_TEMPERATURE", 0.2)

            messages = []
            if system_instruction:
                messages.append({"role": "system", "content": system_instruction})
            messages.append({"role": "user", "content": prompt})

            stream_kwargs = {
                "model": model_name,
                "messages": messages,
                "temperature": temperature,
                "stream": True,
            }
            if max_output_tokens:
                stream_kwargs["max_tokens"] = max_output_tokens

            stream = await client.chat.completions.create(**stream_kwargs)
            async for chunk in stream:
                if chunk.choices and chunk.choices[0].delta.content:
                    yield chunk.choices[0].delta.content
        except Exception as e:
            logger.error(f"OpenAI API streaming error: {e}")
            yield ""
