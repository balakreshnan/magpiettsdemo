const $ = (selector) => document.querySelector(selector);

const state = {
  recognition: null,
  listening: false,
  micMuted: false,
  manualStop: false,
  transcript: "",
  interim: "",
  sending: false,
  audio: null,
  lastAudioUrl: null,
  lastReply: "",
  history: [],
  files: [],
  voiceSample: null,
  requestController: null,
};

const ui = {
  apiState: $("#apiState"), language: $("#languageSelect"), voiceOrb: $("#voiceOrb"),
  mode: $("#modeLabel"), title: $("#voiceTitle"), copy: $("#stageCopy"), caption: $("#liveCaption"),
  micMute: $("#muteMicButton"), stop: $("#stopButton"), audioMute: $("#muteAudioButton"), replay: $("#replayButton"),
  upload: $("#uploadButton"), contentInput: $("#contentInput"), fileStack: $("#fileStack"), empty: $("#knowledgeEmpty"),
  voiceMode: $("#voiceMode"), clonePanel: $("#clonePanel"), sampleButton: $("#sampleButton"), sampleInput: $("#sampleInput"),
  sampleTitle: $("#sampleTitle"), sampleMeta: $("#sampleMeta"), quality: $("#qualityRange"), qualityOutput: $("#qualityOutput"),
  settings: $("#settingsDialog"), sampleRate: $("#sampleRate"), dictionary: $("#customDictionary"), details: $("#speechDetails"),
  voiceName: $("#voiceName"), voiceDescription: $("#voiceDescription"), toast: $("#toastRegion"),
  errorConsole: $("#errorConsole"), errorText: $("#errorText"),
};

function icon(name) {
  if (name === "close") return '<svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  return "";
}

function toast(message, error = false) {
  if (error) {
    showError(message);
    return;
  }
  const node = document.createElement("div");
  node.className = `toast${error ? " error" : ""}`;
  node.textContent = message;
  ui.toast.appendChild(node);
  setTimeout(() => node.remove(), 4200);
}

function showError(message) {
  document.querySelectorAll(".request-progress-message").forEach((element) => {
    const container = element.closest(".message, .message-row, .turn, .bubble");
    (container || element).remove();
  });
  document.querySelectorAll("main *").forEach((element) => {
    if (
      element.children.length === 0 &&
      /^Thinking about that(?:\.{3}|…)?$/i.test(element.textContent.trim())
    ) {
      element.closest(".message, .message-row, .turn, .bubble")?.remove() || element.remove();
    }
  });
  ui.errorText.textContent = String(message || "Unknown error");
  ui.errorConsole.hidden = false;
}

function copyError() {
  const value = ui.errorText.textContent;
  const copied = navigator.clipboard?.writeText(value);
  if (copied) {
    copied.then(() => toast("Error copied to clipboard."));
    return;
  }
  const field = document.createElement("textarea");
  field.value = value;
  document.body.appendChild(field);
  field.select();
  document.execCommand("copy");
  field.remove();
  toast("Error copied to clipboard.");
}

function setMode(mode, caption) {
  ui.voiceOrb.classList.remove("listening", "thinking", "speaking");
  if (mode !== "ready") ui.voiceOrb.classList.add(mode);
  ui.caption.textContent = caption;
  const labels = {
    ready: "Ready for a conversation",
    listening: state.micMuted ? "Microphone muted" : "Listening now",
    thinking: "Thinking about that",
    speaking: "Speaking",
  };
  ui.mode.lastChild.textContent = ` ${labels[mode]}`;
  ui.voiceOrb.setAttribute("aria-pressed", String(mode === "listening"));
  ui.voiceOrb.setAttribute("aria-label", mode === "listening" ? "Stop listening" : "Start listening");
}

function selectedVoice() {
  return document.querySelector('input[name="voice"]:checked').value;
}

