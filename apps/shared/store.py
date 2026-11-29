from datetime import datetime, timezone
from uuid import uuid4
from pymongo import AsyncMongoClient
from apps.shared.config import settings


def now():
    return datetime.now(timezone.utc).isoformat()


def uid():
    return uuid4().hex


client = AsyncMongoClient(settings.mongodb_uri, serverSelectionTimeoutMS=2500)
incident_db = client[settings.incident_db_name]
pulse_db = client[settings.pulse_db_name]


async def indexes():
    await incident_db.events.create_index([("investigation_id", 1), ("seq", 1)], unique=True)
    await incident_db.evidence.create_index([("investigation_id", 1), ("created_at", -1)])
    await incident_db.jobs.create_index("investigation_id", unique=True)
    await incident_db.proposals.create_index("id", unique=True)
    await pulse_db.drafts.create_index("id", unique=True)


async def event(investigation_id, kind, data):
    counter = await incident_db.counters.find_one_and_update(
        {"_id": investigation_id}, {"$inc": {"seq": 1}}, upsert=True, return_document=True
    )
    row = {"investigation_id": investigation_id, "seq": counter["seq"], "kind": kind, "data": data, "created_at": now()}
    await incident_db.events.insert_one(row)
    row.pop("_id", None)
    return row
