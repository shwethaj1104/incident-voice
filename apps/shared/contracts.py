from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator


class DraftInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    metal: Literal["gold", "silver"]
    product: Literal["bar", "coin"]
    purity: Literal["22K", "24K", "925", "999"]
    weight: int = Field(ge=1, le=100, strict=True)
    quantity: int = Field(ge=1, le=1000, strict=True)

    @model_validator(mode="after")
    def valid_purity(self):
        allowed = ("22K", "24K") if self.metal == "gold" else ("925", "999")
        if self.purity not in allowed:
            raise ValueError("Purity does not match the selected metal")
        return self


class DraftUpdate(DraftInput):
    version: int = Field(ge=1, strict=True)


class Faults(BaseModel):
    model_config = ConfigDict(extra="forbid")
    delay_ms: int = Field(default=0, ge=0, le=5000)
    timeout: bool = False
    error_rate: int = Field(default=0, ge=0, le=100)
    database_failure: bool = False
    traffic: Literal["off", "low", "medium", "high"] = "low"
    release: Literal["v1.0.0", "v1.1.0-faulty"] = "v1.0.0"


class Message(BaseModel):
    text: str = Field(min_length=1, max_length=4000)


class RecoveryInput(BaseModel):
    action: Literal["restore_service_behavior", "activate_previous_release"]
    evidence_ids: list[str] = Field(min_length=1, max_length=12)
