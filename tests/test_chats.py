"""Saved chats: /chat and /conversations (backend/chats.py), with Claude stubbed."""
from datetime import timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy import select, update

from backend import ai
from backend.db import Analysis, Conversation, Detection, Message, SessionLocal, purge_old_conversations, utcnow
from helpers import count_rows, headers_for, make_analysis, new_client_id


def chat(client, client_id, message="hi", **extra):
    return client.post("/chat", json={"message": message, **extra}, headers=headers_for(client_id))


def seed_conversation(client_id, n_messages, title="seeded"):
    """A conversation with n alternating user/assistant messages, inserted directly."""
    with SessionLocal() as session:
        conv = Conversation(client_id=client_id, title=title)
        session.add(conv)
        session.flush()
        for i in range(n_messages):
            session.add(Message(conversation_id=conv.id, role="user" if i % 2 == 0 else "assistant", content=f"m{i}"))
        session.commit()
        return conv.id


# ---- the normal flow ----------------------------------------------------------------------------

def test_new_chat_and_follow_up_are_stored_in_order(chat_client):
    client_id = new_client_id()
    analysis_id = make_analysis(client_id)
    first = chat(chat_client, client_id, "Where are the defects?", analysis_id=analysis_id)
    assert first.status_code == 200
    conversation_id = first.json()["conversation_id"]
    assert chat(chat_client, client_id, "And the second one?", conversation_id=conversation_id).status_code == 200

    stored = chat_client.get(f"/conversations/{conversation_id}", headers=headers_for(client_id)).json()
    assert [m["role"] for m in stored["messages"]] == ["user", "assistant", "user", "assistant"]
    assert stored["messages"][0]["content"] == "Where are the defects?"
    assert stored["analysis"]["count"] == 3


def test_follow_up_sends_the_history_to_claude(chat_client, claude):
    client_id = new_client_id()
    conversation_id = chat(chat_client, client_id, "first question").json()["conversation_id"]
    chat(chat_client, client_id, "second question", conversation_id=conversation_id)
    sent = claude.calls[1]["messages"]
    assert [m["role"] for m in sent] == ["user", "assistant", "user"]
    assert sent[0]["content"] == "first question" and sent[-1]["content"] == "second question"


def test_claude_gets_the_detections_from_the_stored_analysis(chat_client, claude):
    client_id = new_client_id()
    analysis_id = make_analysis(client_id)
    chat(chat_client, client_id, "hi", analysis_id=analysis_id)
    system = claude.calls[0]["system"]
    assert "crazing, confidence 0.32, box (53,253)-(294,402)" in system
    assert "inclusion, confidence 0.08" in system


def test_a_chat_without_an_image_says_so_to_claude(chat_client, claude):
    chat(chat_client, new_client_id(), "hi")
    assert "No image is attached." in claude.calls[0]["system"]


def test_title_is_the_first_40_characters_of_the_first_message(chat_client):
    client_id = new_client_id()
    short = chat(chat_client, client_id, "How many defects?").json()
    long = chat(chat_client, client_id, "word " * 40).json()
    assert short["title"] == "How many defects?"
    assert len(long["title"]) <= 40 and long["title"].endswith("…")


def test_list_shows_own_chats_newest_activity_first(chat_client):
    client_id = new_client_id()
    older = chat(chat_client, client_id, "older").json()["conversation_id"]
    newer = chat(chat_client, client_id, "newer").json()["conversation_id"]
    assert [c["id"] for c in chat_client.get("/conversations", headers=headers_for(client_id)).json()] == [newer, older]
    chat(chat_client, client_id, "again", conversation_id=older)  # continuing the older chat moves it up
    assert chat_client.get("/conversations", headers=headers_for(client_id)).json()[0]["id"] == older


# ---- privacy: one browser id never sees another's data --------------------------------------------

@pytest.fixture
def owner_chat(chat_client):
    owner = new_client_id()
    analysis_id = make_analysis(owner)
    conversation_id = chat(chat_client, owner, "private question", analysis_id=analysis_id).json()["conversation_id"]
    return {"owner": owner, "conversation_id": conversation_id, "analysis_id": analysis_id}


@pytest.mark.parametrize(
    "action",
    ["read", "continue", "reuse_analysis", "rename", "delete"],
)
def test_another_browser_cannot_touch_my_chat(chat_client, owner_chat, action):
    other = headers_for(new_client_id())
    cid, aid = owner_chat["conversation_id"], owner_chat["analysis_id"]
    response = {
        "read": lambda: chat_client.get(f"/conversations/{cid}", headers=other),
        "continue": lambda: chat_client.post("/chat", json={"message": "hi", "conversation_id": cid}, headers=other),
        "reuse_analysis": lambda: chat_client.post("/chat", json={"message": "hi", "analysis_id": aid}, headers=other),
        "rename": lambda: chat_client.patch(f"/conversations/{cid}", json={"title": "hacked"}, headers=other),
        "delete": lambda: chat_client.delete(f"/conversations/{cid}", headers=other),
    }[action]()
    assert response.status_code == 404


def test_the_attacks_changed_nothing_and_the_list_is_private(chat_client, owner_chat):
    other = headers_for(new_client_id())
    assert chat_client.get("/conversations", headers=other).json() == []
    chat_client.delete(f"/conversations/{owner_chat['conversation_id']}", headers=other)
    stored = chat_client.get(f"/conversations/{owner_chat['conversation_id']}", headers=headers_for(owner_chat["owner"])).json()
    assert len(stored["messages"]) == 2


