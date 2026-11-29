from apps.shared.security import protect
import asyncio
import contextlib
import json
import random
import secrets
import time
from collections import deque
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Request, Header
from fastapi.responses import Response
import httpx
from prometheus_client import Counter, Histogram, generate_latest, CONTENT_TYPE_LATEST
from pymongo.errors import PyMongoError
from apps.shared.config import ROOT, settings
from apps.shared.contracts import DraftInput, DraftUpdate, Faults
from apps.shared.store import pulse_db, now, uid

faults = Faults()
revision = 0
control_lock = asyncio.Lock()
activity = deque(maxlen=500)
requests_total = Counter("pulse_requests_total", "Business requests", ["method", "route", "status"])
latency = Histogram(
    "pulse_request_duration_seconds",
    "Business response duration",
    ["route"],
    buckets=(0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10),
)
log_path = ROOT / settings.pulse_log_path


async def audit_release(version):
    latest = await pulse_db.releases.find_one({}, sort=[("created_at", -1)])
    if not latest or latest["version"] != version:
        await pulse_db.releases.insert_one(
            {"id": uid(), "version": version, "created_at": now(), "kind": "local activation", "outcome": "activated"}
        )


async def traffic_loop():
    while True:
        await asyncio.sleep({"off": 2, "low": 5, "medium": 1, "high": 0.25}[faults.traffic])
        if faults.traffic == "off":
            continue
        try:
            async with httpx.AsyncClient(timeout=9) as c:
                await c.get(settings.pulse_url + "/api/drafts", headers={"X-Traffic-Source": "generator"})
        except httpx.HTTPError:
            pass


@asynccontextmanager
async def lifespan(app):
    global faults, revision
    log_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        stored = await pulse_db.operator_state.find_one({"_id": "faults"})
        if stored:
            faults = Faults.model_validate(stored["config"])
            revision = stored.get("revision", 0)
        await audit_release(faults.release)
        await pulse_db.drafts.create_index("id", unique=True)
    except PyMongoError:
        pass
    task = asyncio.create_task(traffic_loop())
    yield
    task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await task


app = FastAPI(title="PulseAPI Metals", lifespan=lifespan)


@app.middleware("http")
async def telemetry(request: Request, call_next):
    if not request.url.path.startswith("/api/drafts"):
        return await call_next(request)
    start = time.perf_counter()
    rid = uid()
    response = None
    error = None
    try:
        await asyncio.sleep(faults.delay_ms / 1000)
        if random.random() * 100 < faults.error_rate:
            error = "Injected application exception"
            response = Response(json.dumps({"detail": error}), status_code=500, media_type="application/json")
        else:
            response = await call_next(request)
    except Exception as exc:
        error = type(exc).__name__
        response = Response(
            json.dumps({"detail": "Application request failed"}), status_code=500, media_type="application/json"
        )
    elapsed = time.perf_counter() - start
    route = "/api/drafts/{id}" if request.url.path.count("/") > 2 else "/api/drafts"
    requests_total.labels(request.method, route, str(response.status_code)).inc()
    latency.labels(route).observe(elapsed)
    row = {
        "id": rid,
        "created_at": now(),
        "service": "pulse-api",
        "method": request.method,
        "path": request.url.path,
        "status": response.status_code,
        "duration_ms": round(elapsed * 1000, 1),
        "version": faults.release,
        "error": error or getattr(request.state, "error", None),
        "source": request.headers.get("X-Traffic-Source", "dashboard"),
    }
    activity.appendleft(row)
    if log_path.exists() and log_path.stat().st_size > 10_000_000:
        log_path.replace(log_path.with_suffix(".previous.jsonl"))
    with log_path.open("a") as f:
        f.write(json.dumps(row) + "\n")
    response.headers["X-Request-ID"] = rid
    return response


async def business_check(request: Request, write=False):
    if faults.database_failure:
        request.state.error = "Database connection unavailable (adapter fault injection)"
        raise HTTPException(503, request.state.error)
    if write and faults.release == "v1.1.0-faulty":
        request.state.error = "Draft validator regression: unsupported unit in v1.1.0-faulty"
        raise HTTPException(500, request.state.error)
    try:
        async with httpx.AsyncClient(timeout=1) as c:
            r = await c.get(settings.upstream_url + "/validate", params={"delay": 3 if faults.timeout else 0})
            r.raise_for_status()
    except httpx.TimeoutException:
        request.state.error = "Product validation upstream exceeded 1000ms timeout"
        raise HTTPException(504, request.state.error)
    except httpx.HTTPError:
        request.state.error = "Product validation upstream unavailable"
        raise HTTPException(502, request.state.error)


