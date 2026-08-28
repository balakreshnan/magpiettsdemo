# Magpie Voice Assistant

A full-screen, voice-first Python web application powered by NVIDIA Magpie TTS Zeroshot. Speak a question, optionally provide reference content, and receive a natural spoken response through a Material Design 3 interface.

The application uses the exact Magpie Zeroshot synthesis endpoint:

```text
https://inference-api.nvidia.com/v1/audio/nvidia/magpie-tts-zeroshot/synthesize
```

## Features

- Voice input with microphone mute and stop controls
- Natural voice playback with mute, stop, and speaking animation
- Visible processing stages, animated progress bar, and elapsed time
- Two current Magpie Zeroshot built-in voices plus consented custom voice cloning
- Multiple language options
- Uploadable reference content for grounded responses
- General-knowledge responses when no reference content is supplied
- Copyable runtime errors shown only when a request genuinely fails
- Responsive Material Design 3 interface that fits within one screen
- FastAPI backend that keeps NVIDIA credentials off the browser

## Architecture

```text
Browser microphone
       |
       v
Browser speech recognition
       |
       v
FastAPI conversation endpoint ---> NVIDIA knowledge model
       |                                  |
       |                                  +-- Uploaded context or general knowledge
       v
NVIDIA Magpie TTS Zeroshot
       |
       v
Browser audio playback
```

## Requirements

- Python 3.14
- Microsoft Edge, Google Chrome, or another compatible Chromium browser
- Browser microphone permission
- NVIDIA Build API and Inference Hub credentials

Microphone access requires `localhost` during development or HTTPS in production.

## Environment configuration

Create a `.env` file in the project root:

```dotenv
NVIDIA_BUILD_API_KEY=your_build_api_key
NVIDIA_INFERENCE_HUB=your_inference_hub_key
```

| Variable | Used for |
| --- | --- |
| `NVIDIA_BUILD_API_KEY` | NVIDIA Integrate chat and knowledge requests |
| `NVIDIA_INFERENCE_HUB` | Magpie TTS Zeroshot synthesis |

Never commit `.env`. The included `.gitignore` excludes `.env`, `.venv`, Python caches, and other generated files.

## Windows setup

Run the included setup script to locate Python 3.14, create `.venv`, and install dependencies:

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

Activate the virtual environment:

```powershell
.\.venv\Scripts\Activate.ps1
```

If activation is blocked for the current PowerShell session:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

Start the application:

```powershell
.\start.ps1
```

Or run FastAPI directly:

```powershell
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000).

## Manual Windows setup

If the setup script cannot find Python, verify it first:

```powershell
python --version
```

Then create and run the environment manually:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

The reported Python version should begin with `3.14`.

## Linux or macOS setup

```bash
python3.14 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

## Using the application

1. Allow microphone access when prompted.
2. Choose the built-in Female or Male Magpie voice, or select **My voice** and add a consented WAV sample.
3. Optionally upload reference content.
4. Press the microphone and speak naturally.
5. Watch the progress indicator and elapsed time.
6. Listen to the response. Use **Mute voice** or **Stop** when needed.

Uploaded content is used as grounding context. Without uploaded content, the knowledge model answers from general knowledge.

## Magpie Zeroshot voices

| UI choice | NVIDIA voice ID | Audio prompt |
| --- | --- | --- |
| Female | `Magpie-ZeroShot-Multilingual.Female` | Not required |
| Male | `Magpie-ZeroShot-Multilingual.Male` | Not required |
| My voice | `Magpie-ZeroShot-Multilingual` | Required |

The earlier names such as Ava, Nora, and Liam were application display aliases for a legacy voice catalog; they were not NVIDIA voice names. The current UI intentionally exposes only the voice IDs documented for the current Magpie Zeroshot Multilingual model.

### Add your own voice

1. Select **My voice**.
2. Upload a clear 16-bit mono WAV recording sampled at 22.05 kHz or higher.
3. Keep the sample between 3 and 10 seconds, with one speaker and no music, overlapping speech, or long silence.
4. Use only your own voice or a voice you have explicit permission to clone.
5. Ask a question. The sample is sent as `audio_prompt` for that synthesis request and the backend selects `Magpie-ZeroShot-Multilingual`.

A clean sample of roughly five seconds generally gives the model enough voice information without unnecessary silence. See [NVIDIA's current Magpie voice-cloning documentation](https://docs.nvidia.com/nim/speech/latest/tts/voice-cloning.html) for the authoritative model requirements.

## Application endpoints

| Endpoint | Purpose |
| --- | --- |
| `GET /` | Serves the voice interface |
| `GET /api/health` | Reports application readiness |
| `POST /api/knowledge` | Loads or clears reference content |
| `POST /api/conversation/respond` | Produces the grounded response and synthesized speech |

## Production deployment

Create a Python 3.14 environment, install the requirements, configure both credentials through the deployment platform's secret manager, and run:

```bash
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

For an internet-facing deployment:

- Put the application behind an HTTPS reverse proxy or managed HTTPS service.
- Never expose `.env` through the web server.
- Configure an upstream request timeout of at least 120 seconds as a starting point.
- Forward standard proxy headers and restrict access appropriately.
- Scale workers according to expected traffic and NVIDIA rate limits.

## Troubleshooting

### The browser shows an older interface

Press **Ctrl+F5** to bypass cached JavaScript and CSS.

### Microphone input does not start

- Confirm browser and operating-system microphone permission.
- Use Edge or Chrome.
- Use `localhost` for development or HTTPS in production.
- Close applications that may hold exclusive microphone access.

### HTTP 401 from the knowledge step

Confirm that `NVIDIA_BUILD_API_KEY` contains the NVIDIA Integrate credential. Save `.env` and restart the server.

### Voice synthesis fails

Confirm that `NVIDIA_INFERENCE_HUB` contains the Inference Hub credential and that synthesis still uses `magpie-tts-zeroshot`.

### Requests time out

Retry the request and confirm that the host or reverse-proxy timeout is not shorter than the NVIDIA request duration. Provider availability and network latency can also affect response time.

### A model function is degraded

This indicates an upstream NVIDIA service state. Retry later or configure an available knowledge model. Magpie TTS remains the required speech-synthesis model.

## Security

- Keep credentials only in `.env` or a production secret manager.
- Never place credentials in frontend JavaScript.
- Rotate any key exposed in logs, source control, screenshots, or public issues.
- Review provider retention requirements before processing sensitive uploaded content.

## Verification

With `.venv` active:

```powershell
python -m compileall app
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Visit `/api/health`, submit a short voice question, and verify the processing indicator, selected voice, playback controls, and copyable runtime errors.
