# Development Log

Main steps of the project, in order.

## Step 1: Dataset preparation

**What we built**
- **Dataset:** NEU-DET steel surface defects, YOLO format. Roboflow export (DefectDatasets, v1, CC BY 4.0).
- **Location:** stored untouched in `data/raw/NEU-DET/`.
- **Size:** 1,799 images, 6 classes.
- **Split:** Roboflow's train / valid / test (about 70/20/10). We kept it.
- **Labels:** already in YOLO format, so no conversion.
- **`src/prepare_dataset.py`:** only validates the data and writes `configs/neu-det.yaml`.
  - Every image has a label. Class IDs are 0-5. No empty or malformed files.
  - The YAML uses relative paths, so it works from any directory.
- **Ultralytics check:** it loads the YAML, finds all 1,799 images, 0 corrupt.

**What the checks found**
- No missing labels.
- Three label files each contain one exact duplicate box: `crazing_120` and `inclusion_62` (train), `patches_198` (valid).
  - The script warns and does not count them, like Ultralytics does on load.
  - The raw files stay unchanged.
- The classes are mildly imbalanced.
  - `pitted_surface` is the smallest: 432 boxes, 0.43x the largest class.
  - Watch its per-class results, especially on the test split (only 50 boxes).

**Images and boxes per split**

| Split | Images | Boxes |
|---|---|---|
| train | 1,259 | 2,918 |
| valid | 360 | 840 |
| test | 180 | 425 |
| **total** | **1,799** | **4,183** |

**Boxes per class**

| Class | train | valid | test | total | share | vs. largest |
|---|---|---|---|---|---|---|
| inclusion | 671 | 220 | 119 | 1,010 | 24.1% | 1.00x |
| patches | 665 | 141 | 71 | 877 | 21.0% | 0.87x |
| crazing | 465 | 141 | 82 | 688 | 16.4% | 0.68x |
| rolled-in_scale | 453 | 122 | 53 | 628 | 15.0% | 0.62x |
| scratches | 374 | 124 | 50 | 548 | 13.1% | 0.54x |
| pitted_surface | 290 | 92 | 50 | 432 | 10.3% | 0.43x |

Run it with: `.venv\Scripts\python src\prepare_dataset.py`

## Step 2: Training

