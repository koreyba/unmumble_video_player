# Unmumble — Translate Subtitles as You Watch (Chrome Extension MV3)

A Manifest V3 Chrome extension for learning English from web pages and HTML5 videos with DeepL translation and one-click saving to [unmumble.online](https://unmumble.online).

## Translate web text

Select English text on an HTTP or HTTPS page, right-click and choose **Translate with Unmumble**. The subtitle translation popover opens next to the selection, even on pages without video. Edit the translation or save it to your vocabulary. Click outside or press Escape to close.

- The extension sends only the selected text for page translation, after the menu click. It uses your usual target language, account and optional DeepL key. It sends no surrounding page text or page URL to either service.
- Longer selections are translated in chunks of up to 500 characters. A vocabulary card accepts up to 240 characters of source text and 1,000 characters of translation.
- Both the global switch and **This site** apply. The browser menu item may still appear on a disabled site, but clicking it starts no translation. Embedded web frames respect the top-level site switch too.
- Requires site access and a selectable text layer. Browser UI, local files, store pages, the built-in PDF viewer and image OCR are outside this feature. Reload open pages after installing or updating the extension.

## Features

- **Works Everywhere + Per-Site Toggle:** Active by default on all HTML5 video websites (including YouTube, Plyr, Video.js, PlayerJS, and embedded iframe players) with a one-click **This site** toggle and an **Enable all** reset in the popup.
- **Interactive Subtitle Overlay:** Replaces duplicate native captions with crisp, hoverable word tokens directly over HTML5 `<video>` in both windowed and fullscreen modes.
- **Words & Multi-Word Phrases:** Click a word or drag / `Shift+click` across a phrase to pause and translate. Resume playback to keep the translation and highlight until the subtitle changes or disappears. Press `Escape` to dismiss the translation sooner.
- **Contextual DeepL Translation:** Translates the selected word or phrase using the surrounding subtitle context (quality-optimized DeepL model, auto-routing Free `:fx` and Pro keys) plus optional full-line translation.
- **Google / Unmumble One-Click Sync:** Uses your existing Google-authenticated session on `https://unmumble.online` to detect already-saved phrases and save new words with their video sentence context.
- **Customizable Subtitles & Navigation:** Resize subtitle width from left/right edges, adjust font size (14–64px), backdrop opacity (0–100%), text color (white / yellow / black), and lock position with Freeze. Use `‹` / `›` or `←` / `→` to step between phrases, `R` to repeat, and `S` to hide or show subtitles. When subtitles are off or hidden, the player handles seeking as usual.
- **Local `.srt` / `.vtt` Upload:** Load a local subtitle file onto any active video player.

## How saved translations work

When you request a translation that fits a vocabulary card, the extension sends the term and its suggested translation to `POST /api/phrases/lookup`. It rechecks edited translations after a short pause. These checks also run if you use your own DeepL key. Unmumble returns only the match status.

- When you add a new card, the green checkmark includes **Undo**. Hover or focus to see a trash icon. Click once to undo the save. After **Removed** appears, you can save again.
- Undo is available only in the same popover, until you close it, select different text or edit the translation. A plain checkmark indicates an existing match, including one of your comma-separated alternatives. It is inactive.
- A partial match offers **Save separately in Unmumble**.
- A new meaning has its own **Save to Unmumble** button, even if you saved the same English word before.

Subtitle saves include the current sentence. Page saves include just the selected term and the translation. If you click Save while the translation is loading, the extension waits for the translation and the vocabulary check.

## Install in Chrome (Unpacked)

1. Install dependencies and build:
   ```bash
   npm install
   npm run build
   ```
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the `dist/` folder of this repository.
5. Click the **Unmumble Subtitles** icon in the Chrome toolbar:
   - Sign in with Google on `unmumble.online` (required to activate interactive subtitles, built-in translation, and vocabulary saving).
   - Optionally click **Custom key** in the popup to override translation with your own DeepL API key.
   - Optionally disable specific websites via the **This site** toggle (and restore all anytime via **Enable all**).

## Package & Publish to Chrome Web Store

```bash
npm run package
```

Creates a clean `unmumble-subtitles-v<version>.zip` from `dist/`. See [CHROMEWEBSTORE.md](./CHROMEWEBSTORE.md) for the full store listing, permission justifications, privacy disclosure, and publishing checklist.

### Automated Upload & Review Submission (Chrome Web Store API v2)

Publishing uses a Google Cloud Service Account linked in the Chrome Web Store Developer Dashboard (`Account` → Service account email):

- **From GitHub Actions (manual button):** Go to **Actions → Publish to Chrome Web Store → Run workflow**, choose a mode (`publish`, `staged`, `upload-only`, or `status-only`), and run it. When targeting a release tag (`v*`), it downloads and SHA-256 verifies the exact `.zip` artifact attached to that GitHub Release (build once); when targeting a branch, it builds and verifies from source. Requires the repository secret `CWS_SERVICE_ACCOUNT_JSON`.
- **Locally:**
  ```bash
  # Check current review/publication status
  CWS_SERVICE_ACCOUNT_PATH=./path/to/key.json npm run cws:status

  # Build, zip, upload, and submit for review (DEFAULT_PUBLISH)
  CWS_SERVICE_ACCOUNT_PATH=./path/to/key.json npm run publish:cws

  # Upload draft only or stage after approval
  CWS_SERVICE_ACCOUNT_PATH=./path/to/key.json node scripts/publish-cws.mjs --upload-only
  CWS_SERVICE_ACCOUNT_PATH=./path/to/key.json node scripts/publish-cws.mjs --publish-type STAGED_PUBLISH
  ```
  You can also put `CWS_SERVICE_ACCOUNT_PATH=...` into `.env.local` (gitignored).

## Development & Tests

```bash
npm run typecheck
npm run lint
npm test
npm run build
```
