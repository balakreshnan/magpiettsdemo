from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv


PROJECT_ENV_FILE = Path(__file__).resolve().parents[1] / ".env"
# The project .env is authoritative for this application. This avoids a stale
# machine-level NVIDIA_API_KEY silently winning over the key the user supplied.
load_dotenv(PROJECT_ENV_FILE, override=True)

MAGPIE_TTS_MODEL = "nvidia/magpie-tts-zeroshot"
MAGPIE_TTS_ENDPOINT = (
    "https://inference-api.nvidia.com/v1/audio/"
    f"{MAGPIE_TTS_MODEL}/synthesize"
)
DEFAULT_CHAT_MODEL = "nvidia/nemotron-3.5-lightning-30b-a3b"
RETIRED_CHAT_MODELS = {
    "meta/llama-3.3-70b-instruct",
}


def _first_env(*names: str, default: str = "") -> str:
    for name in names:
        value = os.getenv(name, "").strip()
        if value:
            return value
    return default


def _normalize_api_key(value: str) -> str:
    key = value.strip(" \t\r\n\"',;")
    if key.casefold().startswith("bearer "):
        key = key[7:].strip(" \t\r\n\"',;")
    return key


def _first_secret(*names: str) -> tuple[str, str]:
    fallback: tuple[str, str] = ("", "")
    for name in names:
        value = _normalize_api_key(os.getenv(name, ""))
        if not value or "your-key" in value.casefold() or "replace" in value.casefold():
            continue
        if value.startswith("nvapi-") and len(value) > 20:
            return value, name
        if not fallback[0]:
            fallback = (value, name)
    return fallback


@dataclass(frozen=True, slots=True)
class Settings:
    api_key: str
    chat_api_key: str
    tts_api_key: str
    chat_api_key_source: str
    tts_api_key_source: str
    tts_endpoint: str
    chat_endpoint: str
    chat_model: str
    host: str
    port: int
    request_timeout_seconds: float
    max_upload_bytes: int = 500 * 1024 * 1024
    max_prompt_bytes: int = 6 * 1024 * 1024

    @property
    def is_configured(self) -> bool:
        return bool(self.chat_api_key and self.tts_api_key)

    @property
    def credential_format_ok(self) -> bool:
        return self.chat_api_key.startswith("nvapi-") and self.tts_api_key.startswith(
            "nvapi-"
        )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    tts_endpoint = _first_env(
        "NVIDIA_TTS_ENDPOINT",
        default=MAGPIE_TTS_ENDPOINT,
    ).rstrip(",")
    required_path = f"/audio/{MAGPIE_TTS_MODEL}/synthesize"
    if required_path not in tts_endpoint.casefold():
        raise RuntimeError(
            "NVIDIA_TTS_ENDPOINT must target "
            f"{MAGPIE_TTS_MODEL}: {MAGPIE_TTS_ENDPOINT}"
        )

    configured_chat_model = _first_env(
        "NVIDIA_CHAT_MODEL", default=DEFAULT_CHAT_MODEL
    )
    chat_model = (
        DEFAULT_CHAT_MODEL
        if configured_chat_model.casefold() in RETIRED_CHAT_MODELS
        else configured_chat_model
    )

    common_key, common_source = _first_secret(
        "NVIDIA_API_KEY",
        "NVIDIA_NIM_API_KEY",
        "NVIDIA_INFERENCE_API_KEY",
        "NVIDIA_INFERENCE_HUB_API_KEY",
        "INFERENCE_HUB_API_KEY",
        "INFERENCE_HUB_KEY",
        "INFERENCE_API_KEY",
        "NIM_API_KEY",
        "NVCF_API_KEY",
        "NGC_API_KEY",
        "API_KEY",
    )
    chat_key, chat_source = _first_secret(
        "NVIDIA_BUILD_API_KEY",
        "NVIDIA_CHAT_API_KEY",
        "NVIDIA_LLM_API_KEY",
    )
    tts_key, tts_source = _first_secret(
        "NVIDIA_INFERENCE_HUB",
        "NVIDIA_TTS_API_KEY",
        "NVIDIA_MAGPIE_API_KEY",
    )
    if not chat_key:
        chat_key, chat_source = common_key, common_source
    if not tts_key:
        tts_key, tts_source = common_key, common_source

    return Settings(
        api_key=common_key,
        chat_api_key=chat_key,
        tts_api_key=tts_key,
        chat_api_key_source=chat_source or "not found",
        tts_api_key_source=tts_source or "not found",
        tts_endpoint=tts_endpoint,
        chat_endpoint=_first_env(
            "NVIDIA_CHAT_ENDPOINT",
            default="https://integrate.api.nvidia.com/v1/chat/completions",
        ),
        chat_model=chat_model,
        host=_first_env("APP_HOST", default="127.0.0.1"),
        port=int(_first_env("APP_PORT", default="8000")),
        request_timeout_seconds=float(
            _first_env("REQUEST_TIMEOUT_SECONDS", default="90")
        ),
    )
