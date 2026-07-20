# Live Web Transcription — Implementation Plan / Specification

## 1. Goal

Build a local web application that captures microphone audio in the browser,
transcribes it live with Parakeet TDT v3, detects speech boundaries with Silero
VAD, assigns speaker labels with a diarization model, and exposes an OpenAI-
compatible API. The first release must run on CPU in a single Docker container.

## 2. Selected base and references

### Selection criteria

Repositories were searched with `gh search repos` and ranked primarily by
stars, then checked for recent `pushedAt` activity and feature coverage.

| Rank | Repository | Stars | Last push | Why it matters |
|---|---|---:|---|---|
| 1 | `QuentinFuxa/WhisperLiveKit` | 10.5k | 2026-07-11 | Integrated web UI, FastAPI/WebSocket streaming, VAD, diarization, Docker, OpenAI-compatible REST |
| 2 | `collabora/WhisperLive` | 4.1k | 2026-07-17 | Mature live Whisper server, diarization, Docker, REST compatibility |
| 3 | `Zackriya-Solutions/meetily` | 25.2k | 2026-06-05 | Complete meeting product with Parakeet/Whisper and diarization, but Rust/desktop-oriented |
| 4 | `m-bain/whisperX` | 23.1k | 2026-07-13 | Excellent diarization/alignment reference, not a live web application |
| 5 | `jfgonsalves/parakeet-diarized` | 78 | 2026-02-21 | Direct Parakeet + Pyannote + Whisper API reference, but v2 and less complete UI |

### Selected implementation base

No repository is treated as an absolute source of truth. The product frontend
will be a purpose-built, conference-display UI served by the same container,
with the public contract defined by OpenAI Realtime transcription semantics.
The existing `whisperlivekit_reference/` assets are only a visual/style starting
point and compatibility reference.

Research notes:

- `soufiiyane/whisper-streaming-websocket` is a useful implementation reference
  for low-latency chunking, minimum chunk sizes, Silero VAD, and voice-activity
  controlled processing. It is Whisper/faster-whisper based, so its ASR and
  custom socket protocol are not being copied.
- `israfeelmasum/whisper-ai-fastapi-websocket-transcription` and
  `vs-githjk/TranscriptionBot` are additional WebSocket/UI references, not
  protocol authorities.
- `QuentinFuxa/WhisperLiveKit` remains useful for visual polish and browser
  audio capture, but its internal `/asr` protocol, `SimulStreaming`, backend
  factories, and ASR hierarchy are explicitly not required by this product.

The implementation combines the best applicable ideas: browser PCM capture,
energy/VAD-aware utterance boundaries and bounded chunks inspired by the
streaming Whisper repository, native Parakeet v3 CPU inference, and an
OpenAI-shaped `/v1/realtime` WebSocket. The frontend must look like readable
live subtitles on a large conference screen, not like an administration UI.

## 3. Architecture

```text
Browser microphone
  └─ PCM/WebM frames over WebSocket
       └─ FastAPI connection manager
            └─ per-client bounded audio buffer
                 └─ Silero VAD (native PyTorch)
                      └─ utterance/chunk queue
                           └─ Parakeet TDT v3 (native NeMo/PyTorch, CPU)
                                └─ partial/final transcript events
                                     └─ optional diarization speaker labels
                                          └─ browser transcript timeline

FastAPI also serves:
  GET /                 web frontend
  GET /healthz          readiness/liveness
  WS /v1/realtime       OpenAI Realtime transcription WebSocket
  WS /asr               WhisperLiveKit-native compatibility endpoint
  POST /v1/audio/transcriptions  optional OpenAI batch compatibility endpoint
```

One container serves both static frontend assets and the FastAPI backend. Model
weights are downloaded/cached at runtime through the Hugging Face cache volume;
they are not baked into git.

## 4. Milestones

### M0 — CPU native baseline (current)

- [x] Select the native Python FastAPI/Silero repository.
- [x] Change model to `nvidia/parakeet-tdt-0.6b-v3`.
- [x] Default to `DEVICE=cpu`, `MODEL_PRECISION=fp32`.
- [x] Remove CUDA-only Docker installation and GPU run requirements.
- [x] Keep Silero VAD in its PyTorch form; no ONNX runtime.
- [ ] Confirm the exact NeMo and PyTorch versions that support v3 on Python 3.10.
- [ ] Add a CPU smoke test using a short fixture or mocked model.

### M1 — OpenAI Realtime streaming protocol

Use the OpenAI Realtime transcription WebSocket contract as the product API,
not a custom REST-first protocol. The compatibility adapter translates it to
WhisperLiveKit's internal streaming engine.

Client events:

- `session.update` — model, language, turn detection, and output format.
- `input_audio_buffer.append` — base64-encoded PCM audio.
- `input_audio_buffer.commit` — explicitly finish an utterance.
- `input_audio_buffer.clear` — discard the current buffer.