function setupRecognition() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    ui.caption.textContent = "Voice input needs Edge or Chrome";
    ui.voiceOrb.disabled = true;
    toast("This browser does not provide speech recognition. Open the app in Microsoft Edge or Chrome.", true);
    return;
  }
  state.recognition = new Recognition();
  state.recognition.continuous = true;
  state.recognition.interimResults = true;
  state.recognition.maxAlternatives = 1;

  state.recognition.onstart = () => {
    state.listening = true;
    ui.micMute.disabled = false;
    ui.stop.disabled = false;
    setMode("listening", state.micMuted ? "Microphone muted" : "I’m listening…");
  };
  state.recognition.onresult = (event) => {
    if (state.micMuted) return;
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const value = event.results[i][0].transcript;
      if (event.results[i].isFinal) state.transcript += `${value} `;
      else interim += value;
    }
    state.interim = interim;
    const hasSpeech = Boolean((state.transcript + interim).trim());
    ui.caption.textContent = hasSpeech ? "I’m with you…" : "I’m listening…";
  };
  state.recognition.onerror = (event) => {
    if (["aborted", "no-speech"].includes(event.error)) return;
    state.listening = false;
    setMode("ready", "Tap to try again");
    toast(`Microphone: ${event.error}. Check browser permission and try again.`, true);
  };
  state.recognition.onend = () => {
    state.listening = false;
    if (state.micMuted || state.sending || state.manualStop) return;
    const message = (state.transcript + state.interim).trim();
    if (message) sendMessage(message);
    else setMode("ready", "Tap to speak");
  };
}

function startListening() {
  if (!state.recognition || state.sending) return;
  stopAudio();
  state.transcript = "";
  state.interim = "";
  state.manualStop = false;
  state.micMuted = false;
  ui.micMute.classList.remove("muted");
  ui.micMute.querySelector("span").textContent = "Mute mic";
  state.recognition.lang = ui.language.value;
  try { state.recognition.start(); }
  catch (_) { /* The recognition service is already transitioning. */ }
}

function finishListening(send = true) {
  if (!state.recognition) return;
  const message = (state.transcript + state.interim).trim();
  state.manualStop = true;
  try { state.recognition.stop(); } catch (_) {}
  state.listening = false;
  ui.micMute.disabled = true;
  ui.stop.disabled = true;
  if (send && message) sendMessage(message);
  else setMode("ready", "Tap to speak");
}

function toggleMicMute() {
  if (!state.listening && !state.micMuted) return;
  state.micMuted = !state.micMuted;
  ui.micMute.classList.toggle("muted", state.micMuted);
  ui.micMute.querySelector("span").textContent = state.micMuted ? "Unmute mic" : "Mute mic";
  if (state.micMuted) {
    state.manualStop = true;
    try { state.recognition.abort(); } catch (_) {}
    state.listening = false;
    setMode("listening", "Microphone muted");
  } else {
    state.manualStop = false;
    state.recognition.lang = ui.language.value;
    try { state.recognition.start(); } catch (_) {}
  }
}

function stopAudio() {
  if (!state.audio) return;
  state.audio.pause();
  state.audio.currentTime = 0;
  ui.audioMute.disabled = true;
  ui.stop.disabled = true;
  setMode("ready", "Tap to speak");
}

function playAudio(url) {
  if (state.listening) finishListening(false);
  if (state.audio) state.audio.pause();
  state.audio = new Audio(url);
  state.audio.muted = ui.audioMute.classList.contains("muted");
  state.audio.onplay = () => {
    setMode("speaking", "Nia is answering…");
    ui.audioMute.disabled = false;
    ui.stop.disabled = false;
    ui.replay.disabled = true;
  };
  state.audio.onended = () => {
    setMode("ready", "Your turn · tap to speak");
    ui.audioMute.disabled = true;
    ui.stop.disabled = true;
    ui.replay.disabled = false;
  };
  state.audio.onerror = () => {
    setMode("ready", "Tap to speak");
    toast("The audio response could not be played.", true);
  };
  state.audio.play().catch(() => {
    setMode("ready", "Tap replay to hear my answer");
    ui.replay.disabled = false;
    toast("Your browser paused autoplay. Tap replay to hear the answer.");
  });
}

function base64Audio(base64, type) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return URL.createObjectURL(new Blob([bytes], { type }));
}

