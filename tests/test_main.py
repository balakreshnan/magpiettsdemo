import io
import wave

import pytest

from app.main import validate_voice_prompt


def make_wav(*, seconds: float = 4, rate: int = 22050, channels: int = 1, width: int = 2) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as output:
        output.setnchannels(channels)
        output.setsampwidth(width)
        output.setframerate(rate)
        output.writeframes(b"\x00" * int(seconds * rate * channels * width))
    return buffer.getvalue()


def test_valid_voice_prompt() -> None:
    validate_voice_prompt(make_wav())


def test_voice_prompt_duration_is_checked() -> None:
    with pytest.raises(ValueError, match="between 3 and 10 seconds"):
        validate_voice_prompt(make_wav(seconds=1))


def test_voice_prompt_format_is_checked() -> None:
    with pytest.raises(ValueError, match="16-bit mono"):
        validate_voice_prompt(make_wav(channels=2))
