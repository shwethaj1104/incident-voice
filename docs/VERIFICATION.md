# Verification — 28 November 2026

## Executed successfully

- Python: **40 tests passed**, including real MongoDB, actual HTTP services, real MCP stdio calls, fault injection, CRUD version conflicts, evidence isolation, stale/duplicate approval rejection, and recovery CRUD verification.
- Model orchestration: scripted model responses exercised real MCP and MongoDB; this verifies orchestration, not a live provider's diagnosis quality.
- Frontend: **3 unit tests passed**, ESLint and TypeScript checks passed, both production builds passed.
- Browser: **6 acceptance tests passed**, using a fresh headless Chrome profile at desktop and iPhone 13 viewports. Paths include inline add/edit/delete, failed-input retention, metal/purity changes, controls/reset, theme, reduced motion, evidence collection and dialogs.
- Browser regression repairs: explicit field labels, visible mobile fault status, isolated test-created records, and root-level touch viewport overflow.
- Free speech: generated and transcribed “Why can I not save my gold draft? Check the database connection.” with local Kokoro and faster-whisper. The transcript matched. PyAV is pinned to the decoder version compatible with faster-whisper.
- Actual HTTP speech endpoints also passed the same synthesis → upload → transcription round trip.
- Four illustrative metals drafts were added through the real API for the local demo.
- npm audit: **0 vulnerabilities** after dependency updates.
- Python lint, compile checks and Git whitespace checks passed.

## Environment

Native macOS / Apple Silicon. Project-local Python 3.12, MongoDB 8.0.9 and Prometheus 3.4.1. React frontends run through local Vite servers; no Docker Compose or paid monitoring.

Ignored runtime screenshots: `runtime/metals-desktop.png`, `runtime/metals-mobile.png`, `runtime/incident-desktop.png`, `runtime/incident-mobile.png`.

## Not yet externally verified

- OpenRouter model inference and live free-profile reasoning: no API key configured.
- OpenAI Realtime/WebRTC: implemented but no paid-key acceptance performed.
- GitHub job-log retrieval and workflow dispatch: implemented but no GitHub token configured or workflow published during this implementation.
- Physical microphone quality and natural interruption behavior need a human voice session. Local synthesized-audio round-trip does not establish those properties.

This is a localhost single-user lab with production-oriented code boundaries. It is not a public production deployment.