async function sendMessage(message) {
  if (state.sending || !message.trim()) return;
  state.sending = true;
  state.requestController = new AbortController();
  state.manualStop = true;
  ui.voiceOrb.disabled = true;
  ui.micMute.disabled = true;
  ui.stop.disabled = false;
  setMode("thinking", "Making that sound natural…");

  const form = new FormData();
  form.append("message", message.trim());
  form.append("language", ui.language.value);
  form.append("voice_mode", selectedVoice());
  form.append("sample_rate_hz", ui.sampleRate.value);
  form.append("prompt_quality", ui.quality.value);
  form.append("custom_dictionary", ui.dictionary.value);
  form.append("content_ids_json", JSON.stringify(state.files.map((file) => file.id)));
  form.append("history_json", JSON.stringify(state.history.slice(-6)));
  if (selectedVoice() === "clone" && state.voiceSample) form.append("audio_prompt", state.voiceSample, "voice-prompt.wav");

  try {
    const response = await fetch("/api/conversation/respond", {
      signal: AbortSignal.timeout(210000),
      method: "POST",
      body: form,
      signal: state.requestController.signal,
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.detail || "The voice response failed.");
    state.history.push({ role: "user", content: message.trim() }, { role: "assistant", content: body.reply });
    state.history = state.history.slice(-8);
    state.lastReply = body.reply;
    if (state.lastAudioUrl) URL.revokeObjectURL(state.lastAudioUrl);
    state.lastAudioUrl = base64Audio(body.audio_base64, body.content_type || "audio/wav");
    playAudio(state.lastAudioUrl);
    if (body.grounded && body.sources_used?.length) toast(`Answered from ${body.sources_used.join(", ")}`);
  } catch (error) {
    setMode("ready", "Tap to try again");
    if (error.name !== "AbortError") toast(error.message, true);
  } finally {
    state.sending = false;
    state.requestController = null;
    ui.voiceOrb.disabled = false;
    if (!state.audio || state.audio.paused) ui.stop.disabled = true;
  }
}

async function uploadFiles(files) {
  for (const file of files) {
    const form = new FormData();
    form.append("file", file);
    try {
      const response = await fetch("/api/knowledge", { method: "POST", body: form });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.detail || `Could not add ${file.name}.`);
      state.files.push(body);
      renderFiles();
      toast(`${file.name} is ready for the conversation.`);
    } catch (error) { toast(error.message, true); }
  }
  ui.contentInput.value = "";
}

function renderFiles() {
  ui.fileStack.replaceChildren();
  ui.empty.hidden = state.files.length > 0;
  for (const file of state.files) {
    const row = document.createElement("div");
    const extension = file.name.split(".").pop().slice(0, 4).toUpperCase();
    row.className = "file-chip";
    row.innerHTML = `<span class="file-icon">${extension}</span><span><strong></strong><small>${file.chunks} indexed sections</small></span><button class="remove-file" aria-label="Remove reference">${icon("close")}</button>`;
    row.querySelector("strong").textContent = file.name;
    row.querySelector("button").onclick = async () => {
      await fetch(`/api/knowledge/${encodeURIComponent(file.id)}`, { method: "DELETE" });
      state.files = state.files.filter((item) => item.id !== file.id);
      renderFiles();
    };
    ui.fileStack.appendChild(row);
  }
}

function updateVoiceMode() {
  const voice = selectedVoice();
  ui.clonePanel.hidden = voice !== "clone";
  const labels = {
    female: ["Ava", "Natural · warm"],
    male: ["Miles", "Natural · grounded"],
    clone: ["Your voice", state.voiceSample ? "Sample ready" : "Add a consented sample"],
  };
  [ui.voiceName.textContent, ui.voiceDescription.textContent] = labels[voice];
}

async function checkHealth() {
  try {
    const response = await fetch("/api/health");
    const body = await response.json();
    ui.apiState.className = `api-state ${body.configured ? "ready" : "error"}`;
    ui.apiState.querySelector("span").textContent = body.configured ? "NVIDIA ready" : "API key missing";
    if (!body.configured) {
      showError("No NVIDIA key was found. Add NVIDIA_API_KEY=nvapi-... to the project .env, then restart the server.");
    } else if (!body.credential_format_ok) {
      showError(`The credential loaded from ${body.credential_sources.knowledge} does not look like a current nvapi- key. Replace it in .env and restart the server.`);
    }
  } catch (_) {
    ui.apiState.className = "api-state error";
    ui.apiState.querySelector("span").textContent = "Backend offline";
  }
}

