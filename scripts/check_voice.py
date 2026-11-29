"""Exercise real local synthesis and transcription, without a paid API call."""

import asyncio
from pathlib import Path
from apps.api.providers import synthesize, transcribe


async def main():
    path = Path("runtime/voice-roundtrip.wav")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(await synthesize("Why can I not save my gold draft? Check the database connection."))
    text = await transcribe(str(path))
    assert "gold" in text.lower() and "database" in text.lower(), text
    print(text)


if __name__ == "__main__":
    asyncio.run(main())
