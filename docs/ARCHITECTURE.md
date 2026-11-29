# Architecture

Two independent frontends use Vite proxies: `/api` targets IncidentVoice (8000), `/pulse` targets PulseAPI (8001). PulseAPI calls its validation dependency (8002). Prometheus scrapes PulseAPI every five seconds. MongoDB holds separate `incident_voice` and `pulse_metals` databases.

## Trust boundaries

The MCP server exposes operational reads only. It reads JSON request logs, queries Prometheus, and retrieves public diagnostic endpoints or configured GitHub evidence. It has no tool for reading operator control settings. The model can propose only allowlisted recovery types; an atomic server-side proposal transition authorizes execution following UI approval. The executor holds the internal token. This is a code/interface boundary for a localhost lab, not OS isolation from a hostile server process.

## Persistence and lifecycle

Investigation events receive monotonically increasing per-investigation sequence IDs. SSE honors Last-Event-ID; history replay is read-only. Investigation jobs are single-consumer and persisted. After a restart, interrupted jobs are marked failed for explicit retry, rather than silently replaying provider requests. Proposal IDs prevent duplicate execution; uncertain execution results require fresh inspection. MongoDB single-document atomic updates protect draft versions and proposal claims without requiring a replica set.

Pulse fault state persists in its own operator collection. API logs are JSON lines, with bounded result retrieval and file rotation. Rate/latency histories come from Prometheus; application summaries reflect actual observed requests. Health checks represent reachability; business recovery is verified with real CRUD requests. Synthetic traffic is labeled and only performs reads. Operator audit data is not agent evidence.

## Provider contracts

Both profiles produce conversation messages, tool progress, evidence, proposals, usage and error events. Free mode uses local recognition and synthesis around OpenRouter function calling. OpenAI uses WebRTC and a server-side WebSocket attached to the call. Cancelling text turns stops subsequent tool proposals; already collected read evidence remains. Neither provider may execute privileged recovery directly.

## Extension points

Add evidence connectors behind MCP schemas, model adapters behind provider interfaces, and user identity before exposing remotely. Do not add model access to operator controls. Do not replace failed telemetry with fabricated successful readings.