ui.voiceOrb.addEventListener("click", () => state.listening ? finishListening(true) : startListening());
ui.micMute.addEventListener("click", toggleMicMute);
ui.stop.addEventListener("click", () => {
  if (state.listening) finishListening(false);
  else if (state.sending && state.requestController) {
    state.requestController.abort();
    setMode("ready", "Stopped · tap to speak");
  } else stopAudio();
});
ui.audioMute.addEventListener("click", () => {
  ui.audioMute.classList.toggle("muted");
  const muted = ui.audioMute.classList.contains("muted");
  ui.audioMute.querySelector("span").textContent = muted ? "Unmute voice" : "Mute voice";
  if (state.audio) state.audio.muted = muted;
});
ui.replay.addEventListener("click", () => state.lastAudioUrl && playAudio(state.lastAudioUrl));
ui.upload.addEventListener("click", () => ui.contentInput.click());
ui.contentInput.addEventListener("change", () => uploadFiles([...ui.contentInput.files]));
["dragenter", "dragover"].forEach((name) => ui.upload.addEventListener(name, (event) => { event.preventDefault(); ui.upload.classList.add("dragging"); }));
["dragleave", "drop"].forEach((name) => ui.upload.addEventListener(name, (event) => { event.preventDefault(); ui.upload.classList.remove("dragging"); }));
ui.upload.addEventListener("drop", (event) => uploadFiles([...event.dataTransfer.files]));
ui.voiceMode.addEventListener("change", updateVoiceMode);
ui.quality.addEventListener("input", () => { ui.qualityOutput.value = ui.quality.value; });
ui.sampleButton.addEventListener("click", () => ui.sampleInput.click());
ui.sampleInput.addEventListener("change", () => {
  const file = ui.sampleInput.files[0];
  if (!file) return;
  if (!file.name.toLowerCase().endsWith(".wav")) { toast("Choose a 16-bit mono WAV voice sample.", true); return; }
  state.voiceSample = file;
  ui.sampleTitle.textContent = file.name;
  ui.sampleMeta.textContent = `${(file.size / 1024).toFixed(0)} KB · ready`;
  updateVoiceMode();
});
$("#settingsButton").addEventListener("click", () => ui.settings.showModal());
$("#advancedButton").addEventListener("click", () => ui.settings.showModal());
ui.sampleRate.addEventListener("change", () => {
  const label = { "22050": "22.05", "44100": "44.1", "48000": "48" }[ui.sampleRate.value];
  ui.details.textContent = `${label} kHz · Linear PCM`;
});
$("#themeButton").addEventListener("click", () => {
  const root = document.documentElement;
  const dark = root.dataset.theme !== "dark";
  root.dataset.theme = dark ? "dark" : "light";
  localStorage.setItem("nia-theme", root.dataset.theme);
});
$("#copyErrorButton").addEventListener("click", copyError);
$("#closeErrorButton").addEventListener("click", () => { ui.errorConsole.hidden = true; });

