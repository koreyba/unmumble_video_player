# Unmumble Subtitle Companion (Chrome Extension MV3)

A Manifest V3 Chrome extension for learning English from streaming movies and series (built for `ex-fs.net` and compatible HTML5 `<video>` + WebVTT players) with instant contextual DeepL translation and one-click saving to [unmumble.online](https://unmumble.online).

## Features

- **Interactive Subtitle Overlay (Shadow DOM):** Hides duplicate native captions and renders crisp, hoverable word tokens directly over `<video>` in both windowed and fullscreen modes.
- **Words & Multi-Word Phrases:** Click a single word or drag / `Shift+click` across words (e.g. phrasal verbs and idioms) — playback auto-pauses and resumes cleanly on dismiss.
- **Contextual DeepL Translation:** Sends the selected term + full active subtitle line as DeepL `context` (auto-routing `:fx` Free and Pro keys) with in-session caching.
- **Google / Unmumble One-Click Sync:** Uses your existing Google-authenticated session on `https://unmumble.online` to detect already-saved phrases and save new words with movie context (`POST /api/phrases`).
- **Local `.srt` / `.vtt` Fallback:** Load a local subtitle file directly onto any supported video when English subtitles are missing on the site.
- **Shortcuts:** `R` replay current subtitle line · `S` toggle subtitles · `Esc` close popover & resume.

## Install in Chrome (Unpacked)

1. Install dependencies and build:
   ```bash
   npm install
   npm run build
   ```
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the `dist/` folder of this repository.
5. Click the **Unmumble Subtitles** extension icon in the Chrome toolbar:
   - Sign in with Google on `unmumble.online` (if not already signed in).
   - Paste your DeepL API key (saved locally only in `chrome.storage.local`).

## Development & Tests

```bash
npm run typecheck
npm run lint
npm test
npm run build
```
