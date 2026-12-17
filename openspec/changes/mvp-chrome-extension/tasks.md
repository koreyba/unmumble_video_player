# Tasks

## 1. MV3 Build Setup, Manifest & Icons

- [x] 1.1 Update `package.json`, `.gitignore`, `tsconfig.json`, and Vite build scripts to produce a clean Manifest V3 extension in `dist/` (ES module `background.js`, self-contained IIFE `content.js`, and `popup/popup.html`), add `@types/chrome`, and verify `npm run typecheck` and `npm run lint` pass
- [x] 1.2 Generate real PNG icons (`16x16`, `48x48`, `128x128`) in `public/icons/` and author `public/manifest.json` (Manifest V3, `all_frames: true`, `match_about_blank: true`, scoped `host_permissions` for Unmumble and DeepL, `storage` permission, toolbar popup action), verifying all referenced files exist in `dist/` after build

## 2. Pure Domain & Messaging Contracts

- [x] 2.1 Update `src/domain/settings/preferences.ts` to include an `enabled` toggle, implement a pure SRT/WebVTT subtitle parser in `src/domain/subtitles/vtt-parser.ts`, and verify all domain unit tests pass via `npm test`
- [x] 2.2 Define strongly typed MV3 request/response contracts in `src/shared/messages.ts` for translation, Unmumble account status, duplicate lookup, phrase saving, and opening sign-in, verifying `npm run typecheck` passes

## 3. Stateless MV3 Background Service Worker

- [x] 3.1 Implement `src/background/storage.ts` (typed `chrome.storage.local` wrapper for preferences and DeepL API key) and `src/background/deepl-client.ts` (Free `:fx` vs Pro routing, sentence `context`, timeout, typed error mapping) with Vitest unit tests using mock `fetch` passing via `npm test`
- [x] 3.2 Implement `src/background/unmumble-client.ts` (`GET /api/me`, `GET /api/phrases`, `POST /api/phrases` with `credentials: "include"`) and `src/background/message-router.ts` + `src/background/index.ts` (stateless `onMessage` listener returning `true` for async responses), with Vitest unit tests verifying auth, duplicate detection, and saving via `npm test`

## 4. Content Script Video Bridge & Shadow DOM Interactive Overlay

- [x] 4.1 Implement `src/content/video-subtitle-bridge.ts` (dynamic `<video>` detection via `MutationObserver`, `textTracks` + `cuechange` monitoring, local `.srt`/`.vtt` cue override synced to `timeupdate`, and native `::cue` suppression) and `src/content/shadow-mount.ts` (Shadow DOM host lifecycle preserving fullscreen visibility), verifying pure bridge logic with Vitest unit tests
- [x] 4.2 Implement `src/content/use-content-overlay.ts`, self-contained Unmumble cinema CSS (`src/content/overlay-styles.ts`), and thin React components (`SubtitleOverlay`, `LookupPopover`, `ContentApp`) supporting single-word click, drag/Shift+click phrase selection, auto-pause/smart resume, `R`/`S`/`Esc` hotkeys, editable DeepL translation, and one-click Save to Unmumble

## 5. Toolbar Popup UI & Final Verification

- [x] 5.1 Build `src/popup/` (`popup.html`, `popup.css`, `PopupApp.tsx`, `main.tsx`) with Unmumble Google account status + sign-in button, masked DeepL API key input saved locally in `chrome.storage.local`, target language selector, subtitle font size slider, auto-pause toggle, and extension enabled switch
- [x] 5.2 Run full verification (`npm run typecheck`, `npm run lint`, `npm test`, `npm run build`), verify the generated `dist/manifest.json` and all referenced assets/icons/bundles are valid MV3 outputs, and document installation and usage in `README.md`
