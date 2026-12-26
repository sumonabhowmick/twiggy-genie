import uuid
from typing import Literal

from pydantic import BaseModel, Field


class ChatRequest(BaseModel):
    message: str = Field(default="", max_length=2000)
    conversation_id: uuid.UUID | None = None
    # UI buttons. "confirm" is the trusted approval action (same path as typing "yes").
    action: Literal["confirm", "reject"] | None = None
