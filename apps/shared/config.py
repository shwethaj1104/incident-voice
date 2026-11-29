from pathlib import Path
from typing import Literal
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")
    ai_mode: Literal["free", "openai"] = "free"
    mongodb_uri: str = "mongodb://127.0.0.1:27017"
    incident_db_name: str = "incident_voice"
    pulse_db_name: str = "pulse_metals"
    openrouter_api_key: str = ""
    openrouter_model: str = "nvidia/nemotron-3-ultra:free"
    openai_api_key: str = ""
    openai_realtime_model: str = "gpt-realtime-2.1-mini"
    internal_token: str = "local-development-only"
    github_token: str = ""
    github_repository: str = "shwethaj1104/incident-voice"
    github_workflow: str = "ci.yml"
    prometheus_url: str = "http://127.0.0.1:9090"
    pulse_url: str = "http://127.0.0.1:8001"
    upstream_url: str = "http://127.0.0.1:8002"
    pulse_log_path: str = "runtime/logs/pulse.jsonl"
    whisper_model: str = "tiny.en"
    kokoro_model_path: str = "runtime/models/kokoro-v1.0.onnx"
    kokoro_voices_path: str = "runtime/models/voices-v1.0.bin"


settings = Settings()
