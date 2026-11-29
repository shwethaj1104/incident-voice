import json
from collections import deque
from datetime import datetime, timezone, timedelta
import httpx
from mcp.server.fastmcp import FastMCP
from apps.shared.config import ROOT, settings
from apps.shared.store import now, uid

mcp = FastMCP("incident-voice-operations")


async def fetch(url, params=None, headers=None):
    async with httpx.AsyncClient(timeout=8) as c:
        r = await c.get(url, params=params, headers=headers)
        r.raise_for_status()
        return r.json()


def wrap(source, data):
    return {"evidence_id": uid(), "observed_at": now(), "source": source, "data": data}


@mcp.tool()
async def query_logs(minutes: int = 15, limit: int = 30) -> dict:
    """Read operational request logs only. Input values are bounded; never exposes scenario configuration."""
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=max(1, min(minutes, 60)))
    path = ROOT / settings.pulse_log_path
    rows = []
    if path.exists():
        with path.open() as f:
            tail = deque(f, maxlen=3000)
        for line in tail:
            try:
                row = json.loads(line)
                if datetime.fromisoformat(row["created_at"]) >= cutoff:
                    rows.append(row)
            except (ValueError, KeyError):
                continue
    return wrap("pulse-api JSON request logs", rows[-max(1, min(limit, 100)) :])


@mcp.tool()
async def get_metrics(minutes: int = 15) -> dict:
    """Read request error rate and p95 latency from Prometheus."""
    window = max(1, min(minutes, 60))
    queries = {
        "request_rate": "sum(rate(pulse_requests_total[2m]))",
        "error_rate": 'sum(rate(pulse_requests_total{status=~"5.."}[2m])) / clamp_min(sum(rate(pulse_requests_total[2m])), 0.0001)',
        "p95_seconds": "histogram_quantile(0.95, sum by (le) (rate(pulse_request_duration_seconds_bucket[2m])))",
    }
    result = {}
    for name, query in queries.items():
        result[name] = await fetch(
            settings.prometheus_url + "/api/v1/query_range",
            {
                "query": query,
                "start": (datetime.now(timezone.utc) - timedelta(minutes=window)).timestamp(),
                "end": datetime.now(timezone.utc).timestamp(),
                "step": "15s",
            },
        )
    return wrap("Prometheus", result)


@mcp.tool()
async def get_service_health() -> dict:
    """Check service liveness and database/upstream reachability; not a substitute for business probes."""
    return wrap("pulse-api /health", await fetch(settings.pulse_url + "/health"))


@mcp.tool()
async def list_releases() -> dict:
    """Retrieve local release activation times and versions."""
    return wrap("local release register", await fetch(settings.pulse_url + "/api/diagnostics/releases"))


@mcp.tool()
async def search_runbooks(query: str = "") -> dict:
    """Read troubleshooting guidance. This is generic guidance, not observed incident evidence."""
    return wrap(
        "runbooks",
        [
            {
                "topic": "database",
                "guidance": "503 on draft operations with connection errors: check health and database reachability. Restoring local service behavior clears adapter injection, not a real MongoDB outage.",
            },
            {
                "topic": "timeout",
                "guidance": "504 and product validation timeout: compare upstream health and request latency. Healthy liveness does not rule out timeouts.",
            },
            {
                "topic": "release",
                "guidance": "Compare validator errors and first failure time with release activations. Previous release activation only changes the local application release.",
            },
            {
                "topic": "latency",
                "guidance": "Compare measured business request durations with baseline and Prometheus p95. Recent metrics may need two minutes of samples.",
            },
        ],
    )


async def github(path):
    if not settings.github_token:
        return {"available": False, "reason": "GitHub is not connected"}
    return await fetch(
        "https://api.github.com/repos/" + settings.github_repository + path,
        headers={"Authorization": "Bearer " + settings.github_token, "Accept": "application/vnd.github+json"},
    )


@mcp.tool()
async def get_pipeline_run(run_id: int = 0) -> dict:
    """Read a GitHub Actions run, or recent runs when run_id is zero."""
    path = f"/actions/runs/{run_id}" if run_id > 0 else "/actions/runs?per_page=5"
    return wrap("GitHub Actions", await github(path))


@mcp.tool()
async def get_job_logs(run_id: int) -> dict:
    """Read job outcomes plus bounded raw console logs for up to three failed GitHub Actions jobs."""
    if run_id < 1:
        raise ValueError("Positive run ID required")
    result = await github(f"/actions/runs/{run_id}/jobs?per_page=20")
    if result.get("available") is False:
        return wrap("GitHub Actions", result)
    jobs = result.get("jobs", [])
    selected = [job for job in jobs if job.get("conclusion") in ("failure", "timed_out")] or jobs[:1]
    excerpts = []
    async with httpx.AsyncClient(timeout=15, follow_redirects=True) as client:
        for job in selected[:3]:
            try:
                async with client.stream(
                    "GET",
                    f"https://api.github.com/repos/{settings.github_repository}/actions/jobs/{job['id']}/logs",
                    headers={"Authorization": "Bearer " + settings.github_token},
                ) as response:
                    response.raise_for_status()
                    raw = bytearray()
                    async for chunk in response.aiter_bytes():
                        raw.extend(chunk[: max(0, 40000 - len(raw))])
                        if len(raw) >= 40000:
                            break
                excerpts.append({"job": job["name"], "text": raw.decode(errors="replace"), "max_bytes": 40000})
            except httpx.HTTPError as error:
                excerpts.append({"job": job["name"], "unavailable": type(error).__name__})
    return wrap("GitHub Actions console logs", {"jobs": jobs, "console_excerpts": excerpts})


@mcp.tool()
async def get_commit_diff(before: str, after: str) -> dict:
    """Retrieve a bounded GitHub commit comparison for the configured repository."""
    import re

    if not all(re.fullmatch(r"[a-zA-Z0-9._-]{1,80}", x) for x in (before, after)):
        raise ValueError("Invalid commit reference")
    return wrap("GitHub comparison", await github(f"/compare/{before}...{after}"))


if __name__ == "__main__":
    mcp.run(transport="stdio")