@app.exception_handler(PyMongoError)
async def database_error(request, exc):
    request.state.error = "MongoDB connection unavailable"
    return Response(json.dumps({"detail": "MongoDB connection unavailable"}), 503, media_type="application/json")


@app.get("/health")
async def health():
    try:
        await pulse_db.command("ping")
        db_status = "unavailable" if faults.database_failure else "healthy"
    except PyMongoError:
        db_status = "unavailable"
    async with httpx.AsyncClient(timeout=2) as c:
        try:
            r = await c.get(settings.upstream_url + "/health")
            upstream = "healthy" if r.is_success else "unavailable"
        except httpx.HTTPError:
            upstream = "unavailable"
    return {
        "service": "pulse-api",
        "database": db_status,
        "upstream": upstream,
        "status": "healthy" if db_status == upstream == "healthy" else "degraded",
        "version": faults.release,
    }


@app.get("/metrics")
async def metrics():
    return Response(generate_latest(), headers={"Content-Type": CONTENT_TYPE_LATEST})


@app.get("/api/drafts")
async def list_drafts(request: Request):
    await business_check(request)
    return await pulse_db.drafts.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)


@app.get("/api/drafts/{draft_id}")
async def get_draft(draft_id: str, request: Request):
    await business_check(request)
    row = await pulse_db.drafts.find_one({"id": draft_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Draft not found")
    return row


@app.post("/api/drafts", status_code=201)
async def create_draft(body: DraftInput, request: Request):
    await business_check(request, write=True)
    row = {
        **body.model_dump(),
        "id": uid(),
        "version": 1,
        "total_weight": body.weight * body.quantity,
        "created_at": now(),
        "updated_at": now(),
    }
    await pulse_db.drafts.insert_one(row.copy())
    return row


@app.patch("/api/drafts/{draft_id}")
async def update_draft(draft_id: str, body: DraftUpdate, request: Request):
    await business_check(request, write=True)
    values = {**body.model_dump(exclude={"version"}), "total_weight": body.weight * body.quantity, "updated_at": now()}
    row = await pulse_db.drafts.find_one_and_update(
        {"id": draft_id, "version": body.version},
        {"$set": values, "$inc": {"version": 1}},
        projection={"_id": 0},
        return_document=True,
    )
    if not row:
        raise HTTPException(409, "Draft changed or was deleted. Refresh before editing again.")
    return row


@app.delete("/api/drafts/{draft_id}", status_code=204)
async def delete_draft(draft_id: str, request: Request, version: int):
    await business_check(request, write=True)
    result = await pulse_db.drafts.delete_one({"id": draft_id, "version": version})
    if not result.deleted_count:
        raise HTTPException(409, "Draft changed or was deleted. Refresh before deleting.")
    return Response(status_code=204)


@app.get("/api/lab/activity")
async def get_activity():
    return list(activity)[:100]


@app.get("/api/lab/controls")
async def get_controls():
    return faults.model_dump()


async def apply_controls(body: Faults, expected_revision=None):
    global faults, revision
    async with control_lock:
        if expected_revision is not None and expected_revision != revision:
            raise HTTPException(409, "Scenario changed after this proposal. Gather fresh evidence and propose again.")
        stored = await pulse_db.operator_state.find_one_and_update(
            {"_id": "faults"},
            {"$set": {"config": body.model_dump()}, "$inc": {"revision": 1}},
            upsert=True,
            return_document=True,
        )
        faults = body
        revision = stored["revision"]
        await pulse_db.operator_audit.insert_one({"id": uid(), "created_at": now(), "config": body.model_dump()})
        await audit_release(body.release)
        return body


@app.put("/api/lab/controls")
async def set_controls(body: Faults):
    return await apply_controls(body)


@app.get("/internal/revision")
async def current_revision(x_internal_token: str = Header("")):
    if not secrets.compare_digest(x_internal_token, settings.internal_token):
        raise HTTPException(403, "Forbidden")
    return {"revision": revision}


@app.post("/api/lab/reset")
async def reset():
    return await set_controls(Faults())


@app.get("/api/diagnostics/releases")
async def releases():
    return await pulse_db.releases.find({}, {"_id": 0}).sort("created_at", -1).to_list(20)


@app.post("/internal/recover/{action}")
async def recover(action: str, x_internal_token: str = Header(""), x_expected_revision: int = Header(-1)):
    if not secrets.compare_digest(x_internal_token, settings.internal_token):
        raise HTTPException(403, "Forbidden")
    if action not in {"restore_service_behavior", "activate_previous_release"}:
        raise HTTPException(400, "Unsupported recovery")
    config = Faults() if action == "restore_service_behavior" else faults.model_copy(update={"release": "v1.0.0"})
    await apply_controls(config, expected_revision=x_expected_revision)
    return {"action": action, "executed_at": now(), "target": "pulse-api"}


protect(app)
