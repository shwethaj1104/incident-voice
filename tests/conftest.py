import os
from pathlib import Path
import subprocess
import sys
import time
import httpx
import pytest
from pymongo import MongoClient


@pytest.fixture(scope="session")
def lab():
    mongo = MongoClient(os.environ.get("MONGODB_URI", "mongodb://127.0.0.1:27017"), serverSelectionTimeoutMS=1000)
    try:
        mongo.admin.command("ping")
    except Exception:
        pytest.skip("Real MongoDB required for integration scenarios")
    names = ("incident_voice_test", "pulse_metals_test")
    for name in names:
        mongo.drop_database(name)
    env = {
        **os.environ,
        "PULSE_URL": "http://127.0.0.1:18001",
        "UPSTREAM_URL": "http://127.0.0.1:18002",
        "INCIDENT_DB_NAME": names[0],
        "PULSE_DB_NAME": names[1],
        "OPENROUTER_API_KEY": "",
        "OPENAI_API_KEY": "",
        "PULSE_LOG_PATH": "runtime/logs/test-pulse.jsonl",
        "AI_MODE": "free",
        "INTERNAL_TOKEN": "integration-only-token",
        "GITHUB_TOKEN": "",
    }
    processes = []
    handles = []
    logdir = Path("runtime/logs")
    logdir.mkdir(parents=True, exist_ok=True)
    try:
        for module, port in [
            ("apps.pulse_upstream.main", 18002),
            ("apps.pulse_api.main", 18001),
            ("apps.api.main", 18000),
        ]:
            handle = (logdir / f"test-{port}.log").open("w")
            handles.append(handle)
            processes.append(
                subprocess.Popen(
                    [sys.executable, "-m", "uvicorn", module + ":app", "--host", "127.0.0.1", "--port", str(port)],
                    env=env,
                    stdout=handle,
                    stderr=handle,
                )
            )
        for port in (18000, 18001, 18002):
            for attempt in range(80):
                try:
                    response = httpx.get(
                        f"http://127.0.0.1:{port}/" + ("api/health" if port == 18000 else "health"), timeout=1
                    )
                    if response.is_success:
                        break
                except httpx.HTTPError:
                    pass
                time.sleep(0.15)
            else:
                pytest.fail(f"Test service {port} did not start; inspect runtime/logs/test-{port}.log")
        yield {"pulse": "http://127.0.0.1:18001", "incident": "http://127.0.0.1:18000", "mongo": mongo}
    finally:
        for process in processes:
            process.terminate()
        for process in processes:
            try:
                process.wait(timeout=8)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
        for handle in handles:
            handle.close()
        for name in names:
            mongo.drop_database(name)
        mongo.close()


@pytest.fixture
def pulse(lab):
    with httpx.Client(base_url=lab["pulse"], timeout=10) as c:
        c.post("/api/lab/reset").raise_for_status()
        c.put("/api/lab/controls", json={"traffic": "off"}).raise_for_status()
        yield c
        c.post("/api/lab/reset")
