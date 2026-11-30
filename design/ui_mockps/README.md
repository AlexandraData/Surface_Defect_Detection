# UI redesign mockups: Surface Defect Detection

Static HTML mockups for the React app (Vite, `localhost:5173`). Open any `.html` file in a browser to view it. Keep all files in the same folder: every mockup loads `base.css`, and screens 2–4 also load `steel.js`.

| File | Screen | Route in the app |
|---|---|---|
| `2_inspect_start.html` | Start screen: upload, how it works, examples, key metrics | `/` (no image yet) |
| `1_detect_result.html` | Detection result: viewer, result card, detections, slider, AI summary | `/` (after detection) |
| `3_ask_ai.html` | Chat: conversation list, image attached in the chat, composer with attach button | `/chat` |
| `4_model_data.html` | Analytics: section menu, key findings, KPIs, per-class charts | `/analytics` |

## Notes for implementation

- **Placeholders:** the steel textures (SVG `feTurbulence` in `steel.js` and inline in `1_detect_result.html`) stand in for the real images. Use the real files in `public/examples/` and the real uploaded image instead.
- **Design tokens:** these are the CSS variables at the top of `base.css`. The class colours below were checked for colour-blind separation. Use them everywhere a class appears (boxes, list dots, filter chips, charts).
  - crazing `#E5484D`
  - inclusion `#3E63DD`
  - patches `#E5600F`
  - pitted_surface `#8E4EC6`
  - rolled-in_scale `#30A46C`
  - scratches `#D6A100`
- **Display names:** "Crazing", "Inclusion", "Patches", "Pitted surface", "Rolled-in scale", "Scratches". Keep the snake_case names only in code and API data.
- **Fonts:** Inter for the interface and a monospace font for numbers (the mockups use DejaVu Sans Mono; JetBrains Mono or IBM Plex Mono would also work).
- **Real data:** the metrics in the mockups come from the app's analytics data (test set). The detection-screen values (32% / 27%, 46.5 ms) come from the crazing example. Wire everything to the API; nothing should be hard-coded.
- **Keep existing behaviour:** the confidence slider still filters on the client (one request at 0.05), the "Show as table" toggles stay under every chart, and the demo disclaimer stays in the footer.
- **Bug to fix along the way:** Analytics stays on "Loading charts…" forever when the API is unreachable. Show an error with a retry button, the same way the chat page does.
- The detection-screen warning ("Crazing is this model's weakest class…") should use that class's recall from the analytics data. Show it only for classes with low recall (for example below 0.6).