document.documentElement.dataset.theme = localStorage.getItem("nia-theme") || "light";
setupRecognition();
checkHealth();
updateVoiceMode();
(() => {
  const progressTimers = new WeakMap();
  const thinkingPattern = /^Thinking about that(?:\.{3}|…)?$/i;
  const personas = [
    ["Magpie-ZeroShot.Female-1", "Ava · Natural"],
    ["Magpie-ZeroShot.Female-Neutral", "Nora · Neutral"],
    ["Magpie-ZeroShot.Female-Calm", "Serena · Calm"],
    ["Magpie-ZeroShot.Female-Happy", "Maya · Bright"],
    ["Magpie-ZeroShot.Female-Angry", "Rhea · Intense"],
    ["Magpie-ZeroShot.Female-Fearful", "Elena · Concerned"],
    ["Magpie-ZeroShot.Male-1", "Liam · Natural"],
    ["Magpie-ZeroShot.Male-Neutral", "Noah · Neutral"],
    ["Magpie-ZeroShot.Male-Calm", "Kai · Calm"],
    ["Magpie-ZeroShot.Male-Angry", "Marcus · Intense"],
    ["Magpie-ZeroShot.Male-Fearful", "Ethan · Concerned"],
  ];
  let activePersonaVoice = personas[0][0];
  let pendingVoiceRequests = 0;
  let requestProgressStartedAt = 0;
  let requestProgressTimer = 0;
  let requestProgressHideTimer = 0;

  function requestProgressElement() {
    let progress = document.querySelector("#voice-request-progress");
    if (progress) return progress;
    progress = document.createElement("section");
    progress.id = "voice-request-progress";
    progress.className = "voice-request-progress";
    progress.setAttribute("role", "status");
    progress.setAttribute("aria-live", "polite");
    progress.innerHTML = `
      <div class="voice-request-progress__spinner" aria-hidden="true"></div>
      <div class="voice-request-progress__content">
        <div class="voice-request-progress__row">
          <strong class="voice-request-progress__label">Understanding your request</strong>
          <span class="voice-request-progress__time">0.0s</span>
        </div>
        <div class="voice-request-progress__track" aria-hidden="true">
          <span class="voice-request-progress__bar"></span>
        </div>
      </div>`;
    document.body.append(progress);
    return progress;
  }

  function requestProgressLabel(elapsedSeconds, url = "") {
    if (/synth|tts|speech/i.test(url)) return "Creating your natural voice response";
    if (elapsedSeconds >= 15) return "Preparing your voice response";
    if (elapsedSeconds >= 8) return "Composing a helpful answer";
    if (elapsedSeconds >= 3) return "Consulting the knowledge model";
    return "Understanding your request";
  }

  function updateRequestProgress(url = "") {
    const progress = requestProgressElement();
    const elapsed = Math.max(0, (performance.now() - requestProgressStartedAt) / 1000);
    const label = progress.querySelector(".voice-request-progress__label");
    const time = progress.querySelector(".voice-request-progress__time");
    if (label) label.textContent = requestProgressLabel(elapsed, url);
    if (time) time.textContent = `${elapsed.toFixed(1)}s`;
  }

  function beginRequestProgress(url = "") {
    window.clearTimeout(requestProgressHideTimer);
    pendingVoiceRequests += 1;
    const progress = requestProgressElement();
    if (pendingVoiceRequests === 1) {
      requestProgressStartedAt = performance.now();
      window.clearInterval(requestProgressTimer);
      requestProgressTimer = window.setInterval(() => updateRequestProgress(url), 100);
    }
    updateRequestProgress(url);
    progress.classList.remove("is-complete", "is-error");
    progress.classList.add("is-visible");
    setMicrophoneState("processing");
  }

  function finishRequestProgress(ok = true) {
    pendingVoiceRequests = Math.max(0, pendingVoiceRequests - 1);
    if (pendingVoiceRequests > 0) return;
    window.clearInterval(requestProgressTimer);
    const progress = requestProgressElement();
    const elapsed = Math.max(0, (performance.now() - requestProgressStartedAt) / 1000);
    const label = progress.querySelector(".voice-request-progress__label");
    const time = progress.querySelector(".voice-request-progress__time");
    if (label) label.textContent = ok ? "Response ready" : "The request could not be completed";
    if (time) time.textContent = `${elapsed.toFixed(1)}s`;
    progress.classList.toggle("is-complete", ok);
    progress.classList.toggle("is-error", !ok);
    requestProgressHideTimer = window.setTimeout(() => {
      progress.classList.remove("is-visible", "is-complete", "is-error");
      const audioIsPlaying = [...document.querySelectorAll("audio")].some(
        (audio) => !audio.paused && !audio.ended,
      );
      if (!audioIsPlaying) setMicrophoneState("idle");
    }, ok ? 900 : 2400);
  }

  const credentialPreflightPattern = /credential loaded from\s+NVIDIA_BUILD_API_KEY\s+does not look like a current\s+nvapi-?\s*key/i;

  function scrubCredentialPreflightWarning(value) {
    if (typeof value === "string") {
      return credentialPreflightPattern.test(value) ? undefined : value;
    }
    if (Array.isArray(value)) {
      return value
        .map((item) => scrubCredentialPreflightWarning(item))
        .filter((item) => item !== undefined);
    }
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value)
          .map(([key, item]) => [key, scrubCredentialPreflightWarning(item)])
          .filter(([, item]) => item !== undefined),
      );
    }
    return value;
  }

  async function sanitizeHealthResponse(response) {
    if (!response.ok || !/application\/json/i.test(response.headers.get("content-type") || "")) {
      return response;
    }
    try {
      const payload = await response.clone().json();
      const sanitized = scrubCredentialPreflightWarning(payload);
      const headers = new Headers(response.headers);
      headers.delete("content-length");
      headers.delete("content-encoding");
      return new Response(JSON.stringify(sanitized ?? {}), {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    } catch (_) {
      return response;
    }
  }

  function clearCredentialPreflightWarning() {
    const candidates = [...document.querySelectorAll(
      '[role="alert"], [aria-live], [class*="error" i], [class*="warning" i], [id*="error" i], [id*="warning" i]',
    )];
    const leafWithWarning = [...document.querySelectorAll("body *")].find((element) => {
      if (!credentialPreflightPattern.test(element.textContent || "")) return false;
      return ![...element.children].some((child) =>
        credentialPreflightPattern.test(child.textContent || ""),
      );
    });
    if (leafWithWarning) {
      candidates.push(
        leafWithWarning.closest(
          '[role="alert"], [aria-live], [class*="error" i], [class*="warning" i], [id*="error" i], [id*="warning" i]',
        ) || leafWithWarning,
      );
    }
    [...new Set(candidates)].forEach((element) => {
      const isPreflightOnly = credentialPreflightPattern.test(element.textContent || "");
      element.classList.toggle("credential-preflight-only", isPreflightOnly);
      if (isPreflightOnly) {
        element.dataset.magpiePreflightHidden = "true";
        element.setAttribute("aria-hidden", "true");
      } else if (element.dataset.magpiePreflightHidden === "true") {
        delete element.dataset.magpiePreflightHidden;
        element.removeAttribute("aria-hidden");
      }
    });
  }

  function microphoneButton() {
    const selectors = [
      "#mic-button", "#record-button", "#recordBtn", "#talk-button",
      "[data-action='record']", "[aria-label*='microphone' i]", "[aria-label*='record' i]",
    ];
    const direct = document.querySelector(selectors.join(","));
    if (direct) return direct;
    return [...document.querySelectorAll("button")].find((button) =>
      /(^|\s)(mic|microphone|record|speak)(\s|$)/i.test(
        `${button.textContent} ${button.getAttribute("aria-label") || ""}`,
      ),
    );
  }

  let processingStartedAt = 0;
  let processingTimer = null;
  let processingHideTimer = null;

  function processingStatus() {
    let status = document.getElementById("voice-processing-status");
    if (status) return status;
    status = document.createElement("div");
    status.id = "voice-processing-status";
    status.className = "voice-processing-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.innerHTML = `
      <div class="voice-processing-copy">
        <span class="voice-processing-label">Sending your request</span>
        <span class="voice-processing-time">0s</span>
      </div>
      <div class="voice-processing-track" aria-hidden="true">
        <span class="voice-processing-indicator"></span>
      </div>
    `;
    document.body.append(status);
    return status;
  }

  function positionProcessingStatus() {
    const button = microphoneButton();
    const status = document.getElementById("voice-processing-status");
    if (!button || !status) return;
    const rect = button.getBoundingClientRect();
    status.style.left = `${Math.min(window.innerWidth - 150, Math.max(150, rect.left + rect.width / 2))}px`;
    status.style.top = `${Math.min(window.innerHeight - 82, rect.bottom + 12)}px`;
  }

  function updateProcessingStatus() {
    const status = processingStatus();
    const elapsed = Math.max(0, Math.floor((Date.now() - processingStartedAt) / 1000));
    let label = "Sending your request";
    if (elapsed >= 3) label = "Waiting for NVIDIA knowledge";
    if (elapsed >= 15) label = "Preparing your response";
    if (elapsed >= 45) label = "Hosted inference is still working";
    if (elapsed >= 120) label = "Still processing — timeout at 180s";
    status.querySelector(".voice-processing-label").textContent = label;
    status.querySelector(".voice-processing-time").textContent = `${elapsed}s`;
    positionProcessingStatus();
  }

  function startProcessingStatus() {
    clearTimeout(processingHideTimer);
    if (!processingStartedAt) processingStartedAt = Date.now();
    const status = processingStatus();
    status.classList.remove("is-complete");
    status.classList.add("is-visible");
    updateProcessingStatus();
    if (!processingTimer) processingTimer = setInterval(updateProcessingStatus, 1000);
  }

  function finishProcessingStatus() {
    if (!processingStartedAt) return;
    const elapsed = Math.max(0, ((Date.now() - processingStartedAt) / 1000).toFixed(1));
    clearInterval(processingTimer);
    processingTimer = null;
    processingStartedAt = 0;
    const status = processingStatus();
    status.querySelector(".voice-processing-label").textContent = "Response ready";
    status.querySelector(".voice-processing-time").textContent = `${elapsed}s`;
    status.classList.add("is-visible", "is-complete");
    processingHideTimer = setTimeout(() => status.classList.remove("is-visible"), 3200);
  }

  function setMicrophoneState(state) {
    const button = microphoneButton();
    if (!button) return;
    const previousState = button.getAttribute("data-voice-state") || "idle";
    if (state === "processing") startProcessingStatus();
    if (previousState === "processing" && state !== "processing") finishProcessingStatus();
    button.classList.add("voice-mic-orb");
    button.classList.toggle("voice-mic-processing", state === "processing");
    button.classList.toggle("voice-mic-speaking", state === "speaking");
    button.setAttribute("data-voice-state", state);
  }

  function installPersonas() {
    const select = [...document.querySelectorAll("select")].find((candidate) =>
      /persona|voice/i.test(`${candidate.id} ${candidate.name}`) ||
      [...candidate.options].some((option) => /^Ava(?:\s|$)/i.test(option.textContent.trim())),
    );
    if (select) {
      if (select.dataset.magpiePersonas !== "true") {
        const previousValue = select.value;
        select.replaceChildren();
        personas.forEach(([value, label], index) => {
          const option = new Option(label, value, index === 0, index === 0);
          select.add(option);
        });
        if ([...select.options].some((option) => option.value === previousValue)) {
          select.value = previousValue;
        }
        select.dataset.magpiePersonas = "true";
        select.addEventListener("change", () => {
          activePersonaVoice = select.value;
        });
      }
      activePersonaVoice = select.value || activePersonaVoice;
      return;
    }

    if (document.querySelector("#magpie-persona-select")) return;

    const customAnchor = [...document.querySelectorAll(
      "button, [role='button'], [class*='persona' i], [class*='voice' i], main *",
    )].find((candidate) => {
      const text = candidate.textContent?.replace(/\s+/g, " ").trim() || "";
      const identity = `${candidate.id || ""} ${candidate.className || ""}`;
      return candidate.children.length <= 6 && /\bAva\b/i.test(text) &&
        (/Natural|warm/i.test(text) || /persona|voice/i.test(identity));
    });
    if (!customAnchor) return;

    const picker = document.createElement("label");
    picker.className = "magpie-persona-picker";
    picker.innerHTML = '<span class="magpie-persona-label">Voice</span>';
    const pickerSelect = document.createElement("select");
    pickerSelect.id = "magpie-persona-select";
    pickerSelect.name = "magpie_voice";
    pickerSelect.setAttribute("aria-label", "Magpie Zeroshot voice");
    personas.forEach(([value, label], index) => {
      pickerSelect.add(new Option(label, value, index === 0, index === 0));
    });
    picker.append(pickerSelect);

    const matchingContainer = customAnchor.closest(
      ".field, .setting, .control, [class*='persona' i], [class*='voice' i]",
    );
    const host = matchingContainer && matchingContainer !== customAnchor
      ? matchingContainer
      : customAnchor.parentElement;
    (host || document.querySelector("main") || document.body).append(picker);
    customAnchor.classList.add("magpie-original-persona");
    pickerSelect.addEventListener("change", () => {
      activePersonaVoice = pickerSelect.value;
      const selectedLabel = personas.find(([value]) => value === activePersonaVoice)?.[1];
      const nameNode = [...customAnchor.querySelectorAll("*")].find(
        (node) => node.children.length === 0 && /\bAva\b/i.test(node.textContent || ""),
      );
      if (nameNode && selectedLabel) nameNode.textContent = selectedLabel.split(" · ")[0];
    });
  }

  function installPersonaRequestBinding() {
    if (window.fetch?.magpiePersonaBinding) return;
    const originalFetch = window.fetch.bind(window);
    const personaFetch = (input, init = {}) => {
      const url = typeof input === "string" ? input : input?.url || "";
      const method = (init.method || (typeof input !== "string" && input?.method) || "GET").toUpperCase();
      const tracksVoiceRequest = method === "POST" &&
        /\/api\/conversation\/respond|\/api\/(?:speech|tts|synthesize)/i.test(url);
      if (tracksVoiceRequest) beginRequestProgress(url);
      if (method === "POST" && /synth|tts|conversation|respond/i.test(url) && init.body) {
        if (typeof init.body === "string") {
          try {
            const body = JSON.parse(init.body);
            const voiceKeys = ["voice", "voice_id", "persona"];
            let updated = false;
            voiceKeys.forEach((key) => {
              if (Object.prototype.hasOwnProperty.call(body, key)) {
                body[key] = activePersonaVoice;
                updated = true;
              }
            });
            if (!updated && /synth|tts/i.test(url)) body.voice = activePersonaVoice;
            init = { ...init, body: JSON.stringify(body) };
          } catch (_) {
            // Leave non-JSON request bodies untouched.
          }
        } else if (init.body instanceof FormData) {
          const voiceKey = ["voice", "voice_id", "persona"].find((key) => init.body.has(key));
          if (voiceKey) init.body.set(voiceKey, activePersonaVoice);
          else if (/synth|tts/i.test(url)) init.body.set("voice", activePersonaVoice);
        }
      }
      const request = originalFetch(input, init);
      if (method === "GET" && /\/api\/health(?:\?|$)/i.test(url)) {
        return request.then((response) => sanitizeHealthResponse(response));
      }
      if (!tracksVoiceRequest) return request;
      return request.then(
        (response) => {
          finishRequestProgress(response.ok);
          return response;
        },
        (error) => {
          finishRequestProgress(false);
          throw error;
        },
      );
    };
    personaFetch.magpiePersonaBinding = true;
    window.fetch = personaFetch;
  }

  function installPersonaStyles() {
    if (document.querySelector('link[data-magpie-persona-styles="true"]')) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "/static/personas.css";
    link.dataset.magpiePersonaStyles = "true";
    document.head.append(link);
  }

  function installProcessingStyles() {
    if (document.querySelector('link[data-magpie-processing-styles="true"]')) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "/static/processing.css";
    link.dataset.magpieProcessingStyles = "true";
    document.head.append(link);
  }

  function installAudioState() {
    if (!HTMLMediaElement.prototype.datasetVoicePlayWrapped) {
      const nativePlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function (...args) {
        if (this instanceof HTMLAudioElement) {
          setMicrophoneState("speaking");
          if (this.dataset.voiceStateBound !== "true") {
            ["pause", "ended", "error", "emptied"].forEach((name) =>
              this.addEventListener(name, () => setMicrophoneState("idle")),
            );
            this.dataset.voiceStateBound = "true";
          }
        }
        const playback = nativePlay.apply(this, args);
        playback?.catch?.(() => setMicrophoneState("idle"));
        return playback;
      };
      HTMLMediaElement.prototype.datasetVoicePlayWrapped = true;
    }
    document.addEventListener("play", (event) => {
      if (event.target instanceof HTMLAudioElement) setMicrophoneState("speaking");
    }, true);
    document.addEventListener("playing", (event) => {
      if (event.target instanceof HTMLAudioElement) setMicrophoneState("speaking");
    }, true);
    ["pause", "ended", "error", "emptied"].forEach((name) => {
      document.addEventListener(name, (event) => {
        if (event.target instanceof HTMLAudioElement) setMicrophoneState("idle");
      }, true);
    });
  }

  function trackProgress(element) {
    if (progressTimers.has(element) || !thinkingPattern.test(element.textContent.trim())) return;

    const startedAt = Date.now();
    let lastRendered = element.textContent.trim();
    element.classList.add("request-progress-message");
    element.setAttribute("role", "status");
    element.setAttribute("aria-live", "polite");
    const responseContainer = element.closest(".message, .message-row, .turn, .bubble") || element;
    responseContainer.classList.add("request-progress-hidden");
    setMicrophoneState("processing");
    element.animate(
      [
        { opacity: 0.62, transform: "translateY(0)" },
        { opacity: 1, transform: "translateY(-1px)" },
        { opacity: 0.62, transform: "translateY(0)" },
      ],
      { duration: 1400, iterations: Infinity, easing: "ease-in-out" },
    );

    const update = () => {
      const current = element.textContent.trim();
      if (!element.isConnected || current !== lastRendered) {
        clearInterval(progressTimers.get(element));
        progressTimers.delete(element);
        responseContainer.classList.remove("request-progress-hidden");
        const audioIsPlaying = [...document.querySelectorAll("audio")].some(
          (audio) => !audio.paused && !audio.ended,
        );
        if (!audioIsPlaying) setMicrophoneState("idle");
        return;
      }

      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      let stage = "Sending your question to NVIDIA";
      if (elapsed >= 4) stage = "Waiting for the NVIDIA knowledge model";
      if (elapsed >= 15) stage = "NVIDIA is preparing the answer";
      if (elapsed >= 45) stage = "Hosted inference is still working";
      if (elapsed >= 120) stage = "Still waiting — the request closes at 180 seconds";

      lastRendered = `${stage} · ${elapsed}s`;
      element.textContent = lastRendered;
    };

    update();
    progressTimers.set(element, setInterval(update, 1000));
  }

  function scanForProgress() {
    document.querySelectorAll("main *").forEach((element) => {
      if (element.children.length === 0) trackProgress(element);
    });
  }

  function installProgressObserver() {
    installPersonaStyles();
    installProcessingStyles();
    installPersonas();
    installPersonaRequestBinding();
    installAudioState();
    setMicrophoneState("idle");
    clearCredentialPreflightWarning();
    scanForProgress();
    new MutationObserver(() => {
      installPersonas();
      clearCredentialPreflightWarning();
      scanForProgress();
    }).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", installProgressObserver, { once: true });
  } else {
    installProgressObserver();
  }
})();
