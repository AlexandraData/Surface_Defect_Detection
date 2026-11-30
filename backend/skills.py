"""Skills for the AI chat: reusable instructions and knowledge kept in files.

A skill is a folder with a SKILL.md file (the same format Anthropic's Agent Skills and Claude Code use):

    backend/skills/<name>/SKILL.md

    ---
    name: defect-guide                  must equal the folder name
    description: when to use it         written as a trigger: "Use when the user asks ..."
    owner: who maintains it             a person or team
    version: 1.0.0                      change it whenever the content changes
    inject: always | by-class           how the text reaches the model (see below)
    ---
    The instructions, in Markdown.

How skills reach Claude: our code puts them in the system prompt, with no tool round trip. That is the
right choice while there are few, small skills. `inject` says how:
  always    the whole skill is added to every chat prompt
  by-class  the skill has one "## <class name>" section per defect class, plus an optional "## General"
            section. Only the sections for classes that were detected in the image, or that the user's
            message mentions, are added (all sections when no image is attached).
Loading skills on demand through a tool is a later option; it needs only a new `inject` value.

Skills are our own trusted files. Users cannot add or change them. The user's message only decides
WHICH trusted sections are included, never what they say.
"""
import re
from dataclasses import dataclass

from backend import prompts

CLASSES = ["crazing", "inclusion", "patches", "pitted_surface", "rolled-in_scale", "scratches"]

# Ways a user may mention each class in a message (a miss only means a section is left out).
MENTIONS = {
    "crazing": r"crazing",
    "inclusion": r"inclusions?",
    "patches": r"\bpatch(?:es)?\b",
    "pitted_surface": r"\bpit(?:s|ted|ting)?\b",
    "rolled-in_scale": r"rolled[\s_-]*in|\bscale\b",
    "scratches": r"scratch",
}

INJECT_MODES = {"always", "by-class"}
FRONT_MATTER = re.compile(r"\A---\n(.*?)\n---\n(.*)\Z", re.S)
REQUIRED = ("name", "description", "owner", "version", "inject")


@dataclass
class Skill:
    name: str
    description: str
    owner: str
    version: str
    inject: str
    body: str


def parse_skill(path) -> Skill:
    folder = path.parent.name
    text = prompts.read_text(path)
    match = FRONT_MATTER.match(text + "\n")
    if not match:
        raise prompts.PromptError(f"Skill '{folder}': SKILL.md must start with a --- front matter block.")
    fields = {}
    for line in match.group(1).splitlines():
        if line.strip():
            key, _, value = line.partition(":")
            fields[key.strip()] = value.strip()
    missing = [key for key in REQUIRED if not fields.get(key)]
    if missing:
        raise prompts.PromptError(f"Skill '{folder}': missing front matter field(s): {', '.join(missing)}.")
    if fields["name"] != folder:
        raise prompts.PromptError(f"Skill '{folder}': name '{fields['name']}' must equal the folder name.")
    if not re.fullmatch(r"\d+\.\d+\.\d+", fields["version"]):
        raise prompts.PromptError(f"Skill '{folder}': version must look like 1.0.0.")
    if fields["inject"] not in INJECT_MODES:
        raise prompts.PromptError(
            f"Skill '{folder}': inject must be one of {sorted(INJECT_MODES)} (on-demand loading is not supported yet)."
        )
    body = match.group(2).strip()
    if not body:
        raise prompts.PromptError(f"Skill '{folder}': the skill has no content.")
    skill = Skill(folder, fields["description"], fields["owner"], fields["version"], fields["inject"], body)
    if skill.inject == "by-class":
        sections(skill)  # validates the headings
    return skill


def load_skills() -> list[Skill]:
    return [parse_skill(path) for path in sorted(prompts.SKILLS_DIR.glob("*/SKILL.md"))]


def sections(skill: Skill) -> dict[str, str]:
    """The "## heading" sections of a by-class skill: {"General": ..., "crazing": ..., ...}."""
    parts = re.split(r"(?m)^## +(.+?) *$", skill.body)
    if parts[0].strip():
        raise prompts.PromptError(f"Skill '{skill.name}': text before the first '## ' heading.")
    result = {}
    for heading, text in zip(parts[1::2], parts[2::2]):
        if heading != "General" and heading not in CLASSES:
            raise prompts.PromptError(f"Skill '{skill.name}': unknown section '{heading}'. Use General or a class name.")
        result[heading] = text.strip()
    return result


def classes_for(image: dict | None, message: str) -> list[str]:
    """Which classes' sections to include: those detected in the image and those the user mentions."""
    if image is None:
        return list(CLASSES)  # no image: any class may come up
    wanted = {d["class"] for d in image["detections"]}
    wanted |= {name for name, pattern in MENTIONS.items() if re.search(pattern, message, re.I)}
    return [name for name in CLASSES if name in wanted]


def skills_block(image: dict | None, message: str) -> str:
    """The text added to the chat system prompt: the intro, then each skill (by-class ones trimmed)."""
    parts = [prompts.fragment("skills_intro")]
    wanted = classes_for(image, message)
    for skill in load_skills():
        if skill.inject == "always":
            body = skill.body
        else:
            found = sections(skill)
            chosen = [(h, found[h]) for h in ["General", *wanted] if h in found]
            body = "\n\n".join(f"#### {heading}\n{text}" for heading, text in chosen)
        parts.append(f"### Skill: {skill.name} (v{skill.version})\n{skill.description}\n\n{body}")  # descriptions start with "Use when"
    return "\n\n".join(parts)
