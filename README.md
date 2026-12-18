# Unmumble Subtitle Companion (Chrome Extension MV3)

A Manifest V3 Chrome extension for learning languages from HTML5 web videos with instant contextual DeepL translation and one-click saving to [unmumble.online](https://unmumble.online).

## Features

- **Works Everywhere + Per-Site Toggle:** Active by default on all HTML5 video websites (including YouTube, Plyr, Video.js, PlayerJS, and embedded iframe players) with a one-click **This site** toggle and an **Enable all** reset in the popup.
- **Interactive Subtitle Overlay:** Replaces duplicate native captions with crisp, hoverable word tokens directly over HTML5 `<video>` in both windowed and fullscreen modes.
- **Words & Multi-Word Phrases:** Click a single word or drag / `Shift+click` across phrases (e.g. phrasal verbs and idioms) — playback auto-pauses and resumes cleanly on dismiss.
- **Contextual DeepL Translation:** Translates the selected word or phrase using the surrounding subtitle context (quality-optimized DeepL model, auto-routing Free `:fx` and Pro keys) plus optional full-line translation.
- **Google / Unmumble One-Click Sync:** Uses your existing Google-authenticated session on `https://unmumble.online` to detect already-saved phrases and save new words with their video sentence context.
- **Customizable Subtitles & Navigation:** Resize subtitle width from left/right edges, adjust font size (14–64px), backdrop opacity (0–100%), text color (white / yellow / black), lock position with Freeze, and step between phrases via in-frame `‹` / `›` buttons or `←` / `→` / `R` / `S`.
- **Local `.srt` / `.vtt` Upload:** Load a local subtitle file onto any active video player.

## Install in Chrome (Unpacked)

1. Install dependencies and build:
   ```bash
   npm install
   npm run build
   ```
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the `dist/` folder of this repository.
5. Click the **Unmumble Subtitle Companion** icon in the Chrome toolbar:
   - Sign in with Google on `unmumble.online` (required to activate interactive subtitles, built-in translation, and vocabulary saving).
   - Optionally click **Custom key** in the popup to override translation with your own DeepL API key.
   - Optionally disable specific websites via the **This site** toggle (and restore all anytime via **Enable all**).

## Package for Chrome Web Store

```bash
npm run package
```

Creates a clean `unmumble-subtitle-companion-v<version>.zip` from `dist/`. See [CHROMEWEBSTORE.md](./CHROMEWEBSTORE.md) for the full store listing, permission justifications, privacy disclosure, and publishing checklist.

## Development & Tests

```bash
npm run typecheck
npm run lint
npm test
npm run build
```
