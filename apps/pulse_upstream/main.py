from apps.shared.security import protect
import asyncio
from fastapi import FastAPI, Query

app = FastAPI(title="Pulse product validation", version="0.1.0")


@app.get("/health")
async def health():
    return {"service": "product-validation", "status": "healthy"}


@app.get("/validate")
async def validate(delay: int = Query(0, ge=0, le=5)):
    await asyncio.sleep(delay)
    return {"valid": True, "catalog": "illustrative-metals"}


protect(app)
