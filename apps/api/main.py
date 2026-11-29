from apps.shared.security import protect
import asyncio
import contextlib
import importlib.util
import json
import tempfile
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from fastapi import FastAPI, HTTPException, Request, UploadFile
from fastapi.responses import StreamingResponse, Response
from pymongo.errors import PyMongoError, DuplicateKeyError
import httpx
from apps.shared.config import settings, ROOT
from apps.shared.contracts import Message, RecoveryInput
from apps.shared.store import incident_db as db, indexes, event, now, uid
from apps.api.investigation import worker, require_investigation, tool_call
from apps.api.providers import mcp_session, schema_tools, SYSTEM, transcribe, synthesize

background = set()


def spawn(coro):
    task = asyncio.create_task(coro)
    background.add(task)
    task.add_done_callback(background.discard)
    return task


@asynccontextmanager
async def lifespan(app):
    try:
        await indexes()
        spawn(worker())
    except PyMongoError:
        # Keep the readiness endpoint available with actionable setup status.
        pass
    yield
    for task in list(background):
        task.cancel()
    for task in list(background):
        with contextlib.suppress(asyncio.CancelledError):
            await task


app = FastAPI(title="IncidentVoice", lifespan=lifespan)


@app.exception_handler(ValueError)
async def invalid_value(request, exc):
    return Response(json.dumps({"detail": str(exc)[:500]}), 400, media_type="application/json")


@app.exception_handler(DuplicateKeyError)
async def duplicate_request(request, exc):
    return Response(json.dumps({"detail": "Concurrent request; refresh and retry"}), 409, media_type="application/json")


@app.exception_handler(PyMongoError)
async def database_error(request, exc):
    return Response(
        json.dumps({"detail": "MongoDB unavailable. Start MongoDB, then restart IncidentVoice."}),
        503,
        media_type="application/json",
    )


@app.get("/api/health")
async def health():
    try:
        await db.command("ping")
        database = True
    except PyMongoError:
        database = False
    voice = (
        importlib.util.find_spec("faster_whisper") is not None and importlib.util.find_spec("kokoro_onnx") is not None
    )
    return {
        "database": database,
        "ai_mode": settings.ai_mode,
        "model": settings.openrouter_model if settings.ai_mode == "free" else settings.openai_realtime_model,
        "configured": bool(settings.openrouter_api_key if settings.ai_mode == "free" else settings.openai_api_key),
        "local_voice": voice
        and (ROOT / settings.kokoro_model_path).exists()
        and (ROOT / settings.kokoro_voices_path).exists(),
        "github": bool(settings.github_token),
        "repository": settings.github_repository,
    }


@app.get("/api/investigations")
async def investigations():
    return await db.investigations.find({}, {"_id": 0}).sort("created_at", -1).to_list(100)


@app.post("/api/investigations", status_code=201)
async def create_investigation():
    row = {"id": uid(), "title": "New investigation", "created_at": now()}
    await db.investigations.insert_one(row.copy())
    return row


@app.get("/api/investigations/{iid}")
async def detail(iid: str):
    row = await require_investigation(iid)
    for collection in ("messages", "evidence", "proposals"):
        row[collection] = (
            await db[collection].find({"investigation_id": iid}, {"_id": 0}).sort("created_at", 1).to_list(1000)
        )
    row["job"] = await db.jobs.find_one({"investigation_id": iid}, {"_id": 0})
    return row


