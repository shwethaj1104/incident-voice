import time
import httpx
import pytest

SAMPLE = {"metal": "gold", "product": "bar", "purity": "24K", "weight": 10, "quantity": 2}


def test_crud_calculates_and_rejects_stale_edits(pulse):
    created = pulse.post("/api/drafts", json=SAMPLE)
    assert created.status_code == 201
    row = created.json()
    assert row["total_weight"] == 20
    url = "/api/drafts/" + row["id"]
    assert pulse.get(url).json()["weight"] == 10
    updated = pulse.patch(url, json={**SAMPLE, "quantity": 3, "version": 1})
    assert updated.json()["total_weight"] == 30
    assert updated.json()["version"] == 2
    assert pulse.patch(url, json={**SAMPLE, "version": 1}).status_code == 409
    assert pulse.delete(url, params={"version": 1}).status_code == 409
    assert pulse.delete(url, params={"version": 2}).status_code == 204
    assert pulse.get(url).status_code == 404


@pytest.mark.parametrize(
    "config,method,status,error",
    [
        ({"database_failure": True}, "GET", 503, "Database connection"),
        ({"timeout": True}, "GET", 504, "timeout"),
        ({"error_rate": 100}, "GET", 500, "Injected application"),
        ({"release": "v1.1.0-faulty"}, "POST", 500, "validator regression"),
    ],
)
def test_actual_faults_and_operational_evidence(pulse, config, method, status, error):
    pulse.put("/api/lab/controls", json={**config, "traffic": "off"}).raise_for_status()
    response = pulse.request(method, "/api/drafts", **({"json": SAMPLE} if method == "POST" else {}))
    assert response.status_code == status
    rid = response.headers["x-request-id"]
    log = next(r for r in pulse.get("/api/lab/activity").json() if r["id"] == rid)
    assert log["status"] == status
    assert error.lower() in log["error"].lower()
    metrics = pulse.get("/metrics").text
    assert "pulse_requests_total" in metrics
    pulse.post("/api/lab/reset").raise_for_status()
    assert pulse.get("/api/drafts").status_code == 200


def test_delay_is_measured(pulse):
    pulse.put("/api/lab/controls", json={"delay_ms": 250, "traffic": "off"}).raise_for_status()
    start = time.monotonic()
    response = pulse.get("/api/drafts")
    elapsed = time.monotonic() - start
    assert response.status_code == 200 and elapsed >= 0.25
    row = next(r for r in pulse.get("/api/lab/activity").json() if r["id"] == response.headers["x-request-id"])
    assert row["duration_ms"] >= 250


def test_origin_and_internal_recovery_protection(pulse):
    assert pulse.post("/api/lab/reset", headers={"Origin": "https://evil.example"}).status_code == 403
    assert pulse.post("/internal/recover/restore_service_behavior").status_code == 403


def test_recovery_requires_evidence_and_is_idempotent(pulse, lab):
    with httpx.Client(base_url=lab["incident"], timeout=30) as c:
        iid = c.post("/api/investigations").json()["id"]
        bad = c.post(
            f"/api/investigations/{iid}/proposals",
            json={"action": "restore_service_behavior", "evidence_ids": ["invented"]},
        )
        assert bad.status_code in (400, 422)
        pulse.put("/api/lab/controls", json={"database_failure": True, "traffic": "off"}).raise_for_status()
        assert pulse.post("/api/drafts", json=SAMPLE).status_code == 503
        evidence = c.post(f"/api/investigations/{iid}/inspect").json()
        assert evidence["available"] is True
        text = str(evidence)
        assert "Database connection unavailable" in text
        assert "operator_state" not in text and "database_failure" not in text
        proposal = c.post(
            f"/api/investigations/{iid}/proposals",
            json={"action": "restore_service_behavior", "evidence_ids": [evidence["evidence_id"]]},
        ).json()
        path = f"/api/investigations/{iid}/proposals/{proposal['proposal_id']}/approve"
        result = c.post(path)
        assert result.status_code == 200, result.text
        assert result.json()["outcome"] == "recovered"
        assert all(result.json()["business_checks"].values())
        assert c.post(path).status_code == 409
        events = c.get(f"/api/investigations/{iid}/replay").json()
        assert [e["seq"] for e in events] == sorted(set(e["seq"] for e in events))
        assert any(e["kind"] == "recovery" for e in events)
        assert pulse.get("/api/drafts").status_code == 200


def test_provider_failure_is_persisted_without_fake_answer(lab):
    with httpx.Client(base_url=lab["incident"], timeout=10) as c:
        iid = c.post("/api/investigations").json()["id"]
        assert (
            c.post(f"/api/investigations/{iid}/messages", json={"text": "Why are drafts failing?"}).status_code == 202
        )
        for _ in range(50):
            detail = c.get(f"/api/investigations/{iid}").json()
            if detail.get("job", {}).get("status") == "failed":
                break
            time.sleep(0.15)
        assert "OPENROUTER_API_KEY" in detail["job"]["error"]
        assert not any(m["role"] == "assistant" for m in detail["messages"])


def test_changed_scenario_rejects_old_approval(pulse, lab):
    with httpx.Client(base_url=lab["incident"], timeout=30) as c:
        iid = c.post("/api/investigations").json()["id"]
        evidence = c.post(f"/api/investigations/{iid}/inspect").json()
        proposal = c.post(
            f"/api/investigations/{iid}/proposals",
            json={"action": "restore_service_behavior", "evidence_ids": [evidence["evidence_id"]]},
        ).json()
        pulse.put("/api/lab/controls", json={"delay_ms": 100, "traffic": "off"}).raise_for_status()
        result = c.post(f"/api/investigations/{iid}/proposals/{proposal['proposal_id']}/approve")
        assert result.status_code == 409
        assert pulse.get("/api/lab/controls").json()["delay_ms"] == 100
