"""Create explicitly requested sample drafts through the real API; never fake telemetry."""

import asyncio
import httpx


async def main():
    async with httpx.AsyncClient() as c:
        for metal, purity, product, weight, quantity in [
            ("gold", "24K", "bar", 10, 2),
            ("silver", "999", "coin", 25, 4),
            ("gold", "22K", "coin", 5, 1),
            ("silver", "925", "bar", 100, 2),
        ]:
            r = await c.post(
                "http://127.0.0.1:8001/api/drafts",
                json={"metal": metal, "purity": purity, "product": product, "weight": weight, "quantity": quantity},
            )
            r.raise_for_status()
    print("Added four illustrative drafts via the API.")


asyncio.run(main())
