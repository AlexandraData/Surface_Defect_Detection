# Browser (end-to-end) tests

These tests drive a real browser through the real app: they click, type, reload and check what the page shows.

| File | What it checks |
|---|---|
| `01-detect-and-summary.mjs` | start screen (every number equals the API), detection screen (a box per list row, boxes inside the image, view buttons, the "often missed" warning), confidence slider, AI summary card, tabs and routes, phone layout |
| `02-chat-history.mjs` | saved chats: create, reload, continue, rename, delete, privacy between browsers, phone layout |
| `03-safe-markdown.mjs` | a hostile answer (image, link, script, raw HTML) is shown harmlessly. Mocked, so free. |
| `04-analytics.mjs` | the Model & data page: the headline, findings and tiles equal what the API says, the drawn bar lengths and marker positions, the section menu, class focus, the cut-off slider, hover readouts, tables, phone layout. Free. |
| `05-chat-screen.mjs` | the Ask AI screen without spending anything (Claude replies are mocked; the detector and database are real): sidebar groups and counts, the hand-off from Inspect (same image, same analysis, no second detection), message layout, follow-up suggestions, paperclip and cross, phone layout. Free. |
| `06-analytics-errors.mjs` | the Model & data page when things fail (API refuses, API silent, chart code blocked, chart code stuck): a message and Try again, never a blank page or an endless "Loading". Free, every failure is simulated. About 40 s. |

## Run them

1. Start the app: the backend (`.venv\Scripts\uvicorn backend.main:app --reload` from the project root) and the frontend (`npm run dev` in `frontend/`).
2. In `frontend/`: `npm run e2e`

The runner checks that both servers are up, runs all the files, and then **deletes the data they created** (`cleanup.py`, by browser id, nothing else). You can also run one file on its own (`node e2e/04-analytics.mjs`): its browser ids are remembered, and the next `npm run e2e` (or `cleanup.py`) removes its data too.

## Good to know

- **They use the real local backend and database**, so they write real rows (removed afterwards by `cleanup.py`). If a run is interrupted, clean up by hand: `.venv\Scripts\python frontend\e2e\cleanup.py` from the project root.
- **They cost a few cents.** `01` makes one real summary call and `02` about five real chat calls. `E2E_SKIP_PAID=1 npm run e2e` skips the paid parts (`02` is skipped completely).
- **They count against the usage limits** (per IP and per browser, see the README), like any visitor would.
- **Browser:** Microsoft Edge by default. For Chrome: `E2E_BROWSER_CHANNEL=chrome`. The address can be changed with `E2E_BASE_URL` and `E2E_API_URL`.
- **Screenshots** go to `e2e/screenshots/` (git-ignored).
- They are **not** run by `pytest`. The Python tests (`tests/`) need no servers and no money.
