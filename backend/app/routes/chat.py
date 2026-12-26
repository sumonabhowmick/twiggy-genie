"""Genie chat endpoints. Streaming uses Server-Sent Events over a POST response (fetch streaming)."""
import asyncio
import json
import uuid

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agents import runtime
from app.database import get_db, session_scope
from app.models import ChatMessage, Conversation, User
from app.models.common import utcnow
from app.routes.deps import bearer, current_user
from app.schemas.chat import ChatRequest
from app.security.rate_limit import limiter
from app.services import auth_service, preference_service
from app.services.errors import TwiggyError

router = APIRouter(tags=["chat"])

UI_EVENTS = {"tool_start", "tool_result", "confirmation_required", "order_placed", "order_status", "error"}


def _own_conversation(db: Session, user: User, conversation_id: uuid.UUID | None, first_message: str) -> Conversation:
    """Return the user's conversation, or create one. Another user's id behaves like a missing id."""
    if conversation_id:
        conversation = db.scalar(select(Conversation).where(Conversation.id == conversation_id,
                                                            Conversation.user_id == user.id))
        if conversation is None:
            raise TwiggyError("CONVERSATION_NOT_FOUND", "Conversation not found.")
        return conversation
    conversation = Conversation(user_id=user.id, title=(first_message.strip() or "New chat")[:60])
    db.add(conversation)
    db.commit()
    return conversation


async def _turn_events(body: ChatRequest, user: User, token: str, db: Session):
    if not runtime.is_ready():
        raise TwiggyError("LLM_UNAVAILABLE", "Genie is not configured (missing OPENAI_API_KEY).")
    if not body.message.strip() and not body.action:
        raise TwiggyError("VALIDATION_ERROR", "Send a message or an action.")
    conversation = _own_conversation(db, user, body.conversation_id, body.message)
    profile = auth_service.profile_view(user)
    preferences = await asyncio.to_thread(_preferences, user.id)
    user_text = body.message.strip() or ("✅ Confirm order" if body.action == "confirm" else "✖ Don't place it")
    db.add(ChatMessage(conversation_id=conversation.id, role="user", content=user_text))
    db.commit()

    async def stream():
        trace, final = [], {}
        async for event in runtime.run_turn(token=token, user_id=user.id, profile=profile, preferences=preferences,
                                            conversation_id=str(conversation.id), message=body.message.strip(),
                                            action=body.action, confirmation_id=None):
            if event["type"] in UI_EVENTS:
                trace.append(event)
            if event["type"] == "done":
                final = event
            yield event
        await asyncio.to_thread(_save_assistant, conversation.id, final, trace)

    return conversation, stream()


def _preferences(user_id: uuid.UUID) -> dict:
    with session_scope() as db:
        return preference_service.preferences(db, db.get(User, user_id))


def _save_assistant(conversation_id: uuid.UUID, final: dict, trace: list) -> None:
    with session_scope() as db:
        db.add(ChatMessage(conversation_id=conversation_id, role="assistant", content=final.get("final_text", ""),
                           meta={"trace": trace, "usage": final.get("usage"), "latency_ms": final.get("latency_ms")}))
        conversation = db.get(Conversation, conversation_id)
        if conversation is not None:
            conversation.updated_at = utcnow()  # bump for "recent chats" ordering
        db.commit()


@router.post("/api/chat/stream", dependencies=[Depends(limiter("chat", 30))])
async def chat_stream(body: ChatRequest, user: User = Depends(current_user), db: Session = Depends(get_db),
                      credentials: HTTPAuthorizationCredentials = Depends(bearer)):
    _, events = await _turn_events(body, user, credentials.credentials, db)

    async def sse():
        async for event in events:
            yield f"event: {event['type']}\ndata: {json.dumps(event, default=str)}\n\n"

    return StreamingResponse(sse(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.post("/api/chat", dependencies=[Depends(limiter("chat", 30))])
async def chat(body: ChatRequest, user: User = Depends(current_user), db: Session = Depends(get_db),
               credentials: HTTPAuthorizationCredentials = Depends(bearer)):
    """Non-streaming variant: returns the full event list (used by the eval script)."""
    conversation, events = await _turn_events(body, user, credentials.credentials, db)
    collected = [event async for event in events if event["type"] != "token"]
    done = next((e for e in collected if e["type"] == "done"), {})
    return {"conversation_id": str(conversation.id), "reply": done.get("final_text", ""), "events": collected,
            "pending_confirmation": done.get("pending_confirmation"), "usage": done.get("usage"),
            "tool_calls": done.get("tool_calls", 0), "latency_ms": done.get("latency_ms")}


@router.get("/api/conversations")
def list_conversations(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Conversation).where(Conversation.user_id == user.id)
                      .order_by(Conversation.updated_at.desc()).limit(50)).all()
    return {"conversations": [{"id": str(c.id), "title": c.title, "updated_at": c.updated_at.isoformat()}
                              for c in rows]}


@router.delete("/api/conversations/{conversation_id}")
async def delete_conversation(conversation_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Delete one chat: its transcript and the agent's saved state. Orders, carts and the profile are untouched."""
    conversation = _own_conversation(db, user, conversation_id, "")
    db.delete(conversation)  # chat_messages cascade
    db.commit()
    await runtime.delete_thread(str(conversation_id))
    return {"ok": True}


@router.get("/api/conversations/{conversation_id}")
def get_conversation(conversation_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    conversation = _own_conversation(db, user, conversation_id, "")
    return {"id": str(conversation.id), "title": conversation.title,
            "messages": [{"role": m.role, "content": m.content, "meta": m.meta, "created_at": m.created_at.isoformat()}
                         for m in conversation.messages]}
