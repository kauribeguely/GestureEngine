# GestureEngine (this repo) — Agent Notes

## Project shape

- Pure browser code (no bundler): `GestureEngine.js` + optional `GestureDetector.js`, loaded via `<script>` tags.
- Runs best from a local web server (camera + `fetch` require `http://localhost` or HTTPS). This repo is often served via XAMPP under `htdocs`.
- Demo/utility pages are plain HTML files (examples, recorder, mapper, etc.).
- Data files are JSON and expected to be fetch-accessible (e.g. `gestures.json`, `emojis.json`, `emoji_mappings.json`, `capabilities.json`).

## Coding conventions

- Keep everything compatible with a single-file `<script>` global environment:
  - Avoid ES modules/imports.
  - Export globals via `window.*` (e.g. `window.GestureEngine`, `window.GestureDetector`).
- Prefer small, surgical edits. Do not introduce new dependencies unless explicitly requested.
- When editing hand landmark math, be mindful of mirroring:
  - `_processResults()` mirrors landmark `x` once (`x = 1 - x`) for “physical” DOM alignment.
  - `_renderOverlay()` mirrors again for canvas draw coordinates (`(1 - lm.x) * w`) to match the video draw. Avoid “double mirroring” mistakes when adding new overlay visuals.
- Keep user-facing debug visuals consistent with the current palette:
  - Cyan for “Left/true/active” accents
  - Orange for “Right/false/inactive” accents
  - Magenta for “measurement/overlay” accents

## Gesture detection defaults

- If `GestureDetector.js` is loaded, `GestureEngine` will auto-enable saved-gesture detection and load `gestures.json` by default.
- Override the JSON path with `new GestureEngine('my_gestures.json')`.
- Disable detection with `new GestureEngine(null)` or `new GestureEngine(false)`.

## Updating repo metadata

- When adding or changing outputs on `liveState` (new fields, new gesture outputs), also update `capabilities.json` to match.

## Quick sanity checks (local)

- JS syntax: `node --check GestureEngine.js` and `node --check GestureDetector.js`
- JSON validity: `Get-Content capabilities.json -Raw | ConvertFrom-Json | Out-Null`
- Browser run (typical): start Apache in XAMPP and open a page like
  - `http://localhost/test/gestureengine/gesture_debug.html`