@app.post("/api/investigations/{iid}/messages", status_code=202)
async def message(iid: str, body: Message):
    investigation = await require_investigation(iid)
    # Unique investigation_id index makes the claim atomic, including simultaneous submissions.
    existing = await db.jobs.find_one({"investigation_id": iid})
    if existing and existing["status"] in ("preparing", "queued", "running"):
        raise HTTPException(409, "An investigation is running; interrupt it before sending another message.")
    claimed = await db.jobs.update_one(
        {"investigation_id": iid, "status": {"$nin": ["preparing", "queued", "running"]}},
        {"$set": {"status": "preparing", "cancelled": False, "created_at": now()}},
        upsert=existing is None,
    )
    if existing and not claimed.modified_count:
        raise HTTPException(409, "Investigation is already processing")
    row = {"investigation_id": iid, "role": "user", "text": body.text.strip(), "created_at": now()}
    await db.messages.insert_one(row.copy())
    if investigation["title"] == "New investigation":
        await db.investigations.update_one({"id": iid}, {"$set": {"title": body.text[:65]}})
    await event(iid, "message", {"role": "user", "text": body.text.strip()})
    await db.jobs.update_one({"investigation_id": iid, "status": "preparing"}, {"$set": {"status": "queued"}})
    return {"queued": True}


@app.post("/api/investigations/{iid}/cancel")
async def cancel(iid: str):
    await require_investigation(iid)
    await db.jobs.update_one({"investigation_id": iid}, {"$set": {"cancelled": True}})
    await db.proposals.update_many({"investigation_id": iid, "status": "pending"}, {"$set": {"status": "superseded"}})
    return {"cancelled": True}


@app.get("/api/investigations/{iid}/events")
async def events(iid: str, request: Request, after: int = 0):
    await require_investigation(iid)
    try:
        cursor = max(after, int(request.headers.get("last-event-id", "0")))
    except ValueError:
        raise HTTPException(400, "Invalid event cursor")

    async def stream():
        nonlocal cursor
        while not await request.is_disconnected():
            rows = (
                await db.events.find({"investigation_id": iid, "seq": {"$gt": cursor}}, {"_id": 0})
                .sort("seq", 1)
                .to_list(100)
            )
            for row in rows:
                cursor = row["seq"]
                yield f"id: {cursor}\ndata: {json.dumps(row)}\n\n"
            if not rows:
                yield ": keepalive\n\n"
            await asyncio.sleep(0.7)

    return StreamingResponse(
        stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
    )


@app.get("/api/investigations/{iid}/replay")
async def replay(iid: str):
    await require_investigation(iid)
    return await db.events.find({"investigation_id": iid}, {"_id": 0}).sort("seq", 1).to_list(5000)


@app.post("/api/investigations/{iid}/inspect")
async def inspect(iid: str):
    await require_investigation(iid)
    async with mcp_session() as session:
        return await tool_call(iid, "query_logs", {"minutes": 15, "limit": 30}, session)


@app.post("/api/investigations/{iid}/proposals")
async def propose(iid: str, body: RecoveryInput):
    async with mcp_session() as session:
        return await tool_call(iid, "propose_recovery", body.model_dump(), session)


