$ErrorActionPreference = "Stop"

$env:NVIDIA_CHAT_ENDPOINT = "https://integrate.api.nvidia.com/v1/chat/completions"

if (-not (Test-Path ".venv\Scripts\python.exe")) {
    & .\setup.ps1
}

& .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
