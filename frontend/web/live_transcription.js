/* Minimal OpenAI Realtime-compatible browser client for the local Parakeet server. */
let socket;
let stream;
let context;
let source;
let processor;
let analyser;
let raf;
let recording = false;
let stopping = false;
let pendingAudio = [];
let transcript = [];
let silenceMs = 0;
let utteranceMs = 0;
const VAD_RMS_THRESHOLD = 0.012;
const SILENCE_TO_COMMIT_MS = 650;
const MAX_UTTERANCE_MS = 2600;

const button = document.getElementById("recordButton");
const status = document.getElementById("status");
const transcriptBox = document.getElementById("linesTranscript");
const urlInput = document.getElementById("websocketInput");
const micSelect = document.getElementById("microphoneSelect");
const timer = document.querySelector(".timer");
const canvas = document.getElementById("waveCanvas");
const canvasContext = canvas.getContext("2d");

const websocketUrl = () => {
  const configured = urlInput.value.trim();
  if (configured) return configured;
  const protocol = location.protocol === "https:" ? "wss" : "ws";
  return `${protocol}://${location.host}/v1/realtime`;
};

function drawWave() {
  if (!analyser) return;
  const data = new Uint8Array(analyser.fftSize);
  analyser.getByteTimeDomainData(data);
  canvasContext.clearRect(0, 0, canvas.width, canvas.height);
  canvasContext.beginPath();
  canvasContext.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue("--wave-stroke") || "#888";
  data.forEach((value, i) => {
    const x = i * canvas.width / data.length;
    const y = canvas.height / 2 + (value - 128) * canvas.height / 256;
    i ? canvasContext.lineTo(x, y) : canvasContext.moveTo(x, y);
  });
  canvasContext.stroke();
  raf = requestAnimationFrame(drawWave);
}

function render() {
  transcriptBox.innerHTML = "";
  transcript.forEach((text) => {
    const p = document.createElement("p");
    p.textContent = text;
    transcriptBox.appendChild(p);
  });
  transcriptBox.scrollTop = transcriptBox.scrollHeight;
}

function resample(samples, fromRate, toRate) {
  if (fromRate === toRate) return samples;
  const ratio = fromRate / toRate;
  const output = new Float32Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < output.length; i++) {
    const position = i * ratio;
    const left = Math.floor(position);
    const right = Math.min(left + 1, samples.length - 1);
    const weight = position - left;
    output[i] = samples[left] * (1 - weight) + samples[right] * weight;
  }
  return output;
}

function pcm16(samples) {
  const bytes = new ArrayBuffer(samples.length * 2);
  const view = new DataView(bytes);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, value < 0 ? value * 32768 : value * 32767, true);
  }
  return new Uint8Array(bytes);
}

function base64(bytes) {
  let result = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk)
    result += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(result);
}

function sendAudio(bytes) {
  if (socket && socket.readyState === WebSocket.OPEN && bytes.length) {
    socket.send(JSON.stringify({ type: "input_audio_buffer.append", audio: base64(bytes) }));
  }
}

function commit() {
  if (socket && socket.readyState === WebSocket.OPEN && pendingAudio.length) {
    sendAudio(new Uint8Array(pendingAudio));
    pendingAudio = [];
    socket.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
  }
}

async function openSocket() {
  socket = new WebSocket(websocketUrl());
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error("Could not connect to the Realtime server"));
  });
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.type === "conversation.item.input_audio_transcription.completed" && message.transcript) {
      transcript.push(message.transcript);
      render();
      status.textContent = stopping ? "Finishing…" : "Listening";
      if (stopping) finishStop();
    } else if (message.type === "error") {
      status.textContent = message.error?.message || "Server error";
    }
  };
  socket.onclose = () => {
    if (recording && !stopping) status.textContent = "Connection closed";
  };
  socket.send(JSON.stringify({
    type: "session.update",
    session: { modalities: ["text"], input_audio_format: "pcm16", input_audio_transcription: { model: "parakeet-tdt-0.6b-v3" } }
  }));
}

async function start() {
  try {
    status.textContent = "Connecting…";
    await openSocket();
    const constraints = { audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } };
    if (micSelect.value) constraints.audio.deviceId = { exact: micSelect.value };
    stream = await navigator.mediaDevices.getUserMedia(constraints);
    context = new AudioContext();
    source = context.createMediaStreamSource(stream);
    analyser = context.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    processor = context.createScriptProcessor(4096, 1, 1);
    processor.onaudioprocess = (event) => {
      if (!recording) return;
      const input = event.inputBuffer.getChannelData(0);
      let energy = 0;
      for (let i = 0; i < input.length; i++) energy += input[i] * input[i];
      const rms = Math.sqrt(energy / input.length);
      const frameMs = input.length * 1000 / context.sampleRate;
      const samples = resample(input, context.sampleRate, 16000);
      const bytes = pcm16(samples);
      if (rms >= VAD_RMS_THRESHOLD) {
        silenceMs = 0;
        utteranceMs += frameMs;
        for (const byte of bytes) pendingAudio.push(byte);
        if (utteranceMs >= MAX_UTTERANCE_MS) {
          commit();
          utteranceMs = 0;
        }
      } else if (pendingAudio.length) {
        silenceMs += frameMs;
        // Keep the trailing silence out of the payload, but use it as a
        // client-side turn boundary. The server remains authoritative.
        if (silenceMs >= SILENCE_TO_COMMIT_MS) {
          commit();
          silenceMs = 0;
          utteranceMs = 0;
        }
      }
    };
    source.connect(processor);
    processor.connect(context.destination);
    recording = true;
    stopping = false;
    transcript = [];
    render();
    status.textContent = "Listening";
    button.classList.add("recording");
    drawWave();
  } catch (error) {
    status.textContent = error.message || "Microphone unavailable";
    if (socket) socket.close();
  }
}

function finishStop() {
  if (!stopping) return;
  stopping = false;
  recording = false;
  cancelAnimationFrame(raf);
  if (processor) processor.disconnect();
  if (source) source.disconnect();
  if (stream) stream.getTracks().forEach((track) => track.stop());
  if (context) context.close();
  if (socket) socket.close();
  socket = null;
  pendingAudio = [];
  silenceMs = 0;
  utteranceMs = 0;
  button.classList.remove("recording");
  status.textContent = "Ready";
}

function stop() {
  if (!recording || stopping) return;
  stopping = true;
  status.textContent = "Finishing…";
  commit();
  if (!pendingAudio.length) setTimeout(finishStop, 2500);
}

button.addEventListener("click", () => recording ? stop() : start());
urlInput.value = websocketUrl();
status.textContent = "Ready — click the microphone to start";

navigator.mediaDevices?.enumerateDevices().then((devices) => {
  devices.filter((d) => d.kind === "audioinput").forEach((device, index) => {
    const option = document.createElement("option");
    option.value = device.deviceId;
    option.textContent = device.label || `Microphone ${index + 1}`;
    micSelect.appendChild(option);
  });
});
