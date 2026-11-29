# IncidentVoice

Investigate real API failures through conversation. A voice-first incident workspace sits alongside **PulseAPI Metals**, a precious-metals draft dashboard with inline CRUD and controlled fault injection.

No purchases, market prices, payments, or investment execution. Metals are illustrative draft records. AI exists only in IncidentVoice.

## Preview

### Metals draft dashboard

![PulseAPI Metals dashboard with scenario controls and inline draft collection](docs/images/metals-dashboard.png)

### Voice investigation workspace

![IncidentVoice workspace with service topology, request latency and conversation controls](docs/images/incident-workspace.png)

## Native macOS setup

Requires Node.js 22+, [uv](https://docs.astral.sh/uv/getting-started/installation/), and internet access for initial downloads. No Docker Compose, Prometheus account, or monitoring subscription.

```sh
bash scripts/setup.sh
bash scripts/install-local-services.sh
bash scripts/dev.sh
```

- IncidentVoice: http://127.0.0.1:5173
- Metals dashboard: http://127.0.0.1:5174
- Prometheus: http://127.0.0.1:9090
- API docs: ports 8000 and 8001, `/docs`

The local-service installer downloads project-local MongoDB and Prometheus binaries; it does not install global services. Startup uses dedicated local data folders and refuses occupied ports. Run `bash scripts/stop.sh` or Ctrl+C to stop this project's services.

Optionally add sample drafts through the actual API: `.venv/bin/python -m scripts.seed`.

## One flag, two AI profiles

Set credentials in `.env`, then restart:

```dotenv
AI_MODE=free
OPENROUTER_API_KEY=...
# Pinned, zero-priced :free model supporting tool calls:
OPENROUTER_MODEL=nvidia/nemotron-3-ultra:free
```

Free profile: local transcription → OpenRouter reasoning/tool calls → local synthesis. Install its optional speech dependencies and models with `bash scripts/setup-voice.sh` (several hundred MB; model downloads have their own upstream licenses). It uses explicit microphone start/stop; first transcription/synthesis warms local models. Typed investigation works without speech dependencies. Free endpoints are rate limited and model IDs can disappear; choose another free tool-capable ID explicitly if necessary. No paid fallback.

```dotenv
AI_MODE=openai
OPENAI_API_KEY=...
OPENAI_REALTIME_MODEL=gpt-realtime-2.1-mini
```

OpenAI profile: WebRTC speech-to-speech with server-side MCP tools. The permanent key stays on the server. Sessions stop after ten minutes in the browser. Text input uses the same realtime model through WebSocket. OpenAI API usage is billed separately. A real-key acceptance pass is required; free-mode tests cannot certify this provider's behavior.

## Try an incident

1. Add a gold or silver draft and edit it inline.
2. Turn on **DB failure**, Apply, then attempt a save. Values are retained.
3. Ask IncidentVoice: “Why can’t I save a metals draft?”
4. Inspect logs, health and metrics under Evidence. The AI cannot inspect the fault configuration.
5. Review and approve a proposed recovery. Verification runs a temporary CRUD cycle.
6. Retry the original save. Inspect the request feed and measured latency.

Other controls: response delay, upstream timeout, probabilistic errors, traffic and faulty local release. Database failure is adapter-level injection, not a shutdown of MongoDB. Release activation changes local application behavior, not a production deployment. Prometheus needs enough samples for rate calculations.

GitHub is optional: set `GITHUB_TOKEN` and `GITHUB_REPOSITORY`. Read-only Actions access is enough to inspect runs; dispatching the dedicated intentional-failure workflow additionally requires Actions write permission. Publish the workflow before trying it. Pipeline failure does not change the running application.

## Checks

```sh
.venv/bin/python -m pytest -q
.venv/bin/ruff check apps tests scripts
npm run lint
npm run build
npm test
npm run test:e2e
```

See [architecture](docs/ARCHITECTURE.md), [design](docs/DESIGN.md), and [verification](docs/VERIFICATION.md).

## Runtime boundaries

The code is organized for extension, but the supplied runtime is a **single-user localhost lab**, without production identity or public access controls. Bind to loopback. Incident and metals data use separate MongoDB databases. Audio uploads are temporary and removed after transcription; recordings are not retained. Logs contain request metadata/errors, not draft bodies. Public deployment needs authentication, TLS, secret management, retention policies, and hardened authorization.

Dockerfile `backend` and `frontend` targets are packaging starting points. Containers need external MongoDB/Prometheus and configured service URLs; native Mac development is the supported default.
