$ErrorActionPreference = "Stop"

$pythonCommand = $null
$pythonPrefix = @()

if (Get-Command py -ErrorAction SilentlyContinue) {
    $pythonCommand = "py"
    $pythonPrefix = @("-3.14")
} elseif (Get-Command python -ErrorAction SilentlyContinue) {
    $pythonCommand = "python"
} else {
    throw @"
Python 3.14 was not found.

Install the official Python Install Manager:
  winget install 9NQ7512CXL7T -e --accept-package-agreements --accept-source-agreements

Then open a new PowerShell window and run:
  py install 3.14
  .\setup.ps1
"@
}

& $pythonCommand @pythonPrefix -c "import sys; assert sys.version_info[:2] == (3, 14), 'Python 3.14 is required; found ' + sys.version"

if (-not (Test-Path ".venv\Scripts\python.exe")) {
    & $pythonCommand @pythonPrefix -m venv .venv
}

& .\.venv\Scripts\python.exe -m pip install --upgrade pip
& .\.venv\Scripts\python.exe -m pip install -e ".[dev]"
& .\.venv\Scripts\python.exe -m compileall -q app
& .\.venv\Scripts\python.exe -m pytest

Write-Host "Python 3.14 environment is ready and tests passed. Start with: .\start.ps1" -ForegroundColor Green
