import asyncio
import json
import httpx
from datetime import datetime, timezone, timedelta
from fastapi import HTTPException
from apps.api.providers import mcp_session, schema_tools, decode_result, free_turn, openai_text_turn, SYSTEM
from apps.shared.config import settings
from apps.shared.contracts import RecoveryInput
from apps.shared.store import incident_db as db, event, now, uid


class TurnCancelled(Exception):
    pass


async def require_investigation(iid):
    row = await db.investigations.find_one({"id": iid}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Investigation not found")
    return row


async def tool_call(iid, name, arguments, session):
    await require_investigation(iid)
    if name == "propose_recovery":
        body = RecoveryInput.model_validate(arguments)
        found = await db.evidence.count_documents(
            {
                "investigation_id": iid,
                "id": {"$in": body.evidence_ids},
                "available": True,
                "tool": {
                    "$in": [
                        "query_logs",
                        "get_metrics",
                        "get_service_health",
                        "list_releases",
                        "get_job_logs",
                        "get_pipeline_run",
                    ]
                },
            }
        )
        if found != len(set(body.evidence_ids)):
            raise ValueError("Recovery must reference fetched operational evidence from this investigation")
        if await db.jobs.find_one({"investigation_id": iid, "cancelled": True}):
            raise ValueError("Cancelled investigation turn cannot propose an action")
        await db.proposals.update_many(
            {"investigation_id": iid, "status": "pending"}, {"$set": {"status": "superseded"}}
        )
        async with httpx.AsyncClient(timeout=4) as client:
            context = await client.get(
                settings.pulse_url + "/internal/revision", headers={"X-Internal-Token": settings.internal_token}
            )
            context.raise_for_status()
            scenario_revision = context.json()["revision"]
        row = {
            "id": uid(),
            "investigation_id": iid,
            "scenario_revision": scenario_revision,
            **body.model_dump(),
            "status": "pending",
            "created_at": now(),
            "expires_at": (datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat(),
        }
        await db.proposals.insert_one(row.copy())
        await event(iid, "proposal", row)
        return {"proposal_id": row["id"], "status": "pending_ui_approval", "action": body.action}
    listed = await session.list_tools()
    if name not in {x.name for x in listed.tools}:
        raise ValueError("Tool is not allowlisted")
    await event(iid, "tool_started", {"name": name})
    try:
        result = decode_result(await session.call_tool(name, arguments))
        evidence_id = result.get("evidence_id", uid())
        row = {
            "id": evidence_id,
            "investigation_id": iid,
            "tool": name,
            "available": not (isinstance(result.get("data"), dict) and result["data"].get("available") is False),
            "created_at": now(),
            "result": result,
        }
    except Exception as exc:
        row = {
            "id": uid(),
            "investigation_id": iid,
            "tool": name,
            "available": False,
            "created_at": now(),
            "result": {"error": str(exc)[:700]},
        }
    await db.evidence.insert_one(row.copy())
    await event(iid, "evidence", row)
    return {"evidence_id": row["id"], "available": row["available"], **row["result"]}


async def run_job(job):
    iid = job["investigation_id"]
    await event(iid, "state", {"state": "thinking"})
    try:
        previous = await db.messages.find({"investigation_id": iid}, {"_id": 0}).sort("created_at", 1).to_list(100)
        messages = [{"role": "system", "content": SYSTEM}] + [
            {"role": x["role"], "content": x["text"]} for x in previous[-20:]
        ]
        async with mcp_session() as session:
            tools = await schema_tools(session)
            for _ in range(10):
                current = await db.jobs.find_one({"_id": job["_id"]})
                if current.get("cancelled"):
                    raise TurnCancelled()
                turn = free_turn if settings.ai_mode == "free" else openai_text_turn
                message, usage = await turn(messages, tools)
                await event(iid, "usage", {"provider": settings.ai_mode, "usage": usage})
                current = await db.jobs.find_one({"_id": job["_id"]})
                if current.get("cancelled"):
                    raise TurnCancelled()
                messages.append(message)
                calls = message.get("tool_calls", [])
                if not calls:
                    text = message.get("content") or "No answer returned. Please retry."
                    await db.messages.insert_one(
                        {"investigation_id": iid, "role": "assistant", "text": text, "created_at": now()}
                    )
                    await event(iid, "message", {"role": "assistant", "text": text})
                    break
                for call in calls:
                    try:
                        data = await tool_call(
                            iid, call["function"]["name"], json.loads(call["function"]["arguments"]), session
                        )
                    except Exception as exc:
                        data = {"error": str(exc)[:500]}
                    messages.append({"role": "tool", "tool_call_id": call["id"], "content": json.dumps(data)})
            else:
                raise RuntimeError("Investigation tool limit reached. Narrow the question and retry.")
        await db.jobs.update_one({"_id": job["_id"]}, {"$set": {"status": "complete"}})
        await event(iid, "state", {"state": "idle"})
    except asyncio.CancelledError:
        raise
    except TurnCancelled:
        await db.jobs.update_one({"_id": job["_id"]}, {"$set": {"status": "cancelled"}})
        await event(iid, "state", {"state": "idle"})
    except Exception as exc:
        await db.jobs.update_one({"_id": job["_id"]}, {"$set": {"status": "failed", "error": str(exc)[:700]}})
        await event(iid, "error", {"message": str(exc)[:700]})


async def worker():
    # A single local worker resumes queued jobs; interrupted processing is surfaced for explicit retry.
    await db.jobs.update_many(
        {"status": {"$in": ["running", "preparing"]}},
        {"$set": {"status": "failed", "error": "Backend restarted; retry investigation."}},
    )
    while True:
        job = await db.jobs.find_one_and_update(
            {"status": "queued", "cancelled": False}, {"$set": {"status": "running"}}, return_document=True
        )
        if job:
            try:
                async with asyncio.timeout(240):
                    await run_job(job)
            except TimeoutError:
                await db.jobs.update_one(
                    {"_id": job["_id"]}, {"$set": {"status": "failed", "error": "Investigation exceeded four minutes."}}
                )
                await event(
                    job["investigation_id"],
                    "error",
                    {"message": "Investigation exceeded four minutes. Retry with a narrower question."},
                )
        else:
            await asyncio.sleep(0.4)
