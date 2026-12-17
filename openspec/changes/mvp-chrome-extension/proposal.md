# Proposal

## Why

Watching English movies and shows in Chrome on sites like `ex-fs.net` renders subtitles via native `<video>` `<track>` elements that cannot be clicked, translated in context, or saved to a learner's vocabulary. Converting this repository into a Manifest V3 Chrome extension lets learners click words or drag-select phrases directly over embedded HTML5 video players (windowed or fullscreen), translate them via DeepL with sentence context, and save them straight into `https://unmumble.online` using their existing Google sign-in session.

## What Changes

- Replace the Tauri desktop player scaffold with a Manifest V3 Chrome extension built with React, TypeScript, and Vite (`dist/` ready to load unpacked or package).
- Add an HTML5 `<video>` + `TextTrack` content script injected with `all_frames: true` and `match_about_blank: true` targeting `ex-fs.net` (including its `src`-less `about:blank` Venom/HLS player iframe and sibling player iframe hosts) plus support for loading a local `.srt`/`.vtt` file when a video lacks English subtitles.
- Render interactive clickable subtitles inside an isolated Shadow DOM overlay (suppressing duplicate native `::cue` pixels while preserving player track menus and fullscreen visibility).
- Add contextual DeepL `/v2/translate` lookups executed from the stateless MV3 background service worker (auto-routing `:fx` Free vs Pro keys, passing full subtitle line as `context`, and caching session translations).
- Integrate `https://unmumble.online` directly from the background service worker using the learner's active Google-authenticated Chrome session (`GET /api/me`, `GET /api/phrases`, `POST /api/phrases`), with one-click sign-in redirection when disconnected.
- Add a clean extension toolbar popup for managing Unmumble account status, DeepL API key (stored locally in `chrome.storage.local`), target language, subtitle font size, auto-pause toggle, and extension enable/disable state.

### Out of Scope (Deferred Beyond MVP)

- Dual simultaneous subtitle tracks (e.g., EN + RU rendered together) and searchable full transcript sidebars.
- Site-specific scrapers for canvas-rendered or hardcoded image subtitles.
- Chrome Web Store submission assets, marketing screenshots, and store publishing automation.
- Any backend changes to `https://unmumble.online`.

## Capabilities

### New Capabilities
- `video-subtitle-bridge`: Detecting HTML5 `<video>` elements across regular and `about:blank` iframes, observing active `TextTrack` cues, suppressing duplicate native `::cue` rendering, staying mounted inside native fullscreen containers, and supporting optional local `.srt`/`.vtt` upload.
- `interactive-subtitles`: Isolated Shadow DOM subtitle overlay with word tokenization, single-word click and multi-word phrase selection, auto-pause/resume around lookups, subtitle visibility toggle, and line replay hotkeys.
- `contextual-translation`: Stateless MV3 background DeepL `/v2/translate` client with sentence context, automatic Free/Pro endpoint routing, in-session caching, and anchored translation popover states.
- `unmumble-sync`: Background integration with `https://unmumble.online` via the user's Google-authenticated browser session (`GET /api/me`, `GET /api/phrases`, `POST /api/phrases`) for account status, duplicate detection, and saving words/phrases with context.
- `extension-settings`: Extension toolbar popup and `chrome.storage.local` persistence for DeepL API key, target language, subtitle appearance, auto-pause, and enable/disable controls.

### Modified Capabilities
<!-- None — greenfield pivot to Manifest V3 Chrome extension. -->

## Impact

- **Repository structure**: Pure TypeScript + React + Vite Manifest V3 extension (`public/manifest.json`, `public/icons/`, `src/domain/`, `src/shared/`, `src/ports/`, `src/background/`, `src/content/`, `src/popup/`). Removes `src-tauri/` and desktop-only adapters.
- **Browser permissions**: `storage` permission; scoped `host_permissions` for `https://unmumble.online/*`, `https://api-free.deepl.com/*`, and `https://api.deepl.com/*`; scoped `content_scripts` matches for `ex-fs.net` and its embedded player iframe origins.
- **External APIs consumed (zero backend changes)**:
  - `https://unmumble.online/api/me`, `/api/phrases`, `/login`
  - `https://api-free.deepl.com/v2/translate` and `https://api.deepl.com/v2/translate`