def test_missing_or_malformed_ids_are_rejected(chat_client):
    assert chat_client.get("/conversations").status_code == 422  # header missing
    assert chat_client.get("/conversations", headers={"X-Client-Id": "nope"}).status_code == 400
    assert chat_client.get("/conversations/abc", headers=headers_for(new_client_id())).status_code == 422


# ---- failures and limits ----------------------------------------------------------------------------

def test_a_failed_claude_call_saves_nothing(chat_client, monkeypatch):
    client_id = new_client_id()
    existing = chat(chat_client, client_id, "first").json()["conversation_id"]
    before = (count_rows(Conversation), count_rows(Message))

    def fails(system, messages, max_tokens, cut_note=""):
        raise HTTPException(502, "Claude is down")

    monkeypatch.setattr(ai, "ask_claude", fails)
    assert chat(chat_client, client_id, "new chat").status_code == 502
    assert chat(chat_client, client_id, "follow-up", conversation_id=existing).status_code == 502
    assert (count_rows(Conversation), count_rows(Message)) == before


def test_claude_gets_at_most_the_latest_20_messages_but_all_are_stored(chat_client, claude):
    client_id = new_client_id()
    conversation_id = seed_conversation(client_id, 30)
    chat(chat_client, client_id, "latest", conversation_id=conversation_id)
    sent = claude.calls[-1]["messages"]
    assert len(sent) <= 21
    assert sent[0]["role"] == "user" and sent[-1] == {"role": "user", "content": "latest"}
    assert len(chat_client.get(f"/conversations/{conversation_id}", headers=headers_for(client_id)).json()["messages"]) == 32


def test_a_conversation_of_200_messages_is_full(chat_client):
    client_id = new_client_id()
    conversation_id = seed_conversation(client_id, 200)
    assert chat(chat_client, client_id, "one more", conversation_id=conversation_id).status_code == 409


@pytest.mark.parametrize("message", ["   ", "", "x" * 2001])
def test_bad_messages_are_rejected(chat_client, message):
    assert chat(chat_client, new_client_id(), message).status_code == 422


# ---- rename, delete, retention ----------------------------------------------------------------------

def test_rename(chat_client):
    client_id = new_client_id()
    conversation_id = chat(chat_client, client_id).json()["conversation_id"]
    renamed = chat_client.patch(f"/conversations/{conversation_id}", json={"title": "My chat"}, headers=headers_for(client_id))
    assert renamed.json()["title"] == "My chat"
    assert chat_client.patch(f"/conversations/{conversation_id}", json={"title": "  "}, headers=headers_for(client_id)).status_code == 422


def test_delete_removes_the_messages_but_keeps_the_analysis(chat_client):
    client_id = new_client_id()
    analysis_id = make_analysis(client_id)
    conversation_id = chat(chat_client, client_id, "hi", analysis_id=analysis_id).json()["conversation_id"]
    assert count_rows(Message) == 2
    assert chat_client.delete(f"/conversations/{conversation_id}", headers=headers_for(client_id)).status_code == 204
    assert count_rows(Message) == 0
    assert count_rows(Analysis) == 1 and count_rows(Detection) == 3  # kept for analytics: it contains no text
    assert chat_client.get(f"/conversations/{conversation_id}", headers=headers_for(client_id)).status_code == 404


def test_retention_purge_removes_only_old_chats(chat_client):
    client_id = new_client_id()
    old_id = seed_conversation(client_id, 4, "old")
    recent_id = seed_conversation(client_id, 2, "recent")
    analysis_id = make_analysis(client_id)
    with SessionLocal() as session:
        session.execute(update(Conversation).where(Conversation.id == old_id).values(updated_at=utcnow() - timedelta(days=100)))
        session.commit()
        removed = purge_old_conversations(session)
        remaining = {c.id for c in session.scalars(select(Conversation))}
    assert removed == 1 and remaining == {recent_id}
    assert count_rows(Message, conversation_id=old_id) == 0
    assert count_rows(Analysis, id=analysis_id) == 1


def test_cors_allows_the_frontend_to_delete_and_to_send_the_id_header(api):
    preflight = api.options(
        "/conversations/x",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "DELETE",
            "Access-Control-Request-Headers": "x-client-id",
        },
    )
    assert preflight.status_code == 200
    assert "DELETE" in preflight.headers["access-control-allow-methods"]


def test_list_carries_a_slim_detection_list_for_the_sidebar(chat_client):
    client_id = new_client_id()
    analysis_id = make_analysis(client_id, [("crazing", 0.32, (10, 10, 50, 50)), ("scratches", 0.7, (0, 0, 20, 90))])
    with_image = chat(chat_client, client_id, "about an image", analysis_id=analysis_id).json()["conversation_id"]
    without = chat(chat_client, client_id, "no image").json()["conversation_id"]
    items = {c["id"]: c for c in chat_client.get("/conversations", headers=headers_for(client_id)).json()}
    assert sorted((d["class"], d["confidence"]) for d in items[with_image]["detections"]) == [("crazing", 0.32), ("scratches", 0.7)]
    assert all(set(d) == {"class", "confidence"} for d in items[with_image]["detections"])  # no boxes in the list
    assert items[without]["detections"] == [] and items[without]["has_image"] is False
