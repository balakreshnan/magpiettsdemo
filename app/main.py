from __future__ import annotations

import base64
import io
import json
import logging
import wave
from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from app.config import MAGPIE_TTS_MODEL, get_settings
from app.knowledge import SUPPORTED_EXTENSIONS, extract_text, knowledge_store
from app.nvidia import LANGUAGES, NvidiaClient, NvidiaError, SpeechOptions


BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
settings = get_settings()
nvidia = NvidiaClient(settings)
logger = logging.getLogger("magpie_voice")

app = FastAPI(title="Magpie Voice Studio", version="0.1.0", docs_url="/api/docs")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


class DeleteResult(BaseModel):
    removed: bool


def validate_voice_prompt(data: bytes) -> None:
    try:
        with wave.open(io.BytesIO(data), "rb") as prompt:
            channels = prompt.getnchannels()
            sample_width = prompt.getsampwidth()
            sample_rate = prompt.getframerate()
            duration = prompt.getnframes() / max(1, sample_rate)
    except (wave.Error, EOFError) as exc:
        raise ValueError("The voice sample is not a readable PCM WAV file.") from exc

    if channels != 1 or sample_width != 2:
        raise ValueError("The voice sample must be 16-bit mono WAV audio.")
    if sample_rate < 22050:
        raise ValueError("The voice sample rate must be at least 22.05 kHz.")
    if not 3 <= duration <= 10:
        raise ValueError("The voice sample must be between 3 and 10 seconds.")


@app.get("/", include_in_schema=False)
async def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/health")
async def health() -> dict[str, object]:
    return {
        "ok": True,
        "configured": settings.is_configured,
        "credential_format_ok": settings.credential_format_ok,
        "credential_sources": {
            "knowledge": settings.chat_api_key_source,
            "speech": settings.tts_api_key_source,
        },
        "tts_model": MAGPIE_TTS_MODEL,
        "tts_endpoint": settings.tts_endpoint,
        "chat_model": settings.chat_model,
        "languages": LANGUAGES,
    }


@app.post("/api/knowledge")
async def add_knowledge(file: Annotated[UploadFile, File(...)]) -> dict[str, object]:
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in SUPPORTED_EXTENSIONS:
        raise HTTPException(415, "Use TXT, MD, PDF, DOCX, CSV, or JSON files.")

    data = await file.read(settings.max_upload_bytes + 1)
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(413, "Reference files must be 500 MB or smaller.")
    try:
        text = extract_text(file.filename or "reference", data)
        item = knowledge_store.add(Path(file.filename or "reference").name, text)
    except (ValueError, OSError) as exc:
        raise HTTPException(422, str(exc)) from exc
    return {"id": item.id, "name": item.name, "chunks": len(item.chunks)}


@app.delete("/api/knowledge/{file_id}", response_model=DeleteResult)
async def remove_knowledge(file_id: str) -> DeleteResult:
    return DeleteResult(removed=knowledge_store.remove(file_id))


@app.post("/api/conversation/respond")
async def respond(
    message: Annotated[str, Form(min_length=1, max_length=2000)],
    language: Annotated[str, Form()] = "en-US",
    voice_mode: Annotated[str, Form()] = "female",
    sample_rate_hz: Annotated[int, Form()] = 22050,
    prompt_quality: Annotated[int, Form()] = 20,
    custom_dictionary: Annotated[str, Form()] = "",
    content_ids_json: Annotated[str, Form()] = "[]",
    history_json: Annotated[str, Form()] = "[]",
    audio_prompt: Annotated[UploadFile | None, File()] = None,
) -> dict[str, object]:
    try:
        content_ids = json.loads(content_ids_json)
        history = json.loads(history_json)
    except json.JSONDecodeError as exc:
        raise HTTPException(422, "Conversation state was invalid.") from exc
    if not isinstance(content_ids, list) or not isinstance(history, list):
        raise HTTPException(422, "Conversation state was invalid.")

    prompt_bytes: bytes | None = None
    if audio_prompt is not None:
        if not (audio_prompt.filename or "").lower().endswith(".wav"):
            raise HTTPException(415, "The cloned-voice prompt must be a WAV file.")
        prompt_bytes = await audio_prompt.read(settings.max_prompt_bytes + 1)
        if len(prompt_bytes) > settings.max_prompt_bytes:
            raise HTTPException(413, "The voice sample must be 6 MB or smaller.")
        try:
            validate_voice_prompt(prompt_bytes)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc

    options = SpeechOptions(
        language=language,
        voice_mode=voice_mode,
        sample_rate_hz=sample_rate_hz,
        prompt_quality=prompt_quality,
        custom_dictionary=custom_dictionary,
    )
    try:
        options.validate(bool(prompt_bytes))
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    grounded = knowledge_store.has_any([str(value) for value in content_ids])
    context = knowledge_store.retrieve(
        message, [str(value) for value in content_ids], limit=5
    )
    try:
        answer = await nvidia.answer(
            message,
            language,
            history if isinstance(history, list) else [],
            context,
            grounded=grounded,
        )
    except NvidiaError as exc:
        logger.error("[NVIDIA knowledge] %s", exc, exc_info=True)
        raise HTTPException(502, f"Knowledge step failed: {exc}") from exc

    try:
        audio = await nvidia.synthesize(answer, options, prompt_bytes)
    except NvidiaError as exc:
        logger.error("[NVIDIA Magpie] %s", exc, exc_info=True)
        raise HTTPException(502, f"Magpie speech step failed: {exc}") from exc

    return {
        "reply": answer,
        "audio_base64": base64.b64encode(audio).decode("ascii"),
        "content_type": "audio/wav",
        "grounded": grounded,
        "sources_used": sorted({name for name, _ in context}),
    }


def run() -> None:
    import uvicorn

    uvicorn.run("app.main:app", host=settings.host, port=settings.port, reload=False)
