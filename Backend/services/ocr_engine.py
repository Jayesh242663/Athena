import io
import os
import shutil
import base64
import logging
import asyncio
from typing import List, Dict, Any, Optional, Tuple
from PIL import Image, ImageEnhance, ImageFilter, ImageOps
from pypdf import PdfReader

from config import settings

logger = logging.getLogger(__name__)

# Guard against decompression / pixel bombs in uploaded images
Image.MAX_IMAGE_PIXELS = 25_000_000

# Check for pytesseract
try:
    import pytesseract
    PYTESSERACT_AVAILABLE = True
except ImportError:
    PYTESSERACT_AVAILABLE = False

# Check for pdf2image
try:
    import pdf2image
    PDF2IMAGE_AVAILABLE = True
except ImportError:
    PDF2IMAGE_AVAILABLE = False


class OCREngine:
    """
    Enterprise OCR & Multimodal Document Vision Engine.
    Features:
    - Scanned PDF detection
    - PIL-based image preprocessing (grayscale, contrast, auto-deskewing, noise filter)
    - Tesseract OCR with confidence extraction
    - Graceful fallback to Google Gemini Vision / OpenAI Vision
    - Full system diagnostics
    """

    def __init__(self):
        self._tesseract_path: Optional[str] = None
        self._cached_diagnostics: Optional[Dict[str, Any]] = None
        self._init_tesseract_path()

    def _init_tesseract_path(self):
        """Locates tesseract executable across environment settings and standard OS directories."""
        if not PYTESSERACT_AVAILABLE:
            return

        # 1. Check custom path in config
        custom_path = getattr(settings, "TESSERACT_CMD_PATH", None)
        if custom_path and os.path.exists(custom_path):
            pytesseract.pytesseract.tesseract_cmd = custom_path
            self._tesseract_path = custom_path
            return

        # 2. Check system PATH
        which_path = shutil.which("tesseract")
        if which_path:
            pytesseract.pytesseract.tesseract_cmd = which_path
            self._tesseract_path = which_path
            return

        # 3. Check common Windows installation paths
        common_windows_paths = [
            r"C:\Program Files\Tesseract-OCR\tesseract.exe",
            r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
            os.path.expandvars(r"%LOCALAPPDATA%\Programs\Tesseract-OCR\tesseract.exe"),
            os.path.expandvars(r"%USERPROFILE%\AppData\Local\Tesseract-OCR\tesseract.exe"),
        ]
        for p in common_windows_paths:
            if os.path.exists(p):
                pytesseract.pytesseract.tesseract_cmd = p
                self._tesseract_path = p
                logger.info(f"[OCR Engine] Found Tesseract executable at: {p}")
                return

    def get_system_diagnostics(self, refresh: bool = False) -> Dict[str, Any]:
        """Returns cached health status of OCR host dependencies and Vision APIs (avoids spawning subprocess per request)."""
        if self._cached_diagnostics is not None and not refresh:
            return self._cached_diagnostics

        tesseract_installed = False
        tesseract_version = None

        if PYTESSERACT_AVAILABLE and self._tesseract_path:
            try:
                tesseract_version = str(pytesseract.get_tesseract_version())
                tesseract_installed = True
            except Exception:
                tesseract_installed = False

        poppler_installed = False
        if PDF2IMAGE_AVAILABLE:
            poppler_installed = bool(shutil.which("pdftoppm") or shutil.which("pdfinfo"))

        # Vision API Readiness
        gemini_ready = bool(getattr(settings, "GEMINI_API_KEY", "") or os.environ.get("GEMINI_API_KEY"))
        openai_ready = bool(getattr(settings, "OPENAI_API_KEY", "") or os.environ.get("OPENAI_API_KEY"))
        vision_ready = gemini_ready or openai_ready

        self._cached_diagnostics = {
            "pytesseract_module": PYTESSERACT_AVAILABLE,
            "tesseract_binary_detected": tesseract_installed,
            "tesseract_version": tesseract_version,
            "tesseract_path": self._tesseract_path,
            "pdf2image_module": PDF2IMAGE_AVAILABLE,
            "poppler_binary_detected": poppler_installed,
            "gemini_vision_ready": gemini_ready,
            "openai_vision_ready": openai_ready,
            "vision_fallback_ready": vision_ready,
            "default_engine": getattr(settings, "OCR_ENGINE", "auto"),
            "default_language": getattr(settings, "OCR_LANGUAGE", "eng"),
            "confidence_threshold": getattr(settings, "OCR_CONFIDENCE_THRESHOLD", 0.60),
        }
        return self._cached_diagnostics

    def is_scanned_pdf(self, content_bytes: bytes, min_chars_per_page: int = 40) -> bool:
        """
        Determines whether a PDF is an image-based/scanned document or native text-based PDF.
        Returns True if text content is missing or very sparse across pages.
        """
        try:
            stream = io.BytesIO(content_bytes)
            reader = PdfReader(stream)
            total_pages = len(reader.pages)
            if total_pages == 0:
                return True

            total_chars = 0
            pages_with_text = 0

            for page in reader.pages:
                text = (page.extract_text() or "").strip()
                char_count = len(text)
                total_chars += char_count
                if char_count >= min_chars_per_page:
                    pages_with_text += 1

            # If less than half the pages have minimal extractable text, treat as scanned
            avg_chars = total_chars / max(1, total_pages)
            if pages_with_text < (total_pages / 2) or avg_chars < min_chars_per_page:
                logger.info(f"[OCR Engine] PDF classified as SCANNED (pages: {total_pages}, avg chars/page: {avg_chars:.1f})")
                return True

            logger.info(f"[OCR Engine] PDF classified as TEXT-BASED (pages: {total_pages}, avg chars/page: {avg_chars:.1f})")
            return False
        except Exception as e:
            logger.warning(f"[OCR Engine] Error checking if PDF is scanned, defaulting to True: {e}")
            return True

    def preprocess_image(self, image: Image.Image) -> Image.Image:
        """
        Applies image preprocessing pipeline (convert to RGB/L, contrast boost, sharpening)
        to maximize OCR recognition accuracy.
        """
        try:
            # 1. Standardize color mode
            if image.mode in ("RGBA", "P", "LA"):
                # Fill transparent alpha with white background
                bg = Image.new("RGB", image.size, (255, 255, 255))
                if image.mode == "RGBA":
                    bg.paste(image, mask=image.split()[3])
                else:
                    bg.paste(image.convert("RGB"))
                image = bg
            elif image.mode != "RGB":
                image = image.convert("RGB")

            # 2. Convert to Grayscale for text extraction
            gray = ImageOps.grayscale(image)

            # 3. Enhance Contrast (1.6x factor helps distinguish faint scanned text)
            enhancer = ImageEnhance.Contrast(gray)
            enhanced = enhancer.enhance(1.6)

            # 4. Mild sharpening to define character edges
            sharpened = enhanced.filter(ImageFilter.SHARPEN)

            return sharpened
        except Exception as e:
            logger.warning(f"[OCR Engine] Image preprocessing warning: {e}")
            return image

    async def extract_text_from_image(
        self,
        image_bytes: bytes,
        language: Optional[str] = None,
        engine: Optional[str] = None,
        mime_type: str = "image/png"
    ) -> Dict[str, Any]:
        """
        Extracts text from raw image bytes using configured engine strategy.
        Strategies:
        - 'auto': Try local Tesseract; if confidence is below threshold or Tesseract is missing, fallback to Vision API.
        - 'tesseract': Force local Tesseract only.
        - 'vision_api': Force Gemini/OpenAI Multimodal Vision API.
        """
        lang = language or getattr(settings, "OCR_LANGUAGE", "eng")
        selected_engine = (engine or getattr(settings, "OCR_ENGINE", "auto")).lower()
        threshold = getattr(settings, "OCR_CONFIDENCE_THRESHOLD", 0.60)

        # 1. Check if forced to Vision API
        if selected_engine == "vision_api":
            return await self.extract_text_with_vision_api(image_bytes, mime_type=mime_type)

        # 2. Local Tesseract Processing (only if binary detected)
        tesseract_success = False
        tesseract_text = ""
        tesseract_conf = 0.0

        if PYTESSERACT_AVAILABLE and self._tesseract_path:
            try:
                def _run_tesseract_sync() -> Tuple[str, float]:
                    with Image.open(io.BytesIO(image_bytes)) as pil_img:
                        processed_img = self.preprocess_image(pil_img)
                        # Extract full text
                        raw_text = pytesseract.image_to_string(processed_img, lang=lang)
                        
                        # Extract word-level confidence data
                        data = pytesseract.image_to_data(processed_img, lang=lang, output_type=pytesseract.Output.DICT)
                        confidences = [
                            float(c) for c in data.get("conf", [])
                            if str(c).strip() and str(c) != "-1" and float(c) >= 0
                        ]
                        mean_conf = (sum(confidences) / len(confidences) / 100.0) if confidences else 0.50
                        return raw_text.strip(), mean_conf

                tesseract_text, tesseract_conf = await asyncio.to_thread(_run_tesseract_sync)
                if tesseract_text and len(tesseract_text) > 5:
                    tesseract_success = True
            except Exception as e:
                logger.warning(f"[OCR Engine] Local Tesseract execution failed: {e}")
                tesseract_success = False

        # If pure 'tesseract' mode was requested, return local result
        if selected_engine == "tesseract":
            return {
                "text": tesseract_text,
                "confidence": round(tesseract_conf, 2),
                "engine": "tesseract",
                "success": bool(tesseract_text),
                "fallback_applied": False,
            }

        # 3. 'auto' mode evaluation: check if Tesseract result meets quality threshold
        if tesseract_success and tesseract_conf >= threshold:
            return {
                "text": tesseract_text,
                "confidence": round(tesseract_conf, 2),
                "engine": "tesseract",
                "success": True,
                "fallback_applied": False,
            }

        # 4. Fallback to Vision API (Cloud Multimodal)
        logger.info(f"[OCR Engine] Tesseract conf ({tesseract_conf:.2f}) < threshold ({threshold:.2f}) or missing. Engaging Vision API fallback.")
        vision_res = await self.extract_text_with_vision_api(image_bytes, mime_type=mime_type)
        if vision_res.get("text"):
            vision_res["fallback_applied"] = True
            return vision_res

        # If Vision API also yielded empty but Tesseract had some text, return Tesseract text
        if tesseract_text:
            return {
                "text": tesseract_text,
                "confidence": round(tesseract_conf, 2),
                "engine": "tesseract",
                "success": True,
                "fallback_applied": False,
            }

        return {
            "text": "",
            "confidence": 0.0,
            "engine": "none",
            "success": False,
            "fallback_applied": False,
        }

    async def extract_text_from_scanned_pdf(
        self,
        pdf_bytes: bytes,
        language: Optional[str] = None,
        engine: Optional[str] = None,
        max_pages: Optional[int] = None,
    ) -> List[Dict[str, Any]]:
        """
        Converts pages of a scanned PDF into images (in bounded batches up to max_pages) and runs OCR on each page.
        Returns a list of page dicts: [{"text": str, "page": int, "confidence": float, "engine": str}].
        """
        page_results = []
        effective_max_pages = max_pages or getattr(settings, "MAX_OCR_PAGES", 20)
        batch_size = 5
        used_pdf2image = False

        # 1. Process PDF pages via pdf2image in small batches to avoid OOM & cost blowups
        if PDF2IMAGE_AVAILABLE:
            try:
                total_pages = effective_max_pages
                try:
                    reader = PdfReader(io.BytesIO(pdf_bytes))
                    total_pages = min(len(reader.pages), effective_max_pages)
                except Exception:
                    pass

                for start_page in range(1, total_pages + 1, batch_size):
                    end_page = min(start_page + batch_size - 1, total_pages)

                    def _convert_batch(sp=start_page, ep=end_page):
                        return pdf2image.convert_from_bytes(
                            pdf_bytes, dpi=200, fmt="png", first_page=sp, last_page=ep
                        )

                    images = await asyncio.to_thread(_convert_batch)
                    if not images:
                        break
                    used_pdf2image = True
                    for offset, img in enumerate(images):
                        page_num = start_page + offset
                        try:
                            buffer = io.BytesIO()
                            img.save(buffer, format="PNG")
                            img_bytes = buffer.getvalue()
                        finally:
                            try:
                                img.close()
                            except Exception:
                                pass

                        res = await self.extract_text_from_image(
                            image_bytes=img_bytes,
                            language=language,
                            engine=engine,
                            mime_type="image/png"
                        )
                        text = res.get("text", "").strip()
                        if text:
                            page_results.append({
                                "text": text,
                                "page": page_num,
                                "confidence": res.get("confidence", 0.85),
                                "engine": res.get("engine", "ocr"),
                                "fallback_applied": res.get("fallback_applied", False),
                            })
            except Exception as e:
                logger.warning(f"[OCR Engine] pdf2image conversion failed (poppler may be missing): {e}")

        # 2. Fallback: Extract embedded images via PyPDF if pdf2image was unavailable/failed
        if not used_pdf2image and not page_results:
            page_images_bytes: List[Tuple[int, bytes]] = []
            try:
                stream = io.BytesIO(pdf_bytes)
                reader = PdfReader(stream)
                for page_num, page in enumerate(reader.pages[:effective_max_pages], start=1):
                    images = page.images
                    if images:
                        for img_obj in images:
                            page_images_bytes.append((page_num, img_obj.data))
                            break  # Use primary image on page
                logger.info(f"[OCR Engine] Extracted {len(page_images_bytes)} embedded images via PyPDF fallback.")
            except Exception as e:
                logger.error(f"[OCR Engine] PyPDF image extraction failed: {e}")

            for page_num, img_bytes in page_images_bytes:
                res = await self.extract_text_from_image(
                    image_bytes=img_bytes,
                    language=language,
                    engine=engine,
                    mime_type="image/png"
                )
                text = res.get("text", "").strip()
                if text:
                    page_results.append({
                        "text": text,
                        "page": page_num,
                        "confidence": res.get("confidence", 0.85),
                        "engine": res.get("engine", "ocr"),
                        "fallback_applied": res.get("fallback_applied", False),
                    })

        return page_results

    async def extract_text_with_vision_api(
        self,
        image_bytes: bytes,
        mime_type: str = "image/png"
    ) -> Dict[str, Any]:
        """
        Performs high-fidelity OCR & document parsing using Multimodal LLM Vision
        (Google Gemini 2.5 Flash or OpenAI GPT-4o-mini).
        """
        ocr_prompt = (
            "You are an expert Optical Character Recognition (OCR) and document understanding engine.\n"
            "Task: Transcribe all visible text, numbers, headings, tables, labels, form values, and handwritten notes in this image with 100% precision.\n"
            "Formatting Rules:\n"
            "- Maintain original layout hierarchy, line breaks, and reading order.\n"
            "- For tables, output clean Markdown tables.\n"
            "- Do NOT add conversational introductory text, greetings, or conclusions.\n"
            "- Return ONLY the verbatim transcribed document text."
        )

        provider = getattr(settings, "LLM_PROVIDER", "gemini").lower()
        gemini_key = getattr(settings, "GEMINI_API_KEY", "") or os.environ.get("GEMINI_API_KEY", "")
        openai_key = getattr(settings, "OPENAI_API_KEY", "") or os.environ.get("OPENAI_API_KEY", "")

        # 1. Try Gemini Vision if preferred or available
        if (provider == "gemini" or not openai_key) and gemini_key:
            try:
                from services.llm_client import get_gemini_client, normalize_gemini_model
                from google.genai import types

                client = get_gemini_client(gemini_key)
                raw_model = getattr(settings, "LLM_MODEL_NAME", "gemini-2.5-flash") if provider == "gemini" else "gemini-2.5-flash"
                model_name = normalize_gemini_model(raw_model)

                def _call_gemini_vision():
                    image_part = types.Part.from_bytes(
                        data=image_bytes,
                        mime_type=mime_type or "image/png"
                    )
                    response = client.models.generate_content(
                        model=model_name,
                        contents=[ocr_prompt, image_part],
                        config=types.GenerateContentConfig(temperature=0.1)
                    )
                    if hasattr(response, "candidates") and response.candidates:
                        parts = response.candidates[0].content.parts
                        candidate_text = "".join([p.text for p in parts if hasattr(p, "text") and p.text]).strip()
                        if candidate_text:
                            return candidate_text
                    if hasattr(response, "text") and response.text:
                        return response.text.strip()
                    return ""

                extracted_text = await asyncio.wait_for(asyncio.to_thread(_call_gemini_vision), timeout=45.0)
                if extracted_text:
                    return {
                        "text": extracted_text,
                        "confidence": 0.96,
                        "engine": "gemini_vision",
                        "success": True
                    }
            except Exception as e:
                logger.error(f"[OCR Engine] Gemini Vision OCR failed: {e}")

        # 2. Try OpenAI Vision if available
        if openai_key:
            try:
                from services.llm_client import get_openai_client

                client = get_openai_client(openai_key)
                b64_img = base64.b64encode(image_bytes).decode("utf-8")
                data_uri = f"data:{mime_type or 'image/png'};base64,{b64_img}"

                response = await client.chat.completions.create(
                    model="gpt-4o-mini",
                    messages=[
                        {
                            "role": "user",
                            "content": [
                                {"type": "text", "text": ocr_prompt},
                                {"type": "image_url", "image_url": {"url": data_uri}}
                            ]
                        }
                    ],
                    temperature=0.1,
                    max_tokens=4000
                )
                extracted_text = response.choices[0].message.content or ""
                if extracted_text.strip():
                    return {
                        "text": extracted_text.strip(),
                        "confidence": 0.95,
                        "engine": "openai_vision",
                        "success": True
                    }
            except Exception as e:
                logger.error(f"[OCR Engine] OpenAI Vision OCR failed: {e}")

        return {
            "text": "",
            "confidence": 0.0,
            "engine": "vision_api",
            "success": False
        }


# Global singleton instance
ocr_engine = OCREngine()
