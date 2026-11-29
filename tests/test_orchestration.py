import asyncio
import json
from unittest.mock import patch
import httpx
from pymongo import AsyncMongoClient
from apps.api import investigation as engine
from apps.shared import store


def test_scripted_model_uses_real_mcp_evidence_before_proposing(lab, monkeypatch):
    monkeypatch.setattr(engine.settings, "ai_mode", "free")
    monkeypatch.setenv("PULSE_URL", lab["pulse"])
    monkeypatch.setenv("PULSE_LOG_PATH", "runtime/logs/test-pulse.jsonl")
    monkeypatch.setattr(engine.settings, "pulse_url", lab["pulse"])
    monkeypatch.setattr(engine.settings, "internal_token", "integration-only-token")
    with httpx.Client(base_url=lab["pulse"]) as c:
        c.put("/api/lab/controls", json={"database_failure": True, "traffic": "off"}).raise_for_status()
        assert c.get("/api/drafts").status_code == 503

    async def run():
        client = AsyncMongoClient(engine.settings.mongodb_uri)
        db = client["incident_voice_model_test"]
        await client.drop_database(db.name)
        iid = store.uid()
        await db.investigations.insert_one({"id": iid, "title": "test"})
        await db.messages.insert_one(
            {"investigation_id": iid, "role": "user", "text": "Why are drafts failing?", "created_at": store.now()}
        )
        await db.jobs.insert_one({"investigation_id": iid, "status": "running", "cancelled": False})
        job = await db.jobs.find_one({"investigation_id": iid})
        count = 0

        async def scripted(messages, tools):
            nonlocal count
            count += 1
            if count == 1:
                call = {"name": "query_logs", "arguments": "{}"}
            elif count == 2:
                result = json.loads(messages[-1]["content"])
                assert result["available"] is True
                assert "Database connection unavailable" in str(result)
                call = {
                    "name": "propose_recovery",
                    "arguments": json.dumps(
                        {"action": "restore_service_behavior", "evidence_ids": [result["evidence_id"]]}
                    ),
                }
            else:
                return {
                    "role": "assistant",
                    "content": "Request logs show database connection failures. Recovery is awaiting UI approval.",
                }, {}
            return {
                "role": "assistant",
                "content": None,
                "tool_calls": [{"id": str(count), "type": "function", "function": call}],
            }, {}

        try:
            with (
                patch.object(engine, "db", db),
                patch.object(store, "incident_db", db),
                patch.object(engine, "free_turn", scripted),
            ):
                await engine.run_job(job)
            assert (await db.jobs.find_one({"_id": job["_id"]}))["status"] == "complete"
            assert await db.evidence.count_documents({"investigation_id": iid}) == 1
            assert (await db.proposals.find_one({"investigation_id": iid}))["status"] == "pending"
        finally:
            await client.drop_database(db.name)
            await client.close()

    asyncio.run(run())
    httpx.post(lab["pulse"] + "/api/lab/reset").raise_for_status()