@app.post("/api/investigations/{iid}/proposals/{pid}/approve")
async def approve(iid: str, pid: str):
    await require_investigation(iid)
    proposal = await db.proposals.find_one_and_update(
        {"id": pid, "investigation_id": iid, "status": "pending", "expires_at": {"$gt": now()}},
        {"$set": {"status": "executing", "approved_at": now()}},
        return_document=True,
    )
    if not proposal:
        raise HTTPException(409, "Proposal expired, superseded, or already executed")
    try:
        async with httpx.AsyncClient(timeout=15) as c:
            r = await c.post(
                settings.pulse_url + "/internal/recover/" + proposal["action"],
                headers={
                    "X-Internal-Token": settings.internal_token,
                    "X-Expected-Revision": str(proposal["scenario_revision"]),
                },
            )
            if r.status_code == 409:
                await db.proposals.update_one({"id": pid}, {"$set": {"status": "stale"}})
                raise HTTPException(409, "Scenario changed. Gather fresh evidence and propose recovery again.")
            r.raise_for_status()
            # Verify a complete write/read/update/delete cycle using a temporary draft.
            sample = {"metal": "gold", "product": "bar", "purity": "24K", "weight": 1, "quantity": 1}
            created = await c.post(settings.pulse_url + "/api/drafts", json=sample)
            checks = {"create": created.status_code == 201}
            cleanup_id = None
            cleanup_version = 1
            if checks["create"]:
                draft = created.json()
                cleanup_id = draft["id"]
                base = settings.pulse_url + "/api/drafts/" + cleanup_id
                read = await c.get(base)
                checks["read"] = read.status_code == 200
                updated = await c.patch(base, json={**sample, "quantity": 2, "version": 1})
                checks["update"] = updated.status_code == 200
                cleanup_version = updated.json().get("version", 1) if checks["update"] else 1
                deleted = await c.delete(base, params={"version": cleanup_version})
                checks["delete"] = deleted.status_code == 204
            outcome = (
                "recovered" if all(checks.get(k) for k in ("create", "read", "update", "delete")) else "still_failing"
            )
            result = {
                "proposal_id": pid,
                "outcome": outcome,
                "business_checks": checks,
                "note": "Immediate CRUD verification; historical Prometheus windows may still include prior failures.",
            }
        await db.proposals.update_one({"id": pid}, {"$set": {"status": "complete", "result": result}})
        await event(iid, "recovery", result)
        return result
    except (httpx.HTTPError, ValueError) as exc:
        result = {"proposal_id": pid, "outcome": "insufficient_evidence", "error": type(exc).__name__}
        await db.proposals.update_one({"id": pid}, {"$set": {"status": "uncertain", "result": result}})
        await event(iid, "recovery", result)
        raise HTTPException(
            502, "Recovery outcome is uncertain. Inspect service state before proposing another action."
        )


@app.post("/api/voice/transcribe")
async def speech(file: UploadFile):
    if settings.ai_mode != "free":
        raise HTTPException(409, "Use the OpenAI realtime connection in OpenAI mode")
    data = await file.read(10_000_001)
    if len(data) > 10_000_000:
        raise HTTPException(413, "Audio exceeds 10 MB")
    path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".webm", delete=False) as f:
            f.write(data)
            path = f.name
        return {"text": await transcribe(path)}
    except Exception as exc:
        raise HTTPException(503, "Local transcription unavailable. Run voice setup. " + type(exc).__name__)
    finally:
        if path:
            Path(path).unlink(missing_ok=True)


@app.post("/api/voice/speech")
async def speak(body: Message):
    if settings.ai_mode != "free":
        raise HTTPException(409, "Use OpenAI realtime audio")
    try:
        return Response(await synthesize(body.text), media_type="audio/wav")
    except Exception as exc:
        raise HTTPException(503, str(exc)[:200])


async def sideband(iid, call_id):
    import websockets

    try:
        async with websockets.connect(
            "wss://api.openai.com/v1/realtime?call_id=" + call_id,
            additional_headers={"Authorization": "Bearer " + settings.openai_api_key},
            max_size=8_000_000,
        ) as ws:
            async with mcp_session() as session:
                async with asyncio.timeout(600):
                    async for raw in ws:
                        item = json.loads(raw)
                        kind = item.get("type", "")
                        if kind == "response.function_call_arguments.done":
                            try:
                                data = await tool_call(iid, item["name"], json.loads(item["arguments"]), session)
                            except Exception as exc:
                                data = {"error": str(exc)[:500]}
                            await ws.send(
                                json.dumps(
                                    {
                                        "type": "conversation.item.create",
                                        "item": {
                                            "type": "function_call_output",
                                            "call_id": item["call_id"],
                                            "output": json.dumps(data),
                                        },
                                    }
                                )
                            )
                            await ws.send(json.dumps({"type": "response.create"}))
                        elif kind in (
                            "conversation.item.input_audio_transcription.completed",
                            "response.output_audio_transcript.done",
                        ):
                            role = "user" if kind.startswith("conversation") else "assistant"
                            text = item.get("transcript", "")
                            await db.messages.insert_one(
                                {"investigation_id": iid, "role": role, "text": text, "created_at": now()}
                            )
                            await event(iid, "message", {"role": role, "text": text})
                        elif kind == "response.done":
                            await event(
                                iid, "usage", {"provider": "openai", "usage": item.get("response", {}).get("usage", {})}
                            )
                        elif kind == "error":
                            await event(
                                iid, "error", {"message": item.get("error", {}).get("message", "Realtime error")}
                            )
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        await event(iid, "error", {"message": "Realtime connection ended: " + type(exc).__name__})


