from app.config import _normalize_api_key


def test_api_key_normalization_removes_bearer_and_quotes() -> None:
    assert _normalize_api_key("  'Bearer nvapi-example-token'  ") == "nvapi-example-token"


def test_api_key_normalization_removes_copied_trailing_comma() -> None:
    assert _normalize_api_key('"nvapi-example-token",') == "nvapi-example-token"