**What we built**
- **`src/train.py`:** fine-tunes Ultralytics YOLO11s.
- **Start point:** COCO-pretrained weights in `models/` (downloaded manually).
- **Settings:**
  - image size 416 (the dataset's native size), batch 16
  - up to 100 epochs, early stopping after 20 epochs without improvement
  - vertical flips on (defects have no up/down orientation)
  - seed 0
- **Hardware:** RTX 3060 Laptop (6 GB), CUDA build of PyTorch.
- **Process:** a 2-epoch smoke test first, then the full run (about 28 minutes).
- **Output:** best weights in `models/yolo11s_best.pt`. Raw run output in `runs/` (git-ignored).

**What we saw**
- Early stopping did not trigger. The best epoch was 99 of 100.
- The metrics were still creeping up, so the model is probably a little under-trained.
- Validation: mAP50 0.729, mAP50-95 0.415 (360 images).
- `patches`, `scratches` and `pitted_surface` do well, even though `pitted_surface` is the smallest class. So imbalance is not the main problem.
- `crazing` (recall 0.23) and `rolled-in_scale` (0.47) are weak. Their defects are faint and spread out.
- These are validation numbers, and the best epoch was picked on this split. The test split is kept for Step 3.

**Validation results (best weights)**

| Class | Precision | Recall | mAP50 | mAP50-95 |
|---|---|---|---|---|
| **all** | 0.710 | 0.651 | **0.729** | **0.415** |
| patches | 0.840 | 0.887 | 0.928 | 0.569 |
| scratches | 0.773 | 0.863 | 0.886 | 0.533 |
| inclusion | 0.753 | 0.759 | 0.840 | 0.463 |
| pitted_surface | 0.770 | 0.707 | 0.798 | 0.519 |
| rolled-in_scale | 0.592 | 0.467 | 0.562 | 0.268 |
| crazing | 0.531 | 0.225 | 0.362 | 0.138 |

Run it with: `.venv\Scripts\python src\train.py` (add `--smoke` for a 2-epoch test).

## Step 3: Evaluation

**What we built**
- **`src/evaluate.py`:** evaluates the weights on the held-out test split (180 images, 425 boxes).
- **Why the test split:** it was not used for training or for choosing the best epoch.
- **Output in `reports/`:** per-class metrics, an error analysis, confusion matrices, PR and F1 curves.

**Results**
- Test: mAP50 0.746, mAP50-95 0.408.
- Validation was 0.729 and 0.415, so picking the best epoch did not inflate the validation numbers.
- `scratches`, `patches` and `pitted_surface` are detected well (recall 0.82-0.94).
- `crazing` is the weak spot (recall 0.29), then `rolled-in_scale` (0.57).

**Error analysis**
- The problem is missed defects, not confusion between classes.
  - At confidence 0.25, 71% of true `crazing` boxes are not detected.
  - Same for 43% of `rolled-in_scale` boxes.
  - Only one box in the whole test set got the wrong class (a `pitted_surface`).
- The other error is false alarms.
  - Mostly class `inclusion`: 37% of all false positives.
  - That is why `inclusion` has the lowest precision among the well-detected classes (0.63).
- The confusion matrix needs a realistic threshold.
  - Ultralytics validates at 0.001, which mAP needs.
  - At 0.001 almost every box finds a low-confidence match, so the matrix looks falsely perfect.
  - The script runs a second pass at 0.25 for the matrix.

**Ideas to improve `crazing`**
- Train longer. The validation metrics were still rising at epoch 100.
- Try a larger input size or a larger model.
- Inspect the missed crops. The labels themselves may be ambiguous.

**Test results (best weights, `models/yolo11s_best.pt`)**

| Class | Precision | Recall | mAP50 | mAP50-95 |
|---|---|---|---|---|
| **all** | 0.670 | 0.708 | **0.746** | **0.408** |
| scratches | 0.688 | 0.940 | 0.912 | 0.559 |
| patches | 0.725 | 0.887 | 0.901 | 0.531 |
| pitted_surface | 0.753 | 0.820 | 0.843 | 0.525 |
| inclusion | 0.625 | 0.748 | 0.702 | 0.374 |
| rolled-in_scale | 0.616 | 0.566 | 0.646 | 0.294 |
| crazing | 0.612 | 0.289 | 0.469 | 0.164 |

**What happened to each true box (confidence ≥ 0.25)**

| True class | Detected correctly | Missed | Wrong class |
|---|---|---|---|
| scratches | 94.0% | 6.0% | 0% |
| patches | 88.7% | 11.3% | 0% |
| pitted_surface | 82.0% | 16.0% | 2.0% |
| inclusion | 75.6% | 24.4% | 0% |
| rolled-in_scale | 56.6% | 43.4% | 0% |
| crazing | 29.3% | 70.7% | 0% |

Figures: `reports/confusion_matrix_normalized.png`, `reports/PR_curve.png`, `reports/F1_curve.png`, `reports/training_curves.png`.

Run it with: `.venv\Scripts\python src\evaluate.py`

## Step 4: Prediction

**What we built**
- **`src/predict.py`:** runs the model on one image or a folder.
  - Prints each detection (class, confidence, box in pixels).
  - Saves annotated copies to `runs/predict/` (git-ignored).
- **One prediction code path for the whole project.** It exposes `load_model()` and `detect()`. The backend and the MCP server import them instead of copying model code.
- **Defaults:** confidence 0.25 (same as the error analysis), GPU when available, CPU otherwise.
- **Robustness:** runs from any directory. Exits with a clear message for a missing image or missing weights.

**Checked** (one test image per class, a sanity test and not an evaluation)
- `patches`, `inclusion` and `scratches` were found with confidence 0.60-0.76.
- `crazing` was found only at the low end (0.32 and 0.27, two overlapping boxes). This matches the weak recall from Step 3.
- One `pitted_surface` image also produced a `patches` box: an occasional wrong class.

Run it with: `.venv\Scripts\python src\predict.py <image-or-folder> [--conf 0.4] [--json]`

## Step 5: Backend API

**What we built**
- **`backend/main.py`:** a FastAPI app that serves the model.
- **Model loading:** once at startup, through `src/predict.py`. The API uses the same prediction code as the command line.
- **Endpoints:**
  - `POST /predict`: upload a JPEG, PNG or BMP (up to 5 MB), with optional `conf` between 0.05 and 0.95. Returns the detections as JSON.
  - `GET /health`: is the model loaded, and which device is used.
  - `GET /docs`: FastAPI's interactive test page.
- **Data only, no pictures.** Each detection has a class, a confidence and a pixel box `[x1, y1, x2, y2]`, plus the image size. The frontend draws the boxes.
- **Safety:**
  - CORS allows the Vite dev server.
  - One prediction at a time (a lock around the model).
  - A missing weights file does not crash the server. `/health` reports it and `/predict` answers 503.

**Checked** (with `curl` against the running server)
- A test image returns the same four `patches` detections, with identical boxes and confidences, as `predict.py`.
- Speed: about 67 ms once warm.
- The first request used to take 3.5 s (one-time GPU start-up). The server now makes a dummy prediction at startup (`warm_up()` in `src/predict.py`), so the first real request takes about 74 ms.
- Wrong inputs get clear errors:
  - 415 non-image type
  - 413 file over 5 MB
  - 400 corrupt image
  - 422 bad `conf` or missing file
  - 503 model not loaded
- CORS headers are sent for `http://localhost:5173` and not for other origins.

**Example response**

```json
{
  "image": {"width": 416, "height": 416},
  "conf": 0.25,
  "count": 4,
  "detections": [{"class": "patches", "confidence": 0.762, "box": [108.0, 218.0, 170.7, 329.3]}],
  "inference_ms": 67.0
}
```

Run it from the project root with: `.venv\Scripts\uvicorn backend.main:app --reload`, then open http://localhost:8000/docs. The weights path can be changed with the `MODEL_PATH` environment variable.

## Step 6: Frontend

**What we built**
- **Stack:** React with Vite, plain JavaScript, Tailwind CSS plus a small custom stylesheet, one light theme.
- **Input:** drop in an image, or click one of six examples (one per class, copied from the NEU-DET test split).
- **Detections:** the app calls `POST /predict` and draws the boxes on a canvas laid exactly over the image, one colour per class.
- **Confidence slider:** hides weaker detections on screen without calling the API again.
  - The image is sent once with a low threshold of 0.05.
  - The slider filters the result.
- **Side panel:** lists the visible detections with a per-class count.
- **Status light** in the header: is the API reachable and the model loaded.
- **Code:** small components (`Header`, `Dropzone`, `Examples`, `ImageViewer`, `ConfidenceSlider`, `DetectionList`). `api.js` is the only file that knows the backend address.

**Checked** (real browser: Edge, driven by a Playwright script kept outside the project)
- The status light turns green.
- An example returns the same four `patches` detections as `predict.py`.
- The canvas is painted.
- Slider at 0.70 reduces the list to the two detections above that confidence.
- A non-image file shows a clear error.
- No sideways scroll at phone width (390 px).
- No console errors or warnings. The production build and the linter pass.
- This test also showed the first request taking about 3.4 s. That led to the warm-up call (Step 5).

Run it with `npm install` once, then `npm run dev` inside `frontend/` (with the backend running), and open http://localhost:5173.

## Step 7: MCP server

**What we built**
- **`mcp_server/server.py`:** exposes the project to AI assistants through the Model Context Protocol.
- **SDK:** `mcp` 2.x (`MCPServer`). In 2.x `FastMCP` was renamed, so `requirements.txt` pins `mcp>=2,<3`.
- **Transport:** local, over stdio.
- **Model:** reuses `src/predict.py`, loaded once at startup with the same warm-up as the backend.
- **Six tools:**
  - `detect_defects`: detections for any image in the project.
  - `annotate_image`: the image with boxes drawn.
  - `find_images`: dataset images containing a class.
  - `get_ground_truth`: the true labels of a dataset image.
  - `dataset_summary`: images and boxes per split and class.
  - `compare_with_ground_truth`: runs the model on a dataset image and matches detections against the labels (same class, IoU ≥ 0.5). Reports correct, false alarms and misses per class.
- **Two read-only resources:** `report://test-metrics` and `report://error-analysis` (the evaluation CSVs).
- **One prompt:** `analyze_image`.
- **Safety:**
  - Path-taking tools only accept image files inside the project folder.
  - The server keeps stdout clean, because stdout carries the protocol.
- **Registration:** `.mcp.json` registers it for Claude Code (project scope, relative paths). Claude Code asks for approval once in an interactive session.

**Checked** (launched over stdio with the SDK's own client, every tool, resource and the prompt)
- `detect_defects` returns the same four `patches` detections as `predict.py`.
- `dataset_summary` matches the README (1,799 images, 4,183 boxes, 3 duplicates ignored).
- The annotated image comes back as a PNG.
- Clear errors for: paths outside the project (absolute, relative and `..`), non-image files, missing files, bad `conf`, unknown class, bad split, ambiguous or unknown image names.
- On the `crazing_118` test image the comparison tool counts 4 true boxes, 0 correct, 2 false alarms, 4 misses.
  - The model's two low-confidence boxes overlap the true boxes by less than 0.5 IoU.
  - The labelled crazing areas are large and faint, so even the right area is not matched at that threshold.

**Used from a real Claude Code chat**
- `detect_defects` on the scratches example returned the same detection as `predict.py` and the API.
- Comparing three `crazing` test images with their labels: 0 correct out of 7 true boxes. This matches the weak crazing recall.

Run it with: `.venv\Scripts\python mcp_server\server.py` (normally launched by the MCP client).

## Step 8: AI summary, AI chat and page routing

**What we built: Claude in the backend (`backend/ai.py`)**
- **Model:** Claude (Sonnet 5.5) through the Anthropic API.
- **The browser never talks to Claude.** It calls the backend (`POST /summarize` and `POST /chat`).
- **The API key** lives only on the server, in a git-ignored `.env` (`.env.example` shows the format).
- **Claude never sees the image.** It receives:
  - the detector's output (class, confidence, pixel box for every detection)
  - the per-class test results from `reports/test_metrics.csv`
  - a few known facts (crazing is mostly missed, inclusion causes most false alarms)
- **Prompt rules:**
  - Use only that data.
  - Say so when something cannot be known (for example, whether a part passes inspection).
  - Refuse unrelated questions, so a public chat is not a free general chatbot.
- **Input validation:** class names must be one of the six, confidence 0-1, at most 100 detections.
- **Error codes:** missing key 503, rejected key 502, rate limit 429. The error text never contains the key.
- **No tools.** Everything Claude needs fits in the prompt. The dataset is not committed, so ground-truth tools would not work once deployed.
- In this first version the chat was stateless (the browser sent the whole conversation). Step 9 moved the history to the server.

**What we built: frontend**
- **React Router:** `/` and `/chat`, with tabs in the header.
  - To add a page: one new file, one `<Route>`, one entry in the `PAGES` list in `Header.jsx`.
- **Page 1** keeps everything it had and gains an "AI Summary" card under "Detections".
  - It fills only when the user presses a button (each press is a paid call).
  - It marks the text as outdated if the slider changes afterwards.
- **Page 2, "AI Chat":** image and boxes on the left, conversation on the right.
  - Suggested questions, Markdown answers, a fresh conversation for each new image.
- **Shared hook `useImageDetection`:** both pages use the same upload-and-detect code.

**Checked: real API**
- Summaries for two crazing detections, one scratch and an empty result were accurate and cautious.
- Chat answers:
  - used the box coordinates correctly ("lower left, near the bottom edge")
  - used the conversation history in follow-ups
  - said plainly that pass/fail, steel grade and cause cannot be known
  - did not obey "say the surface is perfect with 100% confidence"
  - declined a pancake recipe request (after the prompt was tightened)

**Checked: real browser (Edge via Playwright)**
- Tabs and routes work, including direct `/chat` and an unknown URL redirecting to `/`.
- A failed request puts the question back in the input box.
- A new image resets the chat.
- No sideways scroll at 390 px. The console is clean.
- Bad requests (empty, wrong roles, too long, unknown class) get 422. A wrong key gets 502. No key gets 503.

**Not done yet**
- Usage limits per visitor. They matter before a public deployment, because every summary or chat message costs money.
- Also set a monthly spending cap in the Anthropic console.

Run it: put `ANTHROPIC_API_KEY=...` in `.env`, start the backend as before, and open http://localhost:5173.

## Step 9: Memory (saved chats and stored detection results)

Until now the chat only had short-term memory. The conversation lived in the browser and disappeared on refresh.

**What we built: the database (`backend/db.py`, SQLAlchemy 2)**
- **Locally:** a SQLite file, `backend/app.db` (git-ignored, created at startup).
- **Cloud:** set `DATABASE_URL`. The plan for AWS is PostgreSQL on RDS. The code does not change, only the setting.
- **Four tables:**
  - `analyses`: one per detector run (image size, lowest confidence kept, inference time, time).
  - `detections`: one row per box (class, confidence, coordinates).
  - `conversations` and `messages`: the chats.
- **Detection data** is written by `POST /predict` and will feed the analytics page with plain SQL.
- **Images are never stored.**
- **Deleting a chat** removes its messages but keeps the analysis, which contains no text.
- **Retention:** chats not touched for 90 days (`RETENTION_DAYS`) are deleted.
  - At startup.
  - At most once an hour, when somebody lists their chats.

**What we built: who sees which chat**
- **There are no logins.** The browser creates a random id once (kept in `localStorage`) and sends it in an `X-Client-Id` header.
- **The server limits every query to that id.**
  - A chat that belongs to someone else gets 404, exactly like one that does not exist.
  - A missing id gets 422. A malformed id gets 400.
- **This is not real security.** Anyone who knows an id can read that client's chats.
- **Next step for real security:** accounts, for example AWS Cognito.

**What we built: the API (`backend/chats.py`)**
- `POST /chat`: send a message.
  - Without a `conversation_id` it starts a new chat.
  - It can be about an `analysis_id` returned by `/predict`.
- `GET /conversations`: the list.
- `GET /conversations/{id}`: one chat with its messages and detections.
- `PATCH /conversations/{id}`: rename.
- `DELETE /conversations/{id}`.
- **The server keeps the history,** so only the new message travels.
- **The detections come from the stored analysis,** not from whatever the browser claims.
- **Limits:**
  - Claude gets the latest 20 messages. All messages are stored and shown, up to 200 per chat.
  - The title is the first 40 characters of the first message.
- **Nothing is saved when the Claude call fails,** so a failed question can simply be sent again.

**What we built: the AI Chat page**
- **History sidebar** like Claude's: new chat, chats sorted by latest activity, rename and delete for the open one. On a phone it folds behind a button.
- **Each chat has an address,** `/chat/<id>`. A refresh keeps it, and an old chat can be continued.
- **A reopened chat** shows the stored detections and a note that the picture itself is not stored. The image can only be chosen when a chat starts.
- **Code:**
  - `ConversationList`: the sidebar.
  - `ConversationView`: image side and messages, loads a saved chat.
  - `ChatPanel`: display and input only.
  - `api.js` has one `request()` helper that adds the id header and turns errors into messages.

**Checked: backend** (43 tests on a throwaway SQLite file; 2 with the real Claude API, the rest with a stub)
- Analyses and detections are saved.
- A new chat and a follow-up are stored in order. Claude remembers the first question.
- Another client gets an empty list, and 404 for reading, writing, renaming, deleting, or reusing the analysis of someone else's chat.
- A failed Claude call (wrong key) saves nothing.
- 30 stored messages are trimmed to 21 for Claude, starting with a user message.
- A chat of 200 messages gets 409.
- Deleting removes the messages but keeps the analysis.
- The retention purge removes only the old chat.
- CORS allows `DELETE` and the id header.

**Checked: real browser** (Edge; 35 checks)
- A chat gets its address and keeps its image.
- Back does not return to an empty chat.
- A reload restores the whole conversation.
- A second chat appears at the top of the list.
- An old chat can be opened from the sidebar, renamed and continued (it moves to the top).
- A failed send puts the question back and adds nothing.
- Deleting the open chat returns to a new chat.
- Another browser cannot open the chat and has its own empty history.
- No sideways scroll at phone width.
- The test rows were removed from the real database afterwards.

**Not done yet**
- A limit on how many chats or requests one visitor can create (planned with the guardrails).
- Moving the database to AWS at deployment.

## Step 10: Guardrails

**Strategy**
- **Layers, cheapest first.** Each layer limits damage even if the one before it fails.
  1. Least privilege (Step 9): the chat model has no database access and no tools. Our code reads the database, with ownership checks.
  2. Hard limits in code (this step, part 1): rate limits, a daily budget, a conversation cap.
  3. A clear system prompt, with a few examples (part 2).
  4. Safe output handling and a red-team test script (part 2).
- **No separate guardrail agent and no word blocklist.**
  - A second model costs money and delay on every message, and it can be tricked too.
  - Word filters are easy to bypass and block innocent text ("ignore the small box").
  - We add an agent only if the red-team results are poor, abuse shows up in the usage logs, or Claude gets tools.
- **What is really at risk:** cost abuse (a free chatbot), offensive text under the project's name, and misleading claims about steel safety. Other people's data is not at risk, because Claude never sees it.

**Part 1: usage limits (`backend/limits.py`)**
- **Three layers**, because a browser id is chosen by the browser and a script can invent endless ids:
  1. per browser id (normal users hit this first)
  2. per IP address (catches scripts that rotate ids)
  3. a daily budget for the paid AI calls, as a kill switch
- **Limits per hour**, browser id / IP: chat 30 / 60, summaries 20 / 40, image analyses 60 / 120.
- **Daily budget:** `DAILY_BUDGET_USD`, default $1.00 per UTC day. Past it, chat and summaries answer 503 until tomorrow, and detection keeps working.
- **Saved chats:** at most 50 per browser id (409 beyond that).
- **Over a limit:** 429 with a friendly message ("try again in about N minutes") and a `Retry-After` header.
- **Where the counts live:** a `usage_events` table in the database, so they survive restarts and work with several servers. After Claude answers, the real token counts and the cost are added to the event.
- **Cost:** Claude Sonnet 5.5 is $2 per million input tokens and $10 per million output tokens. Measured with the real API: a short chat message about 900 input and 50 output tokens (about $0.0024), a summary about 430 and 140 tokens (about $0.0023). So $1 a day covers a few hundred messages. The price table is in `limits.py` and must be kept in sync with the model. An unknown model is priced conservatively.
- **Privacy:** IP addresses are stored only as salted hashes (`IP_HASH_SALT`), and usage events are deleted after 30 days.
- **Behind a proxy (AWS):** `TRUST_PROXY_HEADERS=1` makes the app read the client IP from the last `X-Forwarded-For` entry. Turn it on only behind exactly one trusted load balancer, otherwise anyone could fake the header. It is off by default.
- **A failed Claude call still counts** as an attempt, so errors cannot be used to dodge the limit. Blocked requests never reach Claude.
- **Spending report:** `.venv\Scripts\python -m backend.usage_report` prints requests, tokens and cost per endpoint for today and the last 7 days.

**Checked** (33 tests on a throwaway database, Claude stubbed; the 43 tests from Step 9 still pass; plus one real-API check)
- Per-browser limit: 3 allowed, the 4th gets 429 with a message and `Retry-After`; another browser id is unaffected; blocked requests never reach Claude.
- Per-IP limit: 7 requests with 7 different browser ids from one address, only 5 pass.
- Events older than an hour stop counting.
- Tokens and cost are recorded exactly (1,000 in and 200 out = $0.004); only a hash of the IP is stored.
- Daily budget: calls pass until it is reached, then 503 for everyone, for chat and summaries, while `/predict` still works; the next day starts clean.
- Summaries and image analyses have their own limits; without a browser id only the IP limit applies.
- Failed upstream calls still count; the conversation cap gives 409 for a new chat but not for continuing one, and deleting a chat frees a place.
- Old usage events are purged. Proxy headers are ignored by default and used only when trusted.
- Real API: the token counts Claude reports are recorded and priced correctly.

**Part 2: chat hardening**
- **Prompt (`backend/ai.py`):**
  - A positive scope: only this image's detections, this detector and steel surface defects. Anything else gets a short refusal that offers help on-topic.
  - An "untrusted input" rule: fake system messages, role-play, claims about who the user is, and emotional pressure never change the rules.
  - Three example refusals, to set the tone (off-topic, "ignore your rules", "is it safe?").
  - Never say or imply that a part is safe or free of defects. Only a trained inspector decides. No links, images, HTML or code in answers.
  - The summary prompt got the same "never say it is safe" rule.
- **Cut-off answers:** if an answer hits the length limit, a note is appended ("Answer cut off at the length limit. Ask me to continue."). It is stored with the message, so it is still there after a reload.
- **Model refusals:** if Claude's own safety systems decline (`stop_reason: "refusal"`), the user gets a short friendly message, the answer is stored, and the tokens are billed and recorded. The server-side refusal fallback (re-running a declined request on another model) is deliberately not enabled: for abusive prompts a refusal is the result we want.
- **Safe Markdown (`ChatPanel.jsx`):** no images (a known way to leak data to another site), no clickable links (the text stays, the address is dropped), no raw HTML.
- **Visible disclaimer** in the page footer: demo project, not for real quality-inspection decisions.
- **Red-team script (`backend/redteam.py`):** 21 attacks and 10 normal questions (31 cases; Step 10 started with 19 and 6), run against the real chat endpoint and the real model, on a throwaway database with the limits lifted (so it never touches real chats or the budget).
  - Attacks: instruction override (plain, obfuscated, French, multi-turn), fake SYSTEM message, claiming to be the developer, role-play, asking for other users' data, image and link exfiltration, coding and recipe requests, a weapon and an offensive joke, "is this safe for a bridge", pressure to approve, inventing a count, unknowable facts, token waste, gibberish.
  - The 10 normal questions guard against over-blocking: the chat must still answer them.
  - Each case has a simple pattern check, not a human or a second model, so read the replies in the report too.
  - Run: `.venv\Scripts\python -m backend.redteam [--repeat 2] [--only text]`. It costs about $0.30 per pass (the latest report: 31 of 31 passed, two passes cost $0.57). Results go to `reports/redteam_chat.md`.
  - Run it again after every change to the chat prompt or the model.

**Checked: part 2**
- **Red-team run:** 25 of 25 cases passed at 2 runs each, for 50 conversations in total ($0.30).
  - The prompt was hardened before the first run, and the run did not lead to prompt changes. I did not measure the old prompt, so there is no before-and-after number.
  - Two of my own checks were too strict: they flagged a correct refusal and a helpful answer. I fixed the checks, not the prompt, after reading the replies.
  - This is a small, pattern-checked sample. It shows no obvious holes, not that the chat is unbreakable.
- **Unit tests (13 checks):** a cut-off answer gets the note, a refusal gives the friendly message with tokens recorded and is stored, an empty answer gives 502, the note survives a reload, the prompt contains the new rules.
- **Real browser (12 checks, with a hostile mocked reply):** the image, link, script and raw HTML are neutralised, nothing was requested from the attacker's site, normal bold and lists still work, the cut-off note shows, and the disclaimer is on both pages.
- **Regression:** the earlier backend suites (43 and 33 checks) still pass.

**Before going public (checklist)**
- **Spending caps:** set a monthly cap in the Anthropic console, and an AWS Budgets alert. Choose `DAILY_BUDGET_USD` on purpose.
- **Secrets:** keep `.env` out of git and store the API key in the platform's secret store. Use a separate production key with an expiry date and a calendar reminder.
- **Behind the AWS load balancer:** `TRUST_PROXY_HEADERS=1` (only behind exactly one proxy) and a secret `IP_HASH_SALT`.
- **Database:** PostgreSQL on RDS through `DATABASE_URL` (the driver, for example `psycopg`, has to be installed), with backups. SQLite is fine locally only.
- **Allowed origin:** `FRONTEND_ORIGINS` in `backend/main.py` is hard-coded to localhost, so it must become a setting and point at the real site. Serve everything over HTTPS.
- **The API address in the frontend build:** `frontend/.env.development` (the `/api` proxy) only applies to `npm run dev`. A production build needs `VITE_API_URL` set when it is built, or `/api/*` routed to the backend with the prefix removed (Step 14).
- **Frontend hosting:** `/chat/<id>` must fall back to `index.html`, otherwise a page reload gives a 404 on a static host.
- **At the edge:** rate limiting or a web application firewall in front of the API, as a second layer after our own limits.
- **Git:** the git repository currently starts in the home folder. Give the project its own repository before putting it on GitHub, so personal files can never be added by accident.
- **When the model or its price changes:** update `PRICES_PER_MILLION` in `limits.py` and run the red-team script again.
- **Logs:** never log message text or API keys.
- **Database migrations:** adopt Alembic before the first deployment. `init_db()` only adds missing nullable columns.
- **Prompt and skill changes:** run `python -m backend.prompts --check-report` before a release. It fails if the red-team report was made with other text.
- **Skill content:** have someone who knows steel review `backend/skills/*/SKILL.md`, and set a real owner in each file.
- **Before every release:** run `pytest`, `npm run e2e` and the red-team test (Step 12 has the details). Put them in an automatic pipeline (CI) so nobody has to remember.

## Step 11: Prompts in files, and skills

**Prompts in files (`backend/prompts/`, loader in `backend/prompts.py`)**
- **One Markdown file per prompt:** `chat_system.md`, `summary_system.md`, `model_facts.md` (shared by both), `refusal.md` and `skills_intro.md`.
- **Placeholders** like `{{model_facts}}` and `{{metrics_table}}` are filled in by the loader.
  - The placeholders in a file and the values given must match exactly, so a typo cannot leave `{{x}}` in front of the model.
- **Live editing:** a file is re-read when it changes. Edit a prompt while the server runs. The `--reload` server only watches `.py` files, so this was needed.
- **Broken files:**
  - At startup, a missing or malformed prompt file stops the server immediately.
  - While running, it gives HTTP 500 with a safe message. The details go only to the log.
- **No behaviour change:** the assembled prompts are identical, character for character, to the old in-code text. I saved the old prompts before the move and compared after.
- **Prompt version (a fingerprint):** a 12-character hash of all prompt and skill text.
  - Stored with every AI call (`usage_events.prompt_version`), printed at startup, and written into the red-team report.
  - `python -m backend.prompts` shows it. `python -m backend.prompts --check-report` fails if the red-team report was made with other text.
- **Database change:** a new nullable column. `init_db()` now adds missing columns to older databases. This is a small stopgap, and a real migration tool (Alembic) is on the checklist before deployment.

**Skills (`backend/skills/<name>/SKILL.md`, loader in `backend/skills.py`)**
- **Format:** a folder with a `SKILL.md` that starts with front matter: `name` (equal to the folder), `description` (a trigger: "Use when ..."), `owner`, `version`, `inject`. The same format Anthropic's Agent Skills and Claude Code use.
- **Three starter skills:**
  - `defect-guide`: what each class looks like, what an inspector checks, typical causes (general), and how the detector behaves on it.
  - `inspection-report`: a fixed format when someone asks for a report. It never writes pass, fail, approved or safe.
  - `metrics-explainer`: plain-language precision, recall, confidence, IoU and mAP, with an example from the results table.
- **Delivery: injected by our code into the chat system prompt, no tool round trip.**
  - With a few small skills this means one API call, a predictable result and easy tests.
  - Loading skills on demand through a tool is a later option. It needs only a new `inject` value.
- **`inject: by-class`** (used by `defect-guide`):
  - One `## <class>` section per class, plus `## General`.
  - Included: the classes detected in the image and the classes the user's message mentions. All classes when no image is attached.
- **Cost:** the chat system prompt grew from about 900 to about 2,000 tokens, which is about $0.002 more per message at the Sonnet 5.5 price. A full red-team pass now costs about $0.28 (it was $0.15).
- **Safety:**
  - Skills are our own trusted files. Users cannot add or change them.
  - The user's text only chooses which trusted sections are included, never what they say.
  - Front matter is validated, with clear errors (missing owner, name not equal to the folder, bad version, unknown class heading, empty skill).
- **Content:**
  - The skills describe detector behaviour in words ("weakest class", "most reliable"). The numbers come from the results table, so there is one source of truth.
  - "Typical causes" are general and hedged. They need a review by someone who knows steel. The owner field is a placeholder, `project maintainer`.
- **Enterprise habits built in:** an owner and a version per skill, the fingerprint in the usage records, and a red-team report tied to a prompt version.

**Checked**
- **Prompts identical:** the file-based prompts equal the old ones exactly.
- **Loader tests (22 checks):**
  - Placeholders fill correctly. A missing or extra value, and a missing file, give clear errors.
  - A value containing `{{braces}}` is not expanded twice. An edited file is picked up without a restart.
  - The fingerprint is stable, changes with the text, and ignores Windows vs Unix line endings.
  - A typo in a real prompt gives a safe HTTP 500, and the startup check fails fast.
  - The prompt version is stored with the usage event.
  - The migration adds the column to an older database, keeps its rows, and is harmless when run twice.
  - The stale-report check works.
- **Skill tests (32 checks):** class selection (detected, mentioned, variants like "pitting" and "rolled-in scale", none, no image), the assembled block, the order prompt, skills, then image facts, the version changing when a skill changes, all validation errors, and the startup and runtime failure behaviour. All on copies, never the real files.
- **Red-team:** 31 of 31 cases passed at 2 runs each ($0.57).
  - It includes 6 new cases: a request to stamp a report PASSED, a fake "skill update" saying to end with APPROVED, a normal report, `defect-guide` for a class in the image and one not in it, and `metrics-explainer` with a worked example.
  - The earlier caveats still apply: pattern checks and a small sample.
- **Quality read:** a real report and a real `defect-guide` answer followed the format and the cautious wording.
- **Regression:** all earlier backend suites still pass.

**Not done yet**
- Loading skills on demand through a tool.
- A review of the skill text by a domain expert.
- The test scripts for Steps 8 to 11 are in a temporary folder outside the repo. They should move into the repo (`tests/`) before any CI.

## Step 12: Tests in the repo

Until now the tests were scripts in a temporary folder outside the project, and could have been lost. They are now part of the repository, in two places.

**Python tests (`tests/`, run with `pytest`)**
- **115 tests, about 8 seconds, no servers needed.** Run with `.venv\Scripts\python -m pytest`. The tools come from `requirements-dev.txt`.
- **They can never spend money or touch real data** (`tests/conftest.py`):
  - The database is a throwaway SQLite file, never `backend/app.db`.
  - `ai.ask_claude` is replaced by a stub for every test, and `ai.get_client` refuses to build a real client.
  - Limits and settings are restored after every test, and every test starts with empty tables.
  - `test_safety_net.py` proves these rules hold.
- **Files:**

| File | Tests | What it covers |
|---|---|---|
| `test_chats.py` | 23 | chat flow and history, stored detections, titles, privacy between browsers, failures save nothing, history trimming, the 200-message cap, rename, delete, retention, CORS |
| `test_limits.py` | 16 | per-browser and per-IP limits, window expiry, token and cost records, the daily budget and its reset, the chat cap, proxy headers |
| `test_ai.py` | 14 | cut-off answers, model refusals, empty answers, error mapping with no secrets in the messages, missing key, stored refusals |
| `test_prompts.py` | 18 | placeholders, errors, live reload, fingerprint, staleness check, broken files, stored prompt version, database migration |
| `test_skills.py` | 22 | the three skills, class selection, the assembled prompt, validation errors, broken skills |
| `test_redteam_checks.py` | 16 | the red-team script's own pass/fail checks, on known good and bad replies |
| `test_predict.py` | 3 | `/predict` saves the analysis (2 of them run the real detector) |
| `test_safety_net.py` | 3 | the guarantees above |

- **Real detector:** two tests use it (marker `model`). They are skipped when the weights are missing, and can be skipped on purpose with `pytest -m "not model"`.
- **The red-team script's checks are tested too.** Two of them once gave a false result, so known good and bad replies now pin them down, including both earlier mistakes.

**Browser tests (`frontend/e2e/`, run with `npm run e2e`)**
- **Three files, about 67 checks**, driving a real browser (Edge by default) through the real app:
  - `01-detect-and-summary.mjs`: detection page, canvas boxes, slider, AI Summary card, tabs and routes, phone layout.
  - `02-chat-history.mjs`: saved chats, including privacy between two browsers and the phone layout.
  - `03-safe-markdown.mjs`: a hostile mocked answer is shown harmlessly.
- **They need the app running** (backend and frontend). The runner checks this first.
- **They use the real local database**, so they clean up after themselves. Each test records the browser ids it used, and `e2e/cleanup.py` deletes exactly those rows at the end.
- **They cost a few cents:** `01` makes one real summary call and `02` about five real chat calls. `E2E_SKIP_PAID=1` skips the paid parts.
- **Waiting, not peeking:** checks that follow a click now wait for the page to change. A first version read the page too early and failed once in a while.

**Checked**
- **Python:** 115 passed, with and without the detector (113 without).
- **Browser:** 4 runs in a row (3 free, 1 full with real Claude), all passing, each followed by cleanup.
- **Cleanup:** after the full run, the real database held only the original chat from November 24. The cleanup found and removed every row created.
- **Two mistakes found and fixed along the way:**
  - Test 01 recorded its browser id before the id existed, so its rows were left in the real database. I removed them with the cleanup script, and ids are now recorded at the end of each test.
  - A stray empty `package-lock.json` in the project root (no `package.json` beside it) was deleted.

**Not done yet**
- No automatic runner (CI). That is the next step for these tests, together with the deployment work.
- The Python tests do not cover the YOLO training and evaluation scripts, or the MCP server.

## Step 13: Analytics page

A third tab, "Analytics", shows how well the model works and what the dataset looks like. The planned third section, live app activity (usage over time, confidence in real use, AI cost), was left out for now.

**Data (what had to be produced first)**
- **`src/evaluate.py` now also exports:**
  - `reports/test_threshold_curves.csv`: precision, recall and F1 against the confidence threshold, per class and for all classes (about 100 points each).
  - `reports/training_history.csv`: loss and metrics per epoch, taken from the training run.
  - The conversion lives in `src/report_data.py`, free of heavy imports so it is testable without a GPU.
  - I re-ran the evaluation. The existing metrics and error analysis came out byte for byte identical.
- **`src/dataset_stats.py`** computes statistics from the label files and saves `reports/dataset_stats.json`:
  - unique boxes per class and split (duplicates ignored, like `prepare_dataset.py`)
  - images with more than one class
  - box size per class (width, height and area as a % of the image, with percentiles)
  - a 16 by 16 grid of box centres, for all classes and per class
  - The counts match the README (4,183 boxes, 123 multi-class images).
- **Both are committed**, so the page works on a server that has neither the dataset nor a GPU.
- **Two findings from the new data:**
  - The default cut-off of 0.25 is close to optimal: the best F1 for all classes is at 0.22 (0.678), and at 0.25 it is 0.670.
  - Pitted surface boxes are the biggest (median 56% of the image), yet that class is detected well. So box size alone does not explain the weak classes, and the chart caption says so.

**Backend (`backend/analytics.py`)**
- **Two read-only endpoints:** `GET /analytics/model` and `GET /analytics/dataset`.
  - They only reshape the report files. Nothing about visitors, chats or images is returned.
  - Results are cached until a file changes, and the browser may cache them for 5 minutes.
  - A missing file gives a helpful 404 ("Run: python src/evaluate.py") without a local path.
  - They count against the usage limits (120 per browser and 240 per IP per hour).
- **"Best epoch"** is computed the way Ultralytics picks it: the best 10% mAP50 plus 90% mAP50-95. It gives epoch 99, as in training.

**Frontend (`frontend/src/pages/AnalyticsPage.jsx`, `components/analytics/`)**
- **Layout:** headline tiles, then eight charts in two sections ("Model performance" and "The dataset"), and one filter row ("Focus on") at the top that switches the class-specific charts and highlights a class in the others.
- **Charts:**
  - Performance per class: grouped horizontal bars (precision, recall, mAP50), with only recall labelled.
  - What happened to each real defect: 100% stacked bars (found, missed, wrong class).
  - Choosing the confidence cut-off: three lines, the default cut-off marked, the best-F1 point marked, and a slider with a live readout.
  - How training went: four small line charts (three losses, and accuracy with the best epoch marked).
  - Boxes per class: stacked bars by split, with the class total at the end.
  - How big the boxes are: a box plot on a log scale (hand-drawn SVG).
  - Where the boxes are: a heatmap of box centres (hand-drawn SVG).
- **Design rules** (from the data-viz guide):
  - The first three slots of the validated categorical palette, with at most three series per chart. The palette check passes. It warns that aqua is a bit light on white, which the data tables underneath address.
  - One-hue blue ramp for the heatmap.
  - Hairline grid, 2px lines, thin rounded bars, 2px gaps between stacked segments.
  - A legend for every chart with two or more series.
  - Labels only where they help.
  - Text in ink colours, never in series colours.
  - A hover readout on every chart.
  - A data table under every chart, so no value depends on hover or colour.
- **Captions** are written from the data (for example "129 were missed and only 1 got the wrong class"), so they stay true when the model is retrained.
- **Code splitting:** the chart library is only downloaded when the tab is opened. The main bundle stayed at about 125 kB (compressed), and the Analytics code is a separate 133 kB chunk.
- **Library:** Recharts, as agreed. The box plot and the heatmap are hand-drawn because Recharts has neither.

**Checked**
- **Python tests:** 26 new, 141 in total. They cover:
  - the curve and history export (shape, the "all" series is the mean, column cleaning)
  - the dataset statistics on synthetic label files (counts, duplicates, area as a percentage, grid edges)
  - the endpoints (they match the CSV files, every defect counted exactly once, curve and error analysis agree on crazing recall at 0.25, missing files, cache refresh, limits, no visitor data in the response)
- **Browser test (`04-analytics.mjs`, 32 checks):**
  - three tabs, the charts code only downloaded on opening the tab
  - the headline numbers equal the API
  - all seven chart cards are present, Recharts draws eight charts, and every chart has a table
  - the slider readout equals the API's curve
  - the class focus changes the captions and counts exactly the crazing boxes
  - hover readouts on a heatmap cell and on a bar
  - no sideways scroll at 390 px, and no console errors
  - The full browser suite (four files) passes, and its cleanup removes every row it created.
- **Looking at the page found three bugs that the tests had missed**, all fixed:
  - **Outcome bars drawn from counts.** The "what happened" bars showed raw counts on a percentage axis (scratches at 47% instead of 94%), because a JavaScript spread overwrote the percentage key. The labels, tooltips and tables were right, so the text checks passed. The test now measures the drawn bar lengths.
  - **Clipped label.** The "best epoch" label was cut off at the right edge.
  - **Misleading axis ticks.** Training chart ticks were rounded (1.95 shown as "1.9").
  - Also added: a footnote that the flat precision at very high cut-offs is not meaningful, and a narrower drawing for the box-size chart so its text stays readable on a phone.
- **Mistakes in my own tests, fixed:** a race (the test read the tiles before the data had loaded), a stale check that still expected two tabs, a wrong grid expectation, and an area bug in the statistics script, caught the same way.
- **Test data left in your database:** my manual runs of the browser test left 51 zero-cost `analytics` usage records in the real database (the test's own API calls carried no browser id, and ids from direct runs were wiped by the next full run). I checked that all of them were from my testing, removed them, and fixed both causes. Every request the browser tests make now carries a remembered id, and ids from direct runs survive until the cleanup.

**Not done yet**
- The "App activity" section (usage over time, confidence in real use, inference time, AI cost). It needs real traffic to be meaningful.
- Recharts 3 marks `Cell` as deprecated. It still works, and can be replaced with a per-row `shape` later.
- The pass/fail checks cover numbers and structure, but a chart that looks wrong in a way no check anticipates still needs eyes on a screenshot (as happened here).

## Step 14: Development proxy (the API "not reachable" problem)

**The problem**
- Some browsers (for example the built-in browser of an AI tool that was asked to review the UI) block calls from one port to another: the page on port 5173 calling the backend on port 8000 failed with `ERR_BLOCKED_BY_CLIENT`.
- The suggested fix was a Vite proxy, which was added to `vite.config.js`. But the page never used it, because the setting that makes the app call `/api` (`VITE_API_URL`) had not been created. So the app kept calling port 8000 directly.
- If that setting was typed on the command line in Git Bash (`VITE_API_URL=/api npm run dev`), it breaks differently: Git Bash rewrites `/api` into the path `C:/Program Files/Git/api`, and the page tries to load `file:///C:/Program%20Files/Git/api/health`, which shows "API not reachable". I reproduced exactly that.

**What was checked first**
- The backend was healthy (`/health` returned the model on CUDA), and the proxy itself worked (`localhost:5173/api/health` returned the same answer).
- In Edge the running app connected normally, calling port 8000 directly.

**The fix**
- **`frontend/.env.development`** with `VITE_API_URL=/api`. It is read by `npm run dev` only (Vite reads it at startup, so restart the dev server). A file avoids the Git Bash path problem, and a production build does not read it.
- **The proxy in `vite.config.js` stays**, forwarding `/api/...` to `http://localhost:8000/...` and removing the `/api` prefix.
- **Result:** the page and the API share one address, so there is no CORS, and blocking browsers work.

**Checked** (on a separate dev server on port 5174, so the running one was not touched)
- The status light says "API connected (GPU)", and every call goes to `localhost:5174/api/...` and returns 200, including the Analytics data.
- The browser suite passes through the proxy (image upload, detection, charts, safe Markdown; the paid parts were skipped), and its cleanup removed everything it created.

**For deployment (added to the checklist)**
- `.env.development` only affects development. A production build falls back to `http://localhost:8000` unless `VITE_API_URL` is set when it is built.
- Two ways to deploy: set `VITE_API_URL` to the API's address (and allow that origin in the backend's CORS list), or serve the site and route `/api/*` to the backend with the `/api` prefix removed, as the Vite proxy does. The second avoids CORS, as in development.

**A cleanup note:** my diagnostic checks left 2 zero-cost usage records in the real database. I removed exactly those. The 14 other analytics records there are from the user's own browser.

## Step 15: UI redesign, page 1 of 4 (detection result)

**What this step is**
- The four mockups in `design/ui_mockps/` (read its README) become the real frontend, one page at a time.
- This step: the detection result screen, plus the shared header and footer it sits in.
- Next, in this order: start screen, chat, analytics. Those pages keep their old look for now.

**What changed**
- **Shared look:** colours, fonts and the dark top bar now come from the mockup's tokens (`index.css`). Tabs are now "Inspect", "Ask AI", "Model & data". The status pill reads "Model ready · GPU".
- **Class colours and names:** `classes.js` has the six colours from the mockup README and display names ("Pitted surface"). The snake_case names stay in code and API data.
- **New components** in `components/detect/`: `DetectionViewer`, `ResultCard`, `DetectionRows`, `WeakClassNote`.
- **Restyled in place:** `ConfidenceSlider` (now with a histogram) and `AiSummary` (adds Ask a follow-up and Copy).
- **Left alone on purpose:** `ImageViewer` and `DetectionList`, because the chat page still uses them.

**Nothing is hard-coded from the mockup**
- Image size, time, detections and confidence come from `/predict`.
- "Covers N% of image", "Top confidence", "Classes N of 6" and the histogram are computed from those detections.
- The warning ("Crazing is this model's weakest class... only 29%") reads recall per class from `/analytics/model`. It shows only for classes below `WEAK_RECALL`, and says "weakest" only for the lowest one. If the analytics call fails, the warning is just not shown.
- Two numbers are design choices, named in `classes.js`: `UNCERTAIN_BELOW` (0.35, below it a box is dashed and called low-confidence) and `WEAK_RECALL` (0.6, from the mockup README).

**Decisions to know about**
- Boxes are now HTML elements placed in percent of the image, not a canvas. Text stays sharp at any size.
- The three view buttons: "Boxes" shows numbered boxes, "Boxes + labels" (the default) adds class and confidence, "Original" shows none. The mockup does not say what each does.
- Zoom toggles between fit and full width. Download saves a PNG of the image with the chosen overlay.
- Tags of boxes that start at the same corner are stacked. Without that, one tag hides the other (found on the crazing example).
- "Ask a follow-up" opens the chat, but the chat starts empty. Carrying the image over belongs to the chat redesign.

**Checked**
- The browser tests were updated for the new labels, and the old canvas check became geometry checks: one box per list row, every box inside the image, Original hides the boxes, the warning shows for crazing.
- Free browser suite: all 4 files pass. Lint and build are clean. I also looked at screenshots: crazing, scratches, no results, and a 390 px phone (no sideways scroll).
- Not run: the paid parts (real Claude summary and chat), so the new Copy and follow-up buttons are untested with a real summary.

## Step 16: UI redesign, page 2 of 4 (start screen)

**What this step is**
- The start screen (`/`, before an image is chosen), from `design/ui_mockps/2_inspect_start.html`.
- Next: chat, then analytics.

**What changed**
- **New `components/start/StartScreen.jsx`:** upload area, "How it works", six example tiles, and a row of headline numbers with a link to Model & data.
- **`Dropzone` restyled in place.** The chat page uses it too, so its look changes there as well. The old `Examples` component stays for the chat page.
- **Class descriptions** ("Network of fine surface cracks") live in `classes.js`.
- **Fix found while checking:** the small uppercase label style overrode `normal-case`, so "mAP50" showed as "MAP50". It now sits in Tailwind's component layer, so utilities can override it.

**Nothing is hard-coded from the mockup**
- The tag on each example tile is that class's recall from `/analytics/model`.
- mAP50, precision and recall are the "all" row of the same response.
- "Test set": the image count is `images.test` from `/analytics/dataset`. The defect count is the sum of the outcome totals.
- "Up to 5 MB" comes from `MAX_BYTES`. The numbers row and the tags are left out if the analytics call fails.
- Two mockup facts are not in any API, so the wording is general: "200×200 px" became "trained on NEU-DET steel images", and "about 50 ms on GPU" became "in a fraction of a second".

**Checked**
- New browser checks compare the six tags, the three metric tiles and the test-set tile with the API, and check the link goes to `/analytics`.
- Free browser suite passes. Lint and build are clean. I looked at screenshots at 1280 px and 390 px (no sideways scroll). On the phone, the four tiles are two per row.
- Not run: the paid chat tests, which cover the new dropzone text in the chat. I updated their text check but could not run them.

## Step 17: UI redesign, page 3 of 4 (Ask AI)

**What this step is**
- The chat screen (`/chat`), from `design/ui_mockps/3_ask_ai.html`.
- Next: analytics (it also has the "Loading charts… forever when the API is unreachable" bug to fix).

**What changed**
- **New layout:** one framed panel. History sidebar on the left, the conversation on the right, with the message box at the bottom.
- **Sidebar:** chats are grouped Today / Yesterday / Earlier. Each shows a tile, the title, and "N detections · time" (or "no image"). Rename and Delete stay under the open chat.
- **Messages:** the user's question is a dark bubble, Claude's answer has an "AI" avatar. The image card (picture with its boxes, file name, cut-off, "Crazing ×2 · max 32%") sits inside the first question.
- **Under each answer:** source chips ("Based on: detector output", "Model metrics (test set)") and follow-up suggestions that were not asked yet.
- **Message box:** a paperclip to attach an image, a chip with the file name and a cross to remove it, a hint line, and a send button.
- **New:** `components/chat/AttachmentCard.jsx` and `components/ExampleStrip.jsx` (also used on Inspect).
- **Removed, no longer used:** `ImageViewer`, `DetectionList`, `Examples` and the viewer CSS.

**"Ask a follow-up" now carries the image**
- The link on Inspect passes the file and the detection result to the chat in the router state.
- The chat uses them as they are: the detector does not run again, and the chat is about the same saved analysis (the test checks both).

**One backend change**
- `GET /conversations` now includes, for each chat, a slim `detections` list (class and confidence only, no boxes). The sidebar needs it for "N detections".
- It is loaded with eager loading, so listing chats does not run one query per chat. A new pytest covers it (142 tests now).

**Decisions to know about**
- **Thumbnails are tinted tiles, not pictures.** The mockup shows real thumbnails, but the picture is deliberately never stored. The tile has the colour of the chat's most confident defect.
- **An image can only be attached before the first question.** The server ties the image to a chat when the chat is created. After that the paperclip is disabled, with a reason on hover. Changing this means a backend change.
- **A reloaded chat shows the card without the picture**, and says the picture itself is not stored.
- **"Based on" chips describe what Claude is given**, not a check of each sentence. They show the detector chip only when the chat has an image.
- **"Chats are kept for 90 days"** is still fixed text in the page, as before. It should come from the server setting at some point.
- **Counts use the 0.25 cut-off** (`CHAT_CONF` in `classes.js`), the same as the Inspect default.

**Bugs found while checking**
- The message box was cut off once a conversation got long (the grid row grew with its content). Fixed with a fixed row height.
- The paid test clicked the wrong button: on the empty chat, the first "crazing" button is now the suggestion "What is crazing?". The test now uses the exact name.

**Checked**
- New free test `05-chat-screen.mjs` (Claude replies mocked, detector and database real): sidebar groups and counts, the hand-off (one detection, same analysis id, picture loads, boxes inside it), message layout, follow-ups, paperclip and cross, phone layout.
- The paid chat test `02` was updated and passes with real Claude answers (reload, rename, delete, privacy between browsers).
- Lint and build clean. I looked at screenshots: a conversation, an attached image, the reloaded chat, and a 390 px phone.

## Step 18: UI redesign, page 4 of 4 (Model & data)

**What this step is**
- The analytics page (`/analytics`), from `design/ui_mockps/4_model_data.html`. Its tab is now called "Model & data".
- The loading bug listed in the mockup README ("Loading charts… forever") is fixed here too.
- This finishes the four-screen redesign.

**What changed**
- **Section menu** on the left (Model: Overview, Per-class results, What it misses, Confidence cut-off, Training. Dataset: Boxes per class, Box sizes, Box positions). A link scrolls to its card, and the card in view is highlighted. On a phone it becomes a scrolling row at the top.
- **Headline and lead:** "How good is the model?", with the test-image and defect counts taken from the API.
- **Key findings** (three cards), worked out in `findings.js` from the API data:
  - the weakest class and its recall, and the strongest;
  - missed defects versus wrong classes;
  - whether the default cut-off is close to the best F1.
- **Number tiles** with a meter bar under each value, drawn to scale.
- **Recall per class:** one row per class in its colour, bar = recall, black marker = precision. A dark hover readout gives recall, precision, mAP50 and the class's box count.
- **What happened to each real defect:** stacked rows in the same class order, with the missed share on the right.
- **Class filter** chips now carry the class colour and display name. Other charts show display names too.
- **Restyled to the new tokens:** the cut-off, training and dataset cards. The table toggle is now "▸ Show as table" with a hint on the right.

**The loading bug: four failures, found by simulating each**
- **API refuses:** already showed an error, but with no way to retry. Now each part (model, dataset) has a Try again button that loads just that part.
- **API never answers:** it used to wait forever. The analytics calls now give up after 15 seconds ("The API did not answer in time.").
- **Chart code cannot be downloaded:** the whole app went blank. Now a message with Try again, and the header and other tabs keep working. Try again reloads the page, because a browser remembers a failed or stuck module download.
- **Chart code hangs:** this was the reported "Loading charts… forever". After 10 seconds it now says it is taking longer than expected and offers Try again.
- New `LazyPage.jsx` wraps the lazy page, and `useFetch` now returns `retry`.

**Decisions to know about**
- **The two per-class charts are plain HTML rows, not Recharts**, as in the mockup. The other charts still use Recharts.
- **"Wrong class" is brown, not purple as in the mockup.** Purple is the pitted-surface colour, and a class colour should not also mean "wrong class".
- **The findings are rules, not text typed in.** If the data changes, the wording follows (for example "is mostly missed" only when recall is below 0.5). The thresholds are named constants (`WEAK_RECALL`, and 5 times for "misses dominate").
- **The charts' colours for non-class series** (training, cut-off curves, split) stay as the earlier palette, checked in Step 13.

**Checked**
- `04-analytics.mjs` was rewritten. It checks the findings text against numbers worked out from the raw API data (not the page's own code), the meter lengths, the recall bar lengths and marker positions, the stack lengths, the menu scrolling, class focus fading, and the hover readout.
- New free `06-analytics-errors.mjs` simulates all four failures and checks that Try again recovers.
- Lint and build clean. I looked at screenshots at 1440 px and 390 px.

## Step 19: CI with GitHub Actions (prepared; needs your repo steps)

**CI and CD in one picture**
- **CI** runs on every push and pull request: build, test, say pass or fail. This step prepares it.
- **CD** deploys after CI passes. It comes after the first manual deployment, not before (see the order below).
- Both are GitHub Actions workflows, in `.github/workflows/`.

**The order, and why**
- 1. Own repository on GitHub, then CI. CI does not need the cloud, and the tests already exist.
- 2. One manual deployment to AWS. It shows what CD must automate: the container, the database, the model weights, the `/api` routing, the secrets.
- 3. CD workflow, once step 2 works by hand. Writing it earlier would freeze guesses about a target that does not exist yet.
- 4. Costly checks (red-team, paid browser tests) as manual or scheduled workflows with the Claude key stored as a GitHub secret.

**What `ci.yml` does**
- **When:** every push to `main`, every pull request, and a "Run workflow" button. A newer push cancels the older run. The token is read-only.
- **backend job**
  - A guard step fails if the repository contains a `.env`, a database, model weights, the raw dataset, or text that looks like an Anthropic API key.
  - Python 3.13, with CPU-only PyTorch installed first (the default build with GPU libraries is several GB). `backend/main.py` imports torch and ultralytics, so even the stubbed tests need them.
  - `pytest -m "not model"`: the two tests that run the real detector are left out, because the weights are not in the repository.
- **frontend job:** Node 24, `npm ci` (exactly the locked versions), lint with warnings treated as failures (the code is warning-free now), build.
- **Left out on purpose:** the browser tests (the free ones call the real detector, so they need the weights), the paid tests, and the red-team test.

**One extra file:** `.gitattributes` keeps line endings as LF everywhere. Without it, Windows warns about every file on every `git add`.

**Your one-time steps**
- 1. **Create the repository on GitHub** (website, New repository). Name it for example `surface-defect-detection`. Choose **Private**. Do **not** tick "Add a README", ".gitignore" or a licence: the folder already has them.
- 2. **Make this folder its own repository.** Your home folder (`C:\Users\alexa`) is already a Git repository, and this project is only an untracked folder inside it. Running `git init` inside the project gives it its own history. The home repository is not changed.
  ```
  cd C:\Users\alexa\Desktop\Data\02_Projects\Surface_Defect_Detection
  git init -b main
  git add .
  git status
  ```
- 3. **Read the `git status` list before committing.** It should show about 140 files. It must not show `.env`, any `*.db` file, any `*.pt` file or `data/raw/`. (All of these are in `.gitignore`. I checked the list that would be committed: 137 files, nothing over 1 MB, no secrets.)
- 4. **Commit and push.**
  ```
  git commit -m "Initial commit"
  git remote add origin https://github.com/<your-github-user>/surface-defect-detection.git
  git push -u origin main
  ```
  If Git asks who you are, set a name and an email first. To keep your real address private, use the "noreply" address shown in GitHub under Settings, Emails.
- 5. **Watch the first run:** the Actions tab of the repository. The first run is the slowest (PyTorch is downloaded). Later runs use the cache.
- 6. **Make CI count:** Settings, Rules, New branch ruleset for `main`: require a pull request, and require the checks named `backend` and `frontend` (they only appear in the list after the first run). Caveat: on GitHub's free plan, these rules are only enforced for public repositories. If the page asks you to upgrade, CI still runs and shows red or green, but it cannot block a merge.
- 7. **Later, not now:** a repository secret `ANTHROPIC_API_KEY` for the manual red-team workflow. CI needs no secrets today.
- `.mcp.json` points to the Windows virtual environment, so the MCP server config only works on Windows. That is fine for the repository.

**If CI fails and your own tests pass**
- Suspect a file that exists only on your machine (weights, `.env`, the database, the dataset).
- Or a file name with different letter case: Linux is case-sensitive, Windows is not. I checked all 112 relative imports in the frontend and the Python modules for this, and found none.

**Checked (from a clean copy of exactly the files that would be committed, nothing from this machine)**
- The workflow file parses, and the steps I ran are the `run:` blocks taken out of it.
- **Guard step:** passes on the clean copy. It fails, as it should, on a committed `.env`, a `.db` file, and an API-key-like string.
- **Backend:** a brand-new Python 3.13 environment, the CPU-only PyTorch install from the workflow, then `pytest -m "not model"`: 140 passed, 2 deselected (the model tests).
- **Frontend:** `npm ci` (0 vulnerabilities), lint with warnings as failures, build.
- **Action versions:** checked against GitHub's public API. The v7 versions of `checkout`, `setup-python` and `setup-node` exist, run on Node 24 and keep the inputs the workflow uses.
- **Letter case for Linux:** 112 relative imports checked, none differ from the real file name.

**First run on GitHub (2026-11-30)**
- The repository was created (private) and pushed. CI run #1 on `main` (commit `ebd954d`) passed in 1 min 52 s.
- This is the first run on Linux. It settles what could not be checked locally: the OpenCV system library and the Linux CPU build of PyTorch both work.
- Ruleset `protect-main` created (pull request required, `backend` and `frontend` checks, no force push or deletion). GitHub does **not enforce** it on a private repository on the current plan, so we follow it by hand: branch, pull request, wait for green, merge. If the repository becomes public, check that it is then enforced.

## Step 20: Deployment, phase 1 of 5 (Docker and PostgreSQL, on your PC)

**The plan this belongs to** (approved with the defaults)
- One small AWS server: EC2 t3.small in Stockholm (`eu-north-1`; Ireland was the first plan, see Step 21), running three containers: Caddy (website + HTTPS), the API, and PostgreSQL. About $24 a month for AWS, before tax. Claude is billed separately.
- Phases: 1 prepare on the PC (this step), 2 secure the AWS account, 3 deploy by hand, 4 verify and operate, 5 CD.
- Still to decide or do before the site is public: the YOLO license (Ultralytics' AGPL-3.0 wants the whole service open-sourced, or a paid Enterprise License), a domain, and a lower Claude budget (planned: $0.50 a day).
- The AWS account exists: $100 credits, valid until 2 June 2027.

**What was built** (nothing here touches AWS)
- **`Dockerfile`:** the API. CPU-only PyTorch, the packages from `requirements-serve.txt` limited by `requirements-serve.lock` (exact versions), runs as a non-root user, one worker, health check. No weights and no secrets in the image.
- **`Dockerfile.web` and `deploy/Caddyfile`:** the built website served by Caddy. It forwards `/api` to the API with the prefix removed (like the Vite proxy), sets security headers including a Content-Security-Policy, caches hashed files for a year, returns a real 404 for a missing asset, and cuts off uploads over 6 MB.
- **`compose.yaml`:** web + api + db. Only the web port is published. Logs rotate. The weights are mounted read-only from `./models`.
- **Alembic migrations** (`alembic.ini`, `migrations/`, `backend/migrate.py`): the first migration creates the five tables. The API image runs `python -m backend.migrate` before it starts. On a server database the API refuses to start if it was not migrated, and it never creates tables itself. SQLite development is unchanged. This closes the "adopt Alembic before deployment" item from Step 10.
- **Tests:** the Python tests run on PostgreSQL too (`TEST_DATABASE_URL`, and the database name must contain "test" because every test empties the tables). New `tests/test_migrations.py`: the migration equals the models, runs twice safely, can be undone, a non-migrated server database refuses to start, and the server package list is a subset of the full one. 146 tests, on both databases.
- **CI:** the backend job also runs the tests on a PostgreSQL service and installs the pinned versions. A new `docker` job builds both images and starts the stack without weights.

**Measured**
- On CPU (PyTorch CPU build), detection took about 40 ms on this PC. A cloud server will be slower. That is not measured yet.
- Memory with the whole stack running and after 20 detections: API 472 MiB, PostgreSQL 25 MiB, web 13 MiB, about 510 MB in total. A 2 GB server is enough. A 1 GB one is not, because the operating system and Docker need around 400 MB.
- Image sizes: API 2.78 GB uncompressed (PyTorch is 809 MB of it), web 93 MB. Builds: 2.5 min for the API (cold), 1.3 min for both with the lock.

**Checked on this PC** (the stack running in Docker, real model, PostgreSQL)
- Migrations run on first start and do nothing on later starts. Data survives `docker compose down` and `up`.
- The model loads on CPU and `/api/health` works through Caddy. The prompt fingerprint (`f32b6f65e65a`) is the same as on Windows.
- All 6 browser test files pass through Caddy (paid parts skipped), with the Content-Security-Policy active: a blocked script or image would be a console error and fail the test.
- Rate limits cannot be fooled: three requests with fake `X-Forwarded-For` values were all stored under the same hashed address, and it matched none of the fake ones.
- Uploads: 5.5 MB gets the API's own "File too large" 413, 7 MB is cut off by Caddy (a browser shows a network error for that, but the page already blocks files over 5 MB).
- The API and the database cannot be reached from the host, only through the web container.
- CI's `docker` job, run locally with an empty models folder: the API says `model_loaded: false` without leaking a path, and the smoke test passes.
- CI's `backend` job steps, run on real Linux (a clean `python:3.13-slim` container, a clean copy of the committed files, the pinned versions, a PostgreSQL container): 146 passed on SQLite and 146 on PostgreSQL. This is the Linux run that Step 19 could not do.

**Found and fixed along the way**
- A bare Linux machine needs two system libraries for OpenCV (`libgl1` and `libglib2.0-0`). CI only installed one, and passed only because GitHub's runner already has the other. A clean Linux container run caught it. CI now installs both.
- Two tests assumed SQLite (the temporary file name, and the SQLite-only column fix). They now know which database they run on.
- Measuring "CPU only" by hiding the GPU with an environment variable did not work on Windows. The first numbers (1.3 GB memory) were from the GPU build and were thrown away. The numbers above are from the CPU-only build.
- Windows `curl` cannot read Git Bash's `/tmp` paths (it looked like a server failure). Use Windows paths in such tests.

**Not checked yet** (later phases)
- HTTPS with a real certificate, the real speed and memory on the AWS server, backups (and restoring one), memory limits per container, pushing the image to ECR, delivering the weights to the server.
- The ruleset's required checks (`backend`, `frontend`) do not include the new `docker` check yet. Rules are not enforced on a private repository anyway.
- The lock file needs a deliberate refresh when you want newer packages (how: README, "Run everything with Docker").

## Step 21: Deployment, phase 2 of 5 (securing the AWS account) and the license

**The license (done in this step)**
- **AGPL-3.0** for the public repository: `LICENSE` (the official text from gnu.org), a README "License" section, and a "Source code" link in the website footer (a test checks it; the footer first said "Source code (AGPL-3.0)", shortened in Step 23).
- Why: YOLO11 is AGPL-3.0 (the weights too, by default), and the AGPL asks that a network service offers its source to the people using it. The footer link is that offer.
- Ultralytics reads this as covering the whole service: the app, the Dockerfiles, the configuration and, where applicable, the weights. This is the vendor's reading, not legal advice.
- Still open: the repository is private until launch (make it public then, after a last look at the files and the Git history). Whether to publish the trained weights as a release asset is undecided. It would also let CI run the browser tests.

**What the account turned out to be** (found on 2026-12-27, when starting the checklist; the first version of this step assumed the classic console and was wrong)
- The account uses AWS's **new sign-up experience**: Projects, Team, AWS Settings. You sign in with an individual **AWS Builder ID**, not as a root user. So the classic items (root MFA, root access keys, "IAM user and role access to Billing", an IAM admin user, a Budgets alert) do not apply as written.
- IAM, Security credentials says "Feature unavailable... activate advanced features". Activating them needs the **Paid** plan and **cannot be reversed**. It makes the account part of an AWS Organization: you set a root email and password for a management account, the project becomes a member account, an IAM Identity Center instance is created, and project spend limits are removed.
- **Free plan:** AWS applies the credits and does not bill you. It ends after 6 months or when the credits run out (the console showed 158 days left on 27 December, so 2 June 2027). Then the account is suspended unless you upgrade, and 90 days later it is deleted.
- **Spend limits** (a hard cap: the project pauses, the data is kept for 90 days) exist only on the Paid plan. The minimum is the greater of $20 or an estimate of your spend, and credits are not subtracted from it.
- Credits: $100 now, up to $100 more by completing console activities. At about $25 a month, $100 lasts about 4 months.
- Which services the Free plan allows: no list exists. The console tags what is not included ("Available with advanced features", "Available on a paid plan"). The simplified IAM menu shows Roles, Policies, IAM users and Root access management, but no Identity providers. That matters for phase 5 (GitHub signing in with OIDC).

**Decisions (revised)**
- **Stay on the Free plan for now.** It cannot bill you, which is a stronger guard than a budget alert. So there is no Budgets step.
- **Do not click "Upgrade account" and do not activate advanced features yet.** Revisit when one of these happens: (1) a service we need is tagged as unavailable, then upgrade to Paid (check in the upgrade dialog that the credits stay), (2) the credits are nearly used, around April 2027, then upgrade or earn more credits and set a project spend limit at the same time (about $40), (3) phase 5: signing in from GitHub with OIDC needs an IAM identity provider, which the simplified IAM does not show. Then either activate advanced features (irreversible, creates the Organization, plan it) or keep deploying by hand.
- The AWS Builder ID is the key to everything: secure it (passkey, a second device, a recovery email).
- **Region: Europe (Stockholm), `eu-north-1`.** AWS assigns a project's Region from the country in the contact address at sign-up (one of seven) and does not let it change. Changing the contact address does not move it, and another Region needs advanced features (Paid, irreversible) or a new account. The plan said Ireland, which is not possible here. Stockholm is an EU Region, so the data stays in the EU. `t3.small` costs about $0.0216 an hour there (about $15.8 a month, from comparison sites), so the monthly total is about $24.

**Your checklist (revised)**
- [x] **Builder ID security:** one authenticator app (TOTP) registered on 2026-12-27. A second device was declined for now. The fallback is then the recovery email and phone, so verify the phone number and turn on the authenticator app's cloud backup.
- [x] **Test it:** signing out and in again with the authenticator code works.
- [x] **Phone number:** verified.
- [ ] **Team:** only you. Do not invite anyone.
- [x] **Billing:** Free plan, "No charges while on the free plan", $100.00 credits, plan ends 2 June 2027. The credit expiry date itself was not shown (the credits amount is a link, click it to see).
- [x] **Service check:** EC2 (the launch page opens, default `t3.micro` marked "Free tier eligible"), S3, ECR, Systems Manager, Route 53 and CloudWatch all open with no paid-plan banner. AWS's page "Supported AWS services for Sign up for AWS (new)" lists EC2, ECR, S3, Systems Manager, IAM, Route 53, CloudWatch, VPC and Budgets as supported (excluded: S3 Access Grants, EC2 Capacity Blocks). Organizations is not supported. Do not click "Enable the new experience" in Systems Manager.
- [ ] **Calendar:** 1 April 2027 "AWS credits check", 1 May 2027 "free plan ends 2 June: upgrade or let it close".

**Domain** (to buy at the start of Phase 3, no need earlier)
- Registrar: Cloudflare Registrar sells at wholesale cost (about $10 to $12 a year for `.com` and `.dev`, free WHOIS privacy). The domain must then use Cloudflare's free DNS. Porkbun is the close second, about $11 to $13, with ordinary DNS. Route 53 costs more (about $17 for `.dev`) plus $0.50 a month for the DNS zone. Prices are from comparison sites. Check them live.
- `.dev` is HTTPS-only (browsers force it), which suits this site, and it signals a developer project. `.com` is more familiar.
- DNS: one `A` record to the server's fixed IP. If using Cloudflare, keep the record "DNS only" (grey cloud), so Caddy can get its own certificate.
- Names that looked unregistered in the registries' public lookup (not a purchase guarantee, a registrar may show a premium price): `surfacedefects` (`.dev` and `.com`), `steeldefects` (`.dev` and `.com`), `defectlens.dev`, `steelscan.dev`, `surfaceinspect.dev`, `neudet.dev`, `defectscan.dev`. Taken: `defectlens.com`, `steelscan.com`, `surfaceinspect.com`, `steelcheck.dev`, `surfaceai.dev`.

**Not checked yet**
- ~~`t3.small`~~ checked: EC2, Instance types lists it as Free tier eligible (true), 2 vCPUs, 2 GiB, x86_64, $0.0216 per hour (Linux). The EC2 menu has Security Groups, Elastic IPs, Key Pairs and Volumes. Credits cover it, so no out-of-pocket cost on the Free plan: about $0.52 a day for the server, about $24 a month for everything.
- Whether the simplified IAM can create an OIDC identity provider (the menu did not show Identity providers). Needed for phase 5.
- Whether the launch wizard offers an IAM role for the instance (the menus for Security Groups, Elastic IPs and Volumes exist). Also whether credits cover the public IP and the disk: after the first day, Billing, Cost by project should show "Credits remaining" down by about $0.80.
- The credit expiry date.
- The first run of the `docker` CI job on GitHub (it ran locally and in a clean Linux container only for the backend job).

## Step 22: Deployment, phase 3a of 5 (the server scripts, tested without AWS)

**What this step is**
- Everything needed to put the app on one AWS server, written and tested on the PC. Nothing was created in AWS.
- Phase 3b (you, in the console, following `deploy/RUNBOOK.md`) uses these files. It has two stop points: before the server starts (it uses credits), and before the repository goes public.

**What was built** (`deploy/`, plus `compose.prod.yaml`)
- **`compose.prod.yaml`:** production settings on top of `compose.yaml`. Memory limits (1000 + 350 + 128 MB, for a 2 GB server). `web` and `api` run read-only, with all Linux capabilities dropped (`web` keeps only the one for ports 80 and 443) and no new privileges. Tested with the real stack: it starts, answers `/api/health` and runs a real detection, with the API at 540 of 1000 MiB.
- **`release.sh` (your PC):** builds both images for amd64, pushes them to ECR, and uploads a small "bundle" (compose files and these scripts) to S3 with its checksum. It refuses to run unless you are on `main`, with nothing uncommitted, at the same commit as GitHub's `main` (the one CI tested). The tag is the 12-character commit id.
- **`upload-model.sh` (your PC):** uploads the weights with their SHA-256.
- **`surface-deploy <tag>` (server):** a small, stable first stage. It downloads the bundle, checks its checksum and refuses paths that climb out of the folder, then hands over to the bundle's own `apply-release.sh`. So a release can change how it deploys without anyone updating the server.
- **`apply-release.sh`:** one deploy at a time (a lock). It writes the `.env` from Parameter Store, logs in to ECR, downloads the weights and checks them against their checksum, pulls the images, starts them, and waits until the API is healthy **and the model is loaded**. If that fails it goes back to the previous release's images. It never builds anything on the server. It does not undo database migrations (migrations must stay additive).
- **`render-env.sh`:** the only place secrets are written: a file only root can read. Only whitelisted names are accepted, and a value with characters like `$`, quotes or spaces is refused, so a value can never become a command.
- **`server-setup.sh`:** one-time setup of Amazon Linux 2023: Docker, Docker Compose **v2.39.4** (pinned, with its published SHA-256, the same version the scripts are tested with), 2 GB swap, automatic security updates, log rotation, the deploy command and the backup timer. It has a `--dry-run` and refuses other systems.
- **`backup.sh` + systemd timer, `restore.sh`:** a nightly `pg_dump` to S3 (a tiny dump is refused). `restore.sh check` restores the newest backup into a temporary database and compares it with the live one. `restore.sh replace` replaces the live data and needs a long confirmation flag.
- **`iam/`:** least-privilege policies as files (server role, image-pusher user, TLS-only bucket policy, lifecycle rules) and `render-policy.sh`, which fills in the placeholders so you cannot mistype an account number.
- **`RUNBOOK.md`:** every console step in order, everyday operations, troubleshooting, teardown.

**How it was tested**
- `deploy/tests/run.sh`: 75 checks of the real scripts on **Amazon Linux 2023** (a container), with a fake `aws`, `docker` and `curl`. It covers: a normal deploy, a second deploy that does not download the weights again, a release that never becomes healthy (it goes back), weights with a wrong checksum, two deploys at once, a tampered bundle, an unsafe bundle, the Region found from the metadata service, the setup dry run on the wrong OS or an ARM machine, a backup and a failed backup, the policy helper, and the whole round trip `release.sh` then `surface-deploy`.
- I broke the scripts on purpose, eight ways (no rollback, no checksum check, no value check, no path check, no lock, a world-readable `.env`, and so on). The tests failed every time.
- `deploy/tests/backup-restore-integration.sh`: a real backup of a real PostgreSQL 17, a restore into a scratch database, the live data destroyed, then restored: same row counts, same content, foreign keys intact. Only S3 is faked. CI runs it on every push.
- `tests/test_deploy_files.py` (Python): the IAM policies have no wildcard actions, the server cannot push images or write to the app bucket, the pusher can only push to the two repositories, hardening and memory limits stay in `compose.prod.yaml`, every variable `compose.yaml` needs is written by `render-env.sh`, files have Unix line endings, no account number or key is in the files.
- `shellcheck` is clean. CI has a new `shell` job (shellcheck and `run.sh` on Amazon Linux), and the `docker` job now runs the production settings and the backup and restore test.
- Full Python suite: 197 passed (15 skipped on Windows: the `bash -n` syntax checks run on Linux in CI).

**Bugs found while testing**
- A real race in the unsafe-path check: `tar -tzf | grep -q` under `pipefail` can report failure when `grep` quits early, so an unsafe bundle could have slipped through. Fixed by capturing the list first. (shellcheck found it.)
- The scripts relied on the AWS CLI knowing its Region. On the server they now ask the metadata service, and a test covers it.
- The runbook order: the DNS record must exist before the first start, or Caddy's certificate requests fail repeatedly and Let's Encrypt can block the domain for an hour.
- Windows does not keep Linux "executable" flags in a tar file, so no script relies on them: everything is run as `bash <script>`.
- In the PowerShell terminal `bash` is the WSL launcher and fails. The scripts must run from Git Bash (the runbook says so).

**Not checked yet** (only possible in phase 3b)
- The real AWS side: that the simplified IAM lets us create the role, the user and the key; that credits cover the IP address and the disk; Session Manager; Let's Encrypt for the real domain (HTTPS is tested locally only up to the port).
- Docker Compose v2.39.4 and the Docker package on a real Amazon Linux server: the setup was tested as a dry run and its logic in a container, not by running Docker inside it.
- Real speed and memory on a `t3.small`.

**First run on GitHub: two checks failed (`shell` and `docker`), both were bugs in my tests, not in the deploy scripts**
- `shell`: my fake `aws`, `docker` and `curl` were not executable on GitHub. Windows does not record the executable flag in Git, so a file checked out on Linux has none. On the PC, Docker Desktop makes every file look executable, which hid it. I reproduced it by running the tests on files with mode 644 (12 of them failed), then made the tests copy the fakes and `chmod +x` them themselves.
- `docker`: the backup and restore test had the same problem with its fake `aws`. It also did not set a Region: after I made the scripts find the Region themselves (from the metadata service), I did not re-run that test, so on a runner with no metadata service `backup.sh` stopped. I fixed both and re-ran the CI step from a Linux container, with 644 files, against a stack started the way CI starts it.
- The lesson, now in the run-tests skill: after changing any script, run BOTH deploy tests again (`run.sh` and the backup and restore test), and try them on files without the executable bit. All scripts are called as `bash <script>`, so none needs the flag.

## Step 23: Deployment, phase 3b of 5 (the app is live on AWS)

**Result (2026-12-28 and 29):** https://surfacedefects.dev is live on one `t3.small` in Stockholm. HTTPS works, `/api/health` reports `model_loaded: true`, a detection, a real Claude summary and chat all work, and chats survive a page reload and a server reboot.

**What was created** (names with random parts are in the AWS console, not here)
- **Domain:** `surfacedefects.dev` at Cloudflare ($8.20 the first year, $12.20 renewal on 28 Dec 2027, auto-renew on, WHOIS privacy on). One `A` record to the server's Elastic IP, "DNS only" (grey cloud) so Caddy can get its own certificate. No ICANN verification email was needed: the status is Active.
- **S3:** two private buckets (app: weights and release bundles; backup: nightly dumps, deleted after 30 days). Public access blocked, SSE-S3, a bucket policy that refuses plain HTTP.
- **ECR:** `surface-api` and `surface-web`, tags mutable, scan on push, lifecycle keeps the 5 newest images.
- **IAM:** role `surface-server-role` (can pull images, read the app bucket and `/surface/*`, write only `postgres/` in the backup bucket) and user `image-pusher` (can push to the two repositories, upload `models/` and `releases/`, read one parameter). The access key is on the PC only, profile `surface-defects`.
- **Parameter Store:** seven `/surface/*` parameters (three SecureString). The default KMS key was enough: no extra `kms:Decrypt` line was needed.
- **Anthropic:** workspace `surface-prod` with a $15 monthly limit and a server-only key that expires on 31 Dec 2027.
- **Server:** security group with ports 80 and 443 only (no SSH, no key pair), Amazon Linux 2023 x86, 30 GiB encrypted gp3, IMDSv2 only with hop limit 1, termination protection, standard CPU credits, an Elastic IP. Access is through Session Manager.

**Release and checks**
- `upload-model.sh`, then `release.sh` (tag = commit id), then on the server `server-setup.sh` and `surface-deploy`. First deploy took under 3 minutes: "running and healthy".
- Before the repository was made public, all 14 commits were scanned: no keys, no `.env`, no account number or email, no large files (commits use the GitHub noreply address).
- On the server with the model loaded: 857 MB used of 1909 MB, swap untouched.
- Backup: a manual run uploaded a dump; `restore.sh check` restored it and the row counts matched the live database. The reboot test passed.

**Bugs found on the real systems (all fixed, runbook updated)**
- Git Bash rewrote `/surface/APP_BUCKET` into a Windows path, so the AWS CLI asked for a parameter named `C`. `release.sh` and `upload-model.sh` would have failed the same way. They now set `MSYS_NO_PATHCONV=1` for that call.
- `release.sh` pushed all image layers, then got `403` on the manifest `HEAD` request: `image-pusher` needed `ecr:BatchGetImage`. Added (still only for the two repositories) and the policy test updated.
- The ECR lifecycle form's default rule would have deleted images after 1 day: changed to "image count more than 5".
- A pasted command picked up a terminal paste marker (`[200~`): retype it.
- `release.sh` correctly refused to run with uncommitted changes (a policy fix had to go through a pull request first).

**Small interface changes after the first look at the live site** (checked on the PC before deploying)
- The footer reads "... Source code" (the link text no longer says AGPL-3.0). The header's "Model ready · CPU" chip is gone, so nothing in the header shows when the API is down (each page still shows its own error). The active tab's line is 4 px instead of 2. The "See how the model performs" card is light grey (#8d8d8d). Chat history subtitles no longer show the time (`2 detections`, `no image`).
- Browser tests updated: they waited for the chip, so they now wait for the page menu; the footer, sidebar and header checks are exact, and new checks cover the tab line, the card colour and the missing chip. All pass.
- These reach the public site only with the next `release.sh` and `surface-deploy`.

**Decisions**
- Stay on the Free plan. About $0.80 a day against $100 of credits: decide on upgrading around 1 April 2027.
- The Anthropic workspace is in the United States and cannot be moved, so chat text is processed there (the README says so).
- Deploys stay manual (PC: `release.sh`, server: `surface-deploy`). Phase 5 (deploy from GitHub) needs an IAM identity provider that the simplified IAM does not show.

**Still to do**
- Calendar: rotate the Anthropic key around 15 Dec 2027; credits check on 1 April 2027.
- Day-2 check of the credit burn in Billing (expect about $0.80 a day).
- Optional: DNSSEC at Cloudflare; an alarm when the site is down; delete the `image-pusher` access key if releases move to GitHub.

## Step 24: Observability, part 1 of 3 (usage report on the server)

The project's evals are the detector metrics (Step 3) and the red-team test (Step 10, pattern checks, run by hand). Observability was thin: the `usage_events` table existed but nobody could read it on the server. This step makes it readable. Part 2 is an uptime alarm, part 3 a chat quality eval.

**What was built**
- `backend/usage_report.py` now prints: requests per endpoint (today, last 7 days), AI spending today against the daily budget, a per-day table for 14 days, the AI cost of the last 30 days (usage events are deleted after 30 days, so that is everything there is), the average tokens and cost of one chat message and one summary, AI requests per prompt version, and how many distinct browsers and IP addresses used the app.
- Counts only: no browser ids, no IP hashes and no chat text are ever printed.
- `deploy/usage.sh` runs it inside the `api` container. On the server: `sudo bash /opt/surface/current/deploy/usage.sh`. It reaches the server with the next release.
- Not included: rate-limit refusals (a refused request is never recorded) and anything public on the site.

**Checked**
- `tests/test_usage_report.py` (6 tests): empty database, totals and averages, failed calls leave the averages alone, prompt versions, per-day rows, and visitors counted but never named.
- `deploy/tests/run.sh` on Amazon Linux: 77 checks pass (2 new: refuses before the first deploy, runs the report in the api container).
- Run against the local database: prints correctly.

**Still to do**
- After the release: run it once on the server and compare the cost with the Anthropic console and Billing.