@app.post("/api/investigations/{iid}/realtime")
async def realtime(iid: str, request: Request):
    await require_investigation(iid)
    if settings.ai_mode != "openai" or not settings.openai_api_key:
        raise HTTPException(409, "OpenAI realtime requires AI_MODE=openai and OPENAI_API_KEY")
    offer = await request.body()
    if len(offer) > 64000:
        raise HTTPException(413, "SDP too large")
    async with mcp_session() as session:
        tools = await schema_tools(session)
    config = {
        "type": "realtime",
        "model": settings.openai_realtime_model,
        "instructions": SYSTEM,
        "tools": [{"type": "function", **t["function"]} for t in tools],
        "audio": {
            "input": {
                "transcription": {"model": "gpt-4o-mini-transcribe"},
                "turn_detection": {"type": "server_vad", "interrupt_response": True},
            },
            "output": {"voice": "marin"},
        },
    }
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.post(
            "https://api.openai.com/v1/realtime/calls",
            headers={"Authorization": "Bearer " + settings.openai_api_key},
            files={"sdp": (None, offer.decode()), "session": (None, json.dumps(config))},
        )
    if not r.is_success:
        raise HTTPException(502, "OpenAI could not establish a realtime session. Check model access and credits.")
    call_id = r.headers.get("Location", "").split("/")[-1]
    if not call_id:
        raise HTTPException(502, "OpenAI session did not include a call identifier")
    spawn(sideband(iid, call_id))
    return Response(r.text, media_type="application/sdp")


@app.get("/api/telemetry")
async def telemetry():
    result = {"health": None, "activity": [], "releases": [], "metrics": [], "sources": {}}
    async with httpx.AsyncClient(timeout=3) as c:
        for key, path in (
            ("health", "/health"),
            ("activity", "/api/lab/activity"),
            ("releases", "/api/diagnostics/releases"),
        ):
            try:
                r = await c.get(settings.pulse_url + path)
                r.raise_for_status()
                result[key] = r.json()
                result["sources"][key] = True
            except httpx.HTTPError:
                result["sources"][key] = False
        try:
            r = await c.get(
                settings.prometheus_url + "/api/v1/query_range",
                params={
                    "query": "sum(rate(pulse_requests_total[1m]))",
                    "start": datetime.now(timezone.utc).timestamp() - 900,
                    "end": datetime.now(timezone.utc).timestamp(),
                    "step": "15s",
                },
            )
            r.raise_for_status()
            result["metrics"] = r.json().get("data", {}).get("result", [])
            result["sources"]["prometheus"] = True
        except httpx.HTTPError:
            result["sources"]["prometheus"] = False
    return result


@app.post("/api/github/dispatch")
async def dispatch():
    if not settings.github_token:
        raise HTTPException(409, "Connect GitHub to run this workflow")
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.post(
            f"https://api.github.com/repos/{settings.github_repository}/actions/workflows/{settings.github_workflow}/dispatches",
            headers={"Authorization": "Bearer " + settings.github_token, "Accept": "application/vnd.github+json"},
            json={"ref": "main", "inputs": {"intentional_failure": "true"}},
        )
    if r.status_code != 204:
        raise HTTPException(
            502, "GitHub did not accept the workflow dispatch; check workflow availability and token permissions."
        )
    return {"dispatched": True}


protect(app)
