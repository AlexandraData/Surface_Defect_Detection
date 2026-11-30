---
name: update-dev-log
description: Use after finishing a project step, or when asked to update or tidy DEV.md or the README, to write the step in the agreed format.
---
DEV.md is the project's development log: one section per completed step, in order ("## Step N: Title").

Format for every step:
- Short bullets, one idea each. No long paragraphs. Short sentences.
- Headings in bold, in this order, skipping the ones that do not apply:
  - **What we built**
  - **Checked** (what was tested, and how)
  - **Not done yet**
  - a final line "Run it with: ..." when there is something to run
- Tables only for real numbers (metrics, limits, counts).

Rules:
- Every number must come from something that was actually run or measured. Do not round up, and do not copy a number from an old step if it changed. Re-check against `reports/` and the test output.
- Be honest about limits: small samples, checks that are only patterns, things not done, anything that is only a stopgap.
- When the step changes how the project is used, update README.md too (structure table, setup, the relevant section, and the "Status" line). README describes the current state, DEV.md describes history.
- If a later step changes an earlier one, add a note in the later step. Do not rewrite history in the earlier section, except to fix something that is now wrong.
- Keep the "Before going public (checklist)" list in Step 10 current when a step adds a deployment concern.
- Never put secrets, personal data or local absolute paths in either file.
