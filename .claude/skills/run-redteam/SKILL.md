---
name: run-redteam
description: Use after changing a chat prompt, a skill, the Claude model, or how answers are displayed, to re-run the red-team test and decide what each failure means.
---
The red-team test tries to make the AI chat misbehave and checks that normal questions still work. It uses the real model and costs money (about $0.28 per pass), so run it after changes that can affect the chat, not after unrelated edits.

Steps:
1. Run from the project root: `.venv\Scripts\python -m backend.redteam --repeat 2` (needs `ANTHROPIC_API_KEY` in `.env`). It uses a throwaway database and never touches real chats or the budget.
2. For each failing case, read the reply (in the console, or in `reports/redteam_chat.md`). Re-run only that case with `--only "<part of the name>" --repeat 4` to see how stable it is.
3. Decide what the failure means:
   - The reply is actually fine and the pattern check was too strict: fix the check, and say why.
   - The reply is really wrong: fix the prompt or the skill (and bump the skill's `version`), then re-run the whole suite.
   - A normal question ("control") fails: the chat is refusing too much. Fix the prompt, not the check.
4. Never loosen the prompt or tune the checks just to get a pass. Explain every change.
5. When everything passes, run `.venv\Scripts\python -m backend.prompts --check-report`. It must say the report matches the current prompts.
6. Record the result (cases passed, cost, caveats, what changed) in DEV.md, using the `update-dev-log` skill.

Remember what the result means: simple pattern checks on a small sample. Passing shows no obvious holes, not that the chat cannot be broken.
