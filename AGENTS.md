# AGENTS.md

## Repository boundaries

This is the **frontend/orchestration repository** for a local live
transcription application. It owns:

- `frontend/`: static conference-subtitle application and its Nginx image.
- `docker-compose.yml`: two-container local deployment.
- `tests/`: Playwright browser and long-stream tests.
- frontend specifications and product documentation.

`backend/parakeet-realtime/` is the sole Git submodule: a separate Git
repository containing the Parakeet service. Docker Compose uses it as a local
build context. Do not add reference clones as submodules or embedded Git links.
`references/` contains local, ignored research clones only.

## Backend contract

The backend is native Python/PyTorch/NeMo, CPU-first, and uses
`nvidia/parakeet-tdt-0.6b-v3`. It exposes `GET /healthz` and `WS /v1/realtime`
with OpenAI Realtime-shaped transcription events. No CUDA, TensorRT, ONNX
Runtime, or exported ONNX inference belongs in the baseline. The Python `onnx`
package is tolerated only because NeMo imports it at startup.

## Frontend rules

- The conference subtitle display is the primary UI, not an admin dashboard.
- Browser audio is mono PCM16 at 16 kHz over `/v1/realtime`.
- Client RMS silence boundaries are an optimization only; server-side VAD is
  authoritative when implemented.
- Render transcript strings as text, never HTML.
- Do not commit recordings, model weights, caches, `.env` files, or tokens.

## Validation

```bash
docker compose config
npm ci
npx playwright test --reporter=line
```

For the backend, run its own tests and image build from
`backend/parakeet-realtime/`.
