"""Saved chats: the /chat endpoint and the /conversations endpoints.

There are no logins. The browser makes up a random id once and sends it in the X-Client-Id
header; every query below is limited to that id, so a client only ever sees its own chats.
(This is not real security: anyone who knows an id can read that client's chats. Real
accounts could replace it later.)
"""
import uuid
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from backend import ai
from backend.db import Analysis, Conversation, Message, get_db, iso, purge_if_due, utcnow
from backend import limits
from backend.limits import check_and_record, record_tokens

CONTEXT_MESSAGES = 20  # how many recent messages Claude gets (all are stored and shown)
MAX_MESSAGES = 200  # per conversation, so one chat cannot grow without limit
LIST_LIMIT = 100

router = APIRouter()


# --- who is asking --------------------------------------------------------------------------

def _clean_client_id(value: str) -> str:
    try:
        return str(uuid.UUID(value))
    except ValueError:
        raise HTTPException(400, "Invalid client id.")


def client_id_required(x_client_id: str = Header(description="random id made by the browser")) -> str:
    return _clean_client_id(x_client_id)


def client_id_optional(x_client_id: str | None = Header(default=None)) -> str | None:
    return _clean_client_id(x_client_id) if x_client_id else None


# --- request bodies ---------------------------------------------------------------------------

class ChatIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    message: str = Field(min_length=1, max_length=2000)
    conversation_id: UUID | None = Field(default=None, description="omit to start a new conversation")
    analysis_id: UUID | None = Field(default=None, description="image to ask about (new conversations only)")


class RenameIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=80)


# --- helpers ----------------------------------------------------------------------------------

def make_title(message: str) -> str:
    text = " ".join(message.split())
    return text if len(text) <= 40 else text[:39].rstrip() + "…"


def analysis_out(a: Analysis | None) -> dict | None:
    if a is None:
        return None
    return {
        "id": a.id,
        "width": a.width,
        "height": a.height,
        "conf": a.conf,
        "count": len(a.detections),
        "detections": [
            {"class": d.class_name, "confidence": d.confidence, "box": [d.x1, d.y1, d.x2, d.y2]}
            for d in a.detections
        ],
    }


def get_owned_conversation(db: Session, conversation_id: UUID, client_id: str) -> Conversation:
    conv = db.scalar(
        select(Conversation).where(Conversation.id == str(conversation_id), Conversation.client_id == client_id)
    )
    if conv is None:  # same answer for "does not exist" and "belongs to someone else"
        raise HTTPException(404, "Conversation not found.")
    return conv


def message_out(m: Message) -> dict:
    return {"role": m.role, "content": m.content, "created_at": iso(m.created_at)}


# --- endpoints --------------------------------------------------------------------------------

@router.post("/chat")
def chat(
    body: ChatIn, request: Request, client_id: str = Depends(client_id_required), db: Session = Depends(get_db)
):
    """Send a message. Starts a new conversation unless conversation_id is given.
    Nothing is saved if Claude fails, so a failed question can simply be sent again."""
    event = check_and_record(db, request, client_id, "chat")  # rate limits and the daily budget
    if body.conversation_id:
        conv = get_owned_conversation(db, body.conversation_id, client_id)
        if db.scalar(select(func.count()).select_from(Message).where(Message.conversation_id == conv.id)) >= MAX_MESSAGES:
            raise HTTPException(409, "This conversation is full. Please start a new chat.")
        recent = db.scalars(
            select(Message).where(Message.conversation_id == conv.id).order_by(Message.id.desc()).limit(CONTEXT_MESSAGES)
        ).all()[::-1]
        while recent and recent[0].role != "user":  # trimming may cut a pair in half
            recent.pop(0)
        history = [{"role": m.role, "content": m.content} for m in recent]
        analysis = conv.analysis
    else:
        conv, history, analysis = None, [], None
        saved_chats = db.scalar(select(func.count()).select_from(Conversation).where(Conversation.client_id == client_id))
        if saved_chats >= limits.MAX_CONVERSATIONS_PER_CLIENT:
            raise HTTPException(409, f"You have {saved_chats} saved chats. Please delete one to start a new chat.")
        if body.analysis_id:
            analysis = db.get(Analysis, str(body.analysis_id))
            if analysis is None or analysis.client_id != client_id:
                raise HTTPException(404, "Image analysis not found.")

    image = None
    if analysis is not None:
        image = {"width": analysis.width, "height": analysis.height, "conf": analysis.conf, **analysis_out(analysis)}

    db.commit()  # end the read transaction, so no connection is held while we wait for Claude
    answer = ai.chat(history + [{"role": "user", "content": body.message}], image)
    record_tokens(db, event, ai.MODEL, answer.input_tokens, answer.output_tokens, answer.prompt_version)
    reply = answer.text

    if conv is None:
        conv = Conversation(client_id=client_id, title=make_title(body.message), analysis_id=analysis.id if analysis else None)
        db.add(conv)
        db.flush()
    db.add(Message(conversation_id=conv.id, role="user", content=body.message))
    db.add(Message(conversation_id=conv.id, role="assistant", content=reply))
    conv.updated_at = utcnow()
    db.commit()
    return {"conversation_id": conv.id, "title": conv.title, "reply": reply, "model": ai.MODEL}


@router.get("/conversations")
def list_conversations(client_id: str = Depends(client_id_required), db: Session = Depends(get_db)):
    purge_if_due(db)
    rows = db.scalars(
        select(Conversation)
        .where(Conversation.client_id == client_id)
        .options(selectinload(Conversation.analysis).selectinload(Analysis.detections))  # one query, not one per chat
        .order_by(Conversation.updated_at.desc())
        .limit(LIST_LIMIT)
    ).all()
    return [
        {
            "id": c.id,
            "title": c.title,
            "updated_at": iso(c.updated_at),
            "has_image": c.analysis_id is not None,
            # Just class and confidence, so the sidebar can say "2 detections" at the cut-off the chat uses.
            "detections": [{"class": d.class_name, "confidence": d.confidence} for d in c.analysis.detections]
            if c.analysis
            else [],
        }
        for c in rows
    ]


@router.get("/conversations/{conversation_id}")
def get_conversation(conversation_id: UUID, client_id: str = Depends(client_id_required), db: Session = Depends(get_db)):
    conv = get_owned_conversation(db, conversation_id, client_id)
    return {
        "id": conv.id,
        "title": conv.title,
        "created_at": iso(conv.created_at),
        "updated_at": iso(conv.updated_at),
        "analysis": analysis_out(conv.analysis),
        "messages": [message_out(m) for m in conv.messages],
    }


@router.patch("/conversations/{conversation_id}")
def rename_conversation(
    conversation_id: UUID, body: RenameIn, client_id: str = Depends(client_id_required), db: Session = Depends(get_db)
):
    conv = get_owned_conversation(db, conversation_id, client_id)
    conv.title = body.title
    db.commit()
    return {"id": conv.id, "title": conv.title}


@router.delete("/conversations/{conversation_id}", status_code=204)
def delete_conversation(conversation_id: UUID, client_id: str = Depends(client_id_required), db: Session = Depends(get_db)):
    conv = get_owned_conversation(db, conversation_id, client_id)
    db.delete(conv)  # its messages go with it; the analysis (detections only) is kept for analytics
    db.commit()
    return Response(status_code=204)
