"""How backend/ai.py handles Claude's responses and errors. Fake clients only: no network, no cost."""
from types import SimpleNamespace as NS

import anthropic
import httpx2
import pytest
from fastapi import HTTPException

from backend import ai
from backend.db import UsageEvent, SessionLocal
from sqlalchemy import select
from helpers import headers_for, new_client_id

REAL_GET_CLIENT = ai.get_client  # the real function, captured before any test patches it

MESSAGES = [{"role": "user", "content": "hi"}]
SUMMARY_REQUEST = ai.SummarizeRequest(detections=[], conf=0.25, width=416, height=416)


def fake_client(stop_reason="end_turn", text="hello", tokens=(10, 5), cache=(None, None), raises=None):
    """An object shaped like the Anthropic client: client.messages.create(...)."""

    def create(**kwargs):
        if raises is not None:
            raise raises
        content = [NS(type="text", text=text)] if text is not None else []
        usage = NS(input_tokens=tokens[0], output_tokens=tokens[1], cache_creation_input_tokens=cache[0], cache_read_input_tokens=cache[1])
        return NS(content=content, stop_reason=stop_reason, usage=usage)

    return NS(messages=NS(create=create))


@pytest.fixture
def use_claude(monkeypatch, real_ask_claude):
    """use_claude(**fake_client_args): ai.ask_claude runs for real, against a fake client."""

    def install(**kwargs):
        monkeypatch.setattr(ai, "get_client", lambda: fake_client(**kwargs))

    return install


def http_response(status):
    return httpx2.Response(status, request=httpx2.Request("POST", "https://example.test"))


# ---- normal answers, cut-off answers, refusals ------------------------------------------------------

def test_a_normal_answer_and_its_token_counts(use_claude):
    use_claude()
    reply = ai.chat(MESSAGES, None)
    assert reply.text == "hello" and (reply.input_tokens, reply.output_tokens) == (10, 5)


def test_cached_input_tokens_are_added_to_the_input_count(use_claude):
    use_claude(tokens=(10, 5), cache=(100, 1000))
    assert ai.chat(MESSAGES, None).input_tokens == 1110


def test_a_cut_off_chat_answer_gets_a_visible_note(use_claude):
    use_claude(stop_reason="max_tokens", text="A long answer that stops mid-sen")
    text = ai.chat(MESSAGES, None).text
    assert text.startswith("A long answer that stops mid-sen") and "Answer cut off at the length limit" in text


def test_a_cut_off_summary_gets_a_plain_note(use_claude):
    use_claude(stop_reason="max_tokens", text="Two crazing detections, both")
    assert ai.summarize(SUMMARY_REQUEST).text.endswith("(Cut off at the length limit.)")


def test_a_model_refusal_becomes_the_friendly_message_and_still_counts_tokens(use_claude):
    use_claude(stop_reason="refusal", text=None)
    reply = ai.chat(MESSAGES, None)
    assert reply.text == ai.refusal_text() and (reply.input_tokens, reply.output_tokens) == (10, 5)


def test_an_empty_answer_is_a_502(use_claude):
    use_claude(text=None)
    with pytest.raises(HTTPException) as error:
        ai.chat(MESSAGES, None)
    assert error.value.status_code == 502


# ---- errors from the Claude API never leak secrets --------------------------------------------------

@pytest.mark.parametrize(
    "error, status",
    [
        (anthropic.AuthenticationError("sk-ant-SECRET rejected", response=http_response(401), body=None), 502),
        (anthropic.RateLimitError("slow down", response=http_response(429), body=None), 429),
        (anthropic.APIConnectionError(request=httpx2.Request("POST", "https://example.test")), 502),
        (anthropic.InternalServerError("boom sk-ant-SECRET", response=http_response(500), body=None), 502),
    ],
)
def test_claude_api_errors_become_clean_http_errors(use_claude, error, status):
    use_claude(raises=error)
    with pytest.raises(HTTPException) as caught:
        ai.chat(MESSAGES, None)
    assert caught.value.status_code == status
    assert "SECRET" not in caught.value.detail and "sk-" not in caught.value.detail


def test_a_missing_api_key_is_a_503(monkeypatch):
    monkeypatch.setattr(ai, "get_client", REAL_GET_CLIENT)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    with pytest.raises(HTTPException) as error:
        ai.get_client()
    assert error.value.status_code == 503


def test_the_conversation_must_start_and_end_with_a_user_message():
    with pytest.raises(ValueError):
        ai.chat([{"role": "assistant", "content": "x"}], None)


# ---- through the endpoint ---------------------------------------------------------------------------

def test_a_refusal_is_stored_as_the_answer_and_its_tokens_are_recorded(chat_client, use_claude):
    use_claude(stop_reason="refusal", text=None)
    client_id = new_client_id()
    body = chat_client.post("/chat", json={"message": "something declined"}, headers=headers_for(client_id)).json()
    assert body["reply"] == ai.refusal_text()
    stored = chat_client.get(f"/conversations/{body['conversation_id']}", headers=headers_for(client_id)).json()
    assert stored["messages"][-1]["content"] == ai.refusal_text()
    with SessionLocal() as session:
        event = session.scalar(select(UsageEvent).where(UsageEvent.client_id == client_id))
    assert (event.input_tokens, event.output_tokens) == (10, 5) and event.cost_usd > 0


def test_the_cut_off_note_is_saved_with_the_message(chat_client, use_claude):
    use_claude(stop_reason="max_tokens", text="cut here")
    client_id = new_client_id()
    body = chat_client.post("/chat", json={"message": "long please"}, headers=headers_for(client_id)).json()
    stored = chat_client.get(f"/conversations/{body['conversation_id']}", headers=headers_for(client_id)).json()
    assert "Answer cut off" in stored["messages"][-1]["content"]  # still there after a page reload