Server events:

- `session.created` / `session.updated` — negotiated configuration.
- `conversation.item.input_audio_transcription.delta` — incremental text.
- `conversation.item.input_audio_transcription.completed` — final text with timestamps/speaker metadata.
- `input_audio_buffer.speech_started` / `speech_stopped` — VAD boundaries.
- `error` — structured recoverable error.

The protocol adapter must include `utterance_id`, sequence ordering, and
nullable speaker labels in metadata without breaking standard event fields.
The bundled WhisperLiveKit `/asr` endpoint remains available for its existing
frontend until the Realtime adapter is complete.

### M2 — Diarization

Silero VAD only answers “is somebody speaking?” It cannot identify speakers.
Add a separate diarization stage behind an interface such as:

```python
class Diarizer(Protocol):
    def assign(self, audio: np.ndarray, segments: list[Segment]) -> list[Segment]: ...
```

The first implementation may use `diart` or a compatible local speaker
embedding pipeline. It must be optional, configurable, and must degrade to
`speaker=null` when disabled or unavailable. Do not block the ASR result on a
slow diarization pass; emit an update or finalized speaker assignment later.

### M3 — Web frontend

- [x] Serve the frontend from FastAPI in the same container.
- [x] Request microphone permission and capture mono PCM, resampling to 16 kHz.
- [x] Use OpenAI Realtime event names for browser audio transport.
- [x] Render completed utterances as large, readable subtitle-like lines.
- [ ] Add client-side energy/Silero-compatible speech-boundary handling so
  silence is not repeatedly submitted; retain server-side VAD as authoritative.
- [ ] Render partial text distinctly from finalized text when delta events are
  available.
- [ ] Add speaker labels, timestamps, connection state, clear, download, and
  robust reconnect behavior.

### M4 — OpenAI-compatible API and packaging

- [ ] Preserve `POST /v1/audio/transcriptions` multipart semantics.
- [ ] Support text/JSON/SRT/VTT response formats where practical.
- [ ] Document an OpenAI SDK example using `base_url=http://localhost:8000/v1`.
- [x] Add a CPU Docker healthcheck and a cache volume in `docker-compose.prod.yml`.
- [x] Add Playwright browser-test scaffolding under `tests/e2e/`.
- [ ] Add a CPU-only CI job that does not download model weights.
- [ ] Add an explicit integration command for downloading and loading v3.

## 7. Test architecture

The test pyramid is deliberately split so browser tests do not require a model
redownload for every run:

```text
unit              pure protocol, buffering, diff and diarization alignment tests
API/integration   FastAPI routes + WebSocket contract with a fake ASR engine
E2E               Playwright against docker-compose.prod.yml and the real bundled UI
model smoke       explicit opt-in CPU run using a cached tiny/Parakeet model
```

Scaffolded files:

- `docker-compose.prod.yml` — one CPU container, healthcheck, Hugging Face cache,
  and `tiny` default for affordable smoke tests.
- `playwright.config.ts` — Chromium, microphone permissions, traces/screenshots
  on failure, and optional local server startup.
- `tests/e2e/ui.spec.ts` — verifies the isolated frontend loads and its recording,
  status, and transcript controls are available.
- `package.json` — Playwright commands without imposing Node tooling on the
  Python runtime image.

Run the browser smoke suite after starting the container:

```bash
docker compose -f docker-compose.prod.yml up --build -d
npm install
npx playwright install --with-deps chromium
npm run test:e2e
```

For CI, use `BASE_URL` when the service is provisioned externally. Add API and
WebSocket contract fixtures using a fake engine before making real model
inference part of the default CI job.

## 5. CPU performance policy

Parakeet v3 is substantially heavier than a small Whisper model. CPU mode is
for development and low-concurrency local use, not high-throughput service.
Use one model process, a small queue, bounded micro-batches, and conservative
utterance sizes. Measure real latency before tuning. Do not “optimize” by
silently switching to ONNX or a GPU package.

Recommended initial environment:

```env
MODEL_NAME=nvidia/parakeet-tdt-0.6b-v3
DEVICE=cpu
MODEL_PRECISION=fp32
BATCH_SIZE=1
TARGET_SR=16000
```

## 6. Acceptance criteria

- `docker compose up --build` starts without GPU flags or CUDA libraries.
- `/healthz` responds successfully after the API starts.
- A browser can connect to `/v1/realtime`, stream microphone PCM, and receive
  ordered partial/final events using OpenAI Realtime event names.
- A short English utterance produces a Parakeet v3 transcript on CPU.
- The default screen is suitable for displaying live subtitles to a conference
  audience: high contrast, large text, bounded history, and unobtrusive controls.
- Speaker labels work when diarization is enabled and are null/omitted when it
  is disabled.
- No source, dependency, Dockerfile, or model path contains an ONNX runtime.
- The OpenAI-compatible batch route remains functional.
