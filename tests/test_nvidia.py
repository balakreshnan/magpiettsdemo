import pytest

from app.config import DEFAULT_CHAT_MODEL, MAGPIE_TTS_MODEL
from app.nvidia import SpeechOptions, clean_for_speech


def test_tts_model_is_magpie_zeroshot() -> None:
    assert MAGPIE_TTS_MODEL == "nvidia/magpie-tts-zeroshot"


def test_default_knowledge_model_is_current_nemotron() -> None:
    assert DEFAULT_CHAT_MODEL == "nvidia/nemotron-3.5-lightning-30b-a3b"


def test_clean_for_speech_removes_visual_formatting() -> None:
    raw = "## Answer\n- Visit [the guide](https://example.com) and use `voice mode`."
    cleaned = clean_for_speech(raw)
    assert "http" not in cleaned
    assert "#" not in cleaned
    assert "the guide" in cleaned


def test_clone_requires_prompt() -> None:
    with pytest.raises(ValueError, match="WAV sample"):
        SpeechOptions(voice_mode="clone").validate(False)


def test_quality_range_is_enforced() -> None:
    with pytest.raises(ValueError, match="between 1 and 40"):
        SpeechOptions(prompt_quality=41).validate(False)
