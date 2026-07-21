# Local live transcription

A two-repository local transcription application:

- **This repository** contains the conference-subtitle frontend, browser tests,
  and `docker-compose.yml` orchestration.
- **`backend/parakeet-realtime/`** is a Git submodule: **<https://github.com/ketsapiwiq/parakeet-realtime-api>**. It contains the
  CPU-native NeMo/Parakeet backend and its OpenAI Realtime-shaped WebSocket API.
- **`references/`** holds ignored, local research clones only. They are not
  product source and are never committed.

## Run

```bash
git clone --recurse-submodules https://github.com/ketsapiwiq/transcription
docker compose up --build
```

Open <http://localhost:8000>. The frontend container serves the subtitle
application and proxies `/v1/realtime` and `/healthz` to the backend.

The backend uses `nvidia/parakeet-tdt-0.6b-v3` with native PyTorch/NeMo CPU
inference. It does not use ONNX Runtime, TensorRT, or CUDA.
