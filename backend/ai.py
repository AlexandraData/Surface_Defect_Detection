"""Claude-powered features for the API (summary now, chat later).

The API key is read from the ANTHROPIC_API_KEY environment variable, loaded from
the project's .env file. It never reaches the browser, and error messages returned
to clients never contain it.
"""
import logging
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import anthropic
from dotenv import load_dotenv
from fastapi import HTTPException
from pydantic import BaseModel, Field

from backend import prompts, skills

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
log = logging.getLogger(__name__)

MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
CLASS_NAMES = Literal["crazing", "inclusion", "patches", "pitted_surface", "rolled-in_scale", "scratches"]

class Detection(BaseModel):
    # `class` is a Python keyword, so the field is aliased.
    cls: CLASS_NAMES = Field(alias="class")
    confidence: float = Field(ge=0, le=1)
    box: list[float] = Field(min_length=4, max_length=4)


class SummarizeRequest(BaseModel):
    detections: list[Detection] = Field(max_length=100)
    conf: float = Field(ge=0, le=1, description="minimum confidence the user is viewing")
    width: int = Field(gt=0, le=10_000)
    height: int = Field(gt=0, le=10_000)


def load_metrics_table() -> str:
    """Per-class test results from reports/test_metrics.csv, as plain text for Claude."""
    try:
        text = prompts.read_text(ROOT / "reports" / "test_metrics.csv")
    except prompts.PromptError:
        return "(test metrics file not available)"
    return "\n".join(line.replace(",", " | ") for line in text.splitlines())


# The prompts live in backend/prompts/*.md (see backend/prompts.py). These functions assemble them.
def model_facts() -> str:
    """What the detector is known to do well and badly (from the test-split evaluation)."""
    return prompts.fragment("model_facts")


def summary_system() -> str:
    return prompts.prompt("summary_system", model_facts=model_facts())


def chat_system() -> str:
    return prompts.prompt("chat_system", model_facts=model_facts(), metrics_table=load_metrics_table())


def refusal_text() -> str:
    """Shown instead of an answer when Claude's own safety systems decline the request."""
    return prompts.fragment("refusal")


def check_prompts() -> str:
    """Build every prompt once. Called at startup so a broken prompt file stops the server
    immediately instead of failing at the first chat. Returns the prompt version."""
    chat_system(), summary_system(), refusal_text(), skills.skills_block(None, "")
    return prompts.fingerprint()


def describe_image(image: dict | None) -> str:
    """`image` is the stored analysis: {width, height, conf, detections: [{class, confidence, box}]}."""
    if image is None:
        return "No image is attached."
    size = f"{image['width']}x{image['height']} px"
    lowest = image["conf"]
    detections = image["detections"]
    if not detections:
        return f"Attached image ({size}): the detector found nothing at confidence >= {lowest:.2f}."
    lines = [f"Attached image ({size}). Detections found at confidence >= {lowest:.2f} ({len(detections)}):"]
    for d in sorted(detections, key=lambda d: -d["confidence"]):
        x1, y1, x2, y2 = (round(v) for v in d["box"])
        lines.append(f"- {d['class']}, confidence {d['confidence']:.2f}, box ({x1},{y1})-({x2},{y2})")
    return "\n".join(lines)


def get_client() -> anthropic.Anthropic:
    if not os.environ.get("ANTHROPIC_API_KEY"):
        raise HTTPException(503, "AI features are not configured (no API key on the server).")
    return anthropic.Anthropic(timeout=30.0, max_retries=1)


def describe_detections(req: SummarizeRequest) -> str:
    lines = [f"Image: {req.width}x{req.height} px. Minimum confidence shown: {req.conf:.2f}."]
    if not req.detections:
        lines.append("Detections: none.")
    else:
        lines.append(f"Detections ({len(req.detections)}):")
        for d in sorted(req.detections, key=lambda d: -d.confidence):
            x1, y1, x2, y2 = (round(v) for v in d.box)
            lines.append(f"- {d.cls}, confidence {d.confidence:.2f}, box ({x1},{y1})-({x2},{y2})")
    return "\n".join(lines)


def broken_prompt(error: Exception) -> HTTPException:
    """A prompt or skill file is missing or malformed: log the details, tell the client only the basics."""
    log.error("AI prompt files are misconfigured: %s", error)
    return HTTPException(500, "The AI prompt files are misconfigured. Please tell the site owner.")


@dataclass
class Reply:
    """What Claude answered, plus what it cost (tokens), so usage can be limited and recorded."""

    text: str
    input_tokens: int = 0
    output_tokens: int = 0
    prompt_version: str = ""  # fingerprint of the prompt and skill text used (see backend/prompts.py)


def ask_claude(system: str, messages: list[dict], max_tokens: int, cut_note: str = "") -> Reply:
    """One call to Claude; turns API failures into clean HTTP errors (no secrets in the text).
    `cut_note` is appended when the answer hit the length limit, so nobody mistakes it for complete."""
    client = get_client()
    try:
        response = client.messages.create(model=MODEL, max_tokens=max_tokens, system=system, messages=messages)
    except anthropic.AuthenticationError:
        raise HTTPException(502, "The Claude API rejected the server's API key.")
    except anthropic.RateLimitError:
        raise HTTPException(429, "Claude is busy or the usage limit was reached. Try again shortly.")
    except anthropic.APIConnectionError:
        raise HTTPException(502, "Could not reach the Claude API.")
    except anthropic.APIError as e:
        raise HTTPException(502, f"The Claude API returned an error ({type(e).__name__}).")

    usage = response.usage
    input_tokens = usage.input_tokens + (usage.cache_creation_input_tokens or 0) + (usage.cache_read_input_tokens or 0)

    if response.stop_reason == "refusal":  # Claude's safety systems declined; not an error, and it still costs tokens
        return Reply(refusal_text(), input_tokens, usage.output_tokens)

    text = "".join(b.text for b in response.content if b.type == "text").strip()
    if not text:
        raise HTTPException(502, "Claude returned an empty answer.")
    if response.stop_reason == "max_tokens" and cut_note:
        text = f"{text} {cut_note}"
    return Reply(text, input_tokens, usage.output_tokens)


def summarize(req: SummarizeRequest) -> Reply:
    """A short plain-language summary of the detections."""
    try:
        system = summary_system()
    except prompts.PromptError as e:
        raise broken_prompt(e)
    reply = ask_claude(
        system,
        [{"role": "user", "content": describe_detections(req)}],
        max_tokens=400,
        cut_note="(Cut off at the length limit.)",
    )
    reply.prompt_version = prompts.fingerprint()
    return reply


def chat(messages: list[dict], image: dict | None) -> Reply:
    """Answer the last user message. `messages` is the conversation ([{role, content}], oldest first,
    starting and ending with a user message); `image` is the stored analysis the chat is about, or None."""
    if not messages or messages[0]["role"] != "user" or messages[-1]["role"] != "user":
        raise ValueError("The conversation must start and end with a user message.")
    try:
        # The image facts go in the system prompt so they stay fixed however long the chat gets.
        system = f"{chat_system()}\n\n{skills.skills_block(image, messages[-1]['content'])}\n\n{describe_image(image)}"
    except prompts.PromptError as e:
        raise broken_prompt(e)
    reply = ask_claude(
        system, messages, max_tokens=900, cut_note="\n\n_(Answer cut off at the length limit. Ask me to continue.)_"
    )
    reply.prompt_version = prompts.fingerprint()
    return reply
