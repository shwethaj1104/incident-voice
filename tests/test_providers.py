from contextlib import asynccontextmanager
import pytest
from apps.api import providers
from apps.shared.config import settings


@pytest.mark.asyncio
async def test_free_mode_refuses_paid_model(monkeypatch):
    monkeypatch.setattr(settings, "openrouter_api_key", "test-not-a-real-key")
    monkeypatch.setattr(settings, "openrouter_model", "paid/model")
    with pytest.raises(RuntimeError, match="Paid fallback"):
        await providers.free_turn([], [])


@pytest.mark.asyncio
async def test_no_key_does_not_fake_analysis(monkeypatch):
    monkeypatch.setattr(settings, "openrouter_api_key", "")
    with pytest.raises(RuntimeError, match="OPENROUTER_API_KEY"):
        await providers.free_turn([], [])


@pytest.mark.asyncio
async def test_free_request_enforces_zero_pricing(monkeypatch):
    import httpx

    original = httpx.AsyncClient
    captured = {}

    def handler(request):
        import json

        captured.update(json.loads(request.content))
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"role": "assistant", "content": "Evidence missing"}}],
                "usage": {"total_tokens": 3},
            },
        )

    @asynccontextmanager
    async def client(**kwargs):
        async with original(transport=httpx.MockTransport(handler)) as c:
            yield c

    monkeypatch.setattr(settings, "openrouter_api_key", "test-not-a-real-key")
    monkeypatch.setattr(settings, "openrouter_model", "test/model:free")
    monkeypatch.setattr(providers.httpx, "AsyncClient", client)
    result, usage = await providers.free_turn([], [])
    assert result["content"] == "Evidence missing"
    assert captured["provider"]["max_price"] == {"prompt": 0, "completion": 0}
    assert captured["provider"]["require_parameters"] is True
    assert usage["total_tokens"] == 3
