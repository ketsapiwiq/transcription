# Frontend specification

## Purpose

The frontend is a local, microphone-first conference subtitle display. It is
not an admin dashboard and it does not expose WhisperLiveKit's private `/asr`
protocol. The public browser contract is the OpenAI Realtime transcription
shape at `/v1/realtime`.

## Display behavior

- The transcript is a vertically ordered list of finalized utterances.
- Newest text is appended at the bottom and the transcript viewport follows it.
- Text is rendered with DOM text nodes (`textContent`), never as HTML, so speech
  cannot inject markup.
- Lines are bounded in the DOM for long meetings; the transcript data remains
  available for export in a later milestone.
- The primary reading view uses high-contrast text, generous line spacing, and
  a large responsive font suitable for a wall display.
- Connection state and microphone errors remain visible but visually secondary.
- Partial text, when implemented, must be visually distinct from finalized
  subtitles and must be replaced rather than appended as a duplicate.

## Audio pipeline

1. Request one mono microphone track with browser echo cancellation and noise
   suppression.
2. Resample browser audio to 16,000 Hz and encode signed little-endian PCM16.
3. Estimate short-frame RMS energy client-side for a lightweight turn boundary.
4. Do not submit silence-only frames.
5. Append speech frames with `input_audio_buffer.append`.
6. Commit after trailing silence or a bounded maximum utterance duration.
7. The server's VAD/model result is authoritative; client RMS only reduces
   needless traffic and latency.

The current defaults are a `0.012` RMS speech threshold, `650 ms` trailing
silence, and `2.6 s` maximum client utterance. These are intentionally tunable;
real Silero VAD belongs on the server and must not be confused with diarization.

## Protocol

Client events:

```json
{"type":"session.update","session":{"modalities":["text"],"input_audio_format":"pcm16"}}
{"type":"input_audio_buffer.append","audio":"<base64 PCM16>"}
{"type":"input_audio_buffer.commit"}
{"type":"input_audio_buffer.clear"}
```

The frontend consumes `conversation.item.input_audio_transcription.completed`
and appends its `transcript` field as one subtitle line. Unknown/error events
must not crash the display; errors are shown in the status region.

## Test requirements

- Static UI tests verify the controls and permission-ready state.
- The long-stream test uses a runtime-downloaded, repeated speech WAV as
  Chromium's fake microphone. The recording is never committed to git.
- The long-stream test must observe multiple completed subtitle lines and then
  stop cleanly. This exercises browser capture, resampling, RMS boundary logic,
  WebSocket buffering, server commits, native model inference, and rendering.
- Backend protocol/model tests remain separate from browser tests so failures
  identify the broken layer.
