# Design

## Context

Unmumble Subtitle Companion is a Manifest V3 Chrome extension built with React, TypeScript, and Vite (see `proposal.md` for motivation and capability boundaries). Live inspection of `https://ex-fs.net/film/130263-novye-pohozhdenija-kliffa-buta.html` confirmed that its embedded player (`player-venom` + `hls.js`) runs inside a `src`-less same-origin `<iframe>` (`about:blank`) and renders English WebVTT subtitles through standard HTML5 `<video>` + `<track>` (`TextTrack`) APIs, alongside sibling iframe player hosts (`api.nextembed.ws`, `*.stloadi.live`, `*.corevia.ws`, `*.uacdn.online`).

## Goals / Non-Goals

**Goals:**
- Deliver a clean, extensible Manifest V3 Chrome extension working identically on macOS, Windows, and Linux.
- Enforce SRP and Ports-and-Adapters layering across pure domain logic (`src/domain/`), typed MV3 messaging (`src/shared/`), stateless background service worker (`src/background/`), content-script video bridge & Shadow DOM UI (`src/content/`), and popup UI (`src/popup/`).
- Re-use the battle-tested pure domain modules (subtitle sanitization/tokenization, DeepL routing/caching, Unmumble matching, preference parsing) with comprehensive Vitest coverage.
- Keep interactive subtitles and translation popovers visible inside both windowed and native fullscreen video containers without leaking or colliding with host CSS.
- Authenticate seamlessly with `https://unmumble.online` via the user's active Google-authenticated Chrome session without backend changes.

**Non-Goals:**
- Parsing canvas/hardcoded bitmap subtitles or running OCR.
- Supporting Firefox Manifest V2 or Safari Web Extensions in MVP.
- Storing mutable state in ephemeral MV3 service worker globals.

---

## Architecture & MV3 Process Isolation

### Process Boundaries

1. **Content Script (`src/content/`)** — Injected with `all_frames: true` and `match_about_blank: true` into `ex-fs.net` and its player iframe origins.
   - Only activates when a `<video>` element exists or dynamically mounts inside the frame (`MutationObserver`).
   - Reads live cues from `video.textTracks` (`cuechange` + active track tracking) or an optional locally uploaded `.srt`/`.vtt` cue list.
   - Injects a single removable `<style>` tag to hide duplicate native `video::cue` pixels while enabled.
   - Mounts a Shadow DOM root inside the video's positioning ancestor (re-anchoring automatically on `fullscreenchange` so subtitles stay on top in native fullscreen).
   - Never holds API keys or calls external APIs directly; sends typed `ExtensionRequest` messages to the background service worker.
2. **Background Service Worker (`src/background/`)** — Strictly stateless MV3 worker (`return true` for async `chrome.runtime.onMessage` handlers).
   - Reads preferences and the DeepL API key from `chrome.storage.local` on each request.
   - Calls DeepL `/v2/translate` directly (auto-routing `:fx` Free vs Pro hosts, bypassing page CORS).
   - Calls `https://unmumble.online/api/me`, `/api/phrases` (`GET` & `POST`) with `credentials: "include"` so the learner's existing Google session works with zero extra OAuth setup.
3. **Toolbar Popup (`src/popup/`)** — Thin React UI communicating via `chrome.runtime.sendMessage` and `chrome.storage.local`.
   - Shows live Unmumble Google account status (`Signed in as <email>` or `Sign in with Google on Unmumble`).
   - Masked password input for the learner's DeepL API key (saved exclusively in `chrome.storage.local`).
   - Target language selector, subtitle font size slider, auto-pause toggle, and extension enabled switch.

### Module Layout

```text
public/
├── manifest.json                    # Manifest V3 manifest
└── icons/                           # Real 16x16, 48x48, 128x128 PNG icons
src/
├── domain/                          # Pure TypeScript (zero Chrome/DOM/React, 100% unit-tested)
│   ├── media/time-format.ts
│   ├── settings/preferences.ts      # Target language, font size, auto-pause, enabled toggle
│   ├── subtitles/                   # sanitize.ts, tokenize.ts, vtt-parser.ts
│   ├── translation/                 # deepl-routing.ts, cache.ts
│   └── vocabulary/matching.ts
├── shared/
│   └── messages.ts                  # Discriminated union of ExtensionRequest / ExtensionResponse
├── background/                      # Stateless MV3 service worker modules
│   ├── storage.ts                   # Typed chrome.storage.local adapter
│   ├── deepl-client.ts              # Pure injectable fetch client for DeepL /v2/translate
│   ├── unmumble-client.ts           # Pure injectable fetch client for unmumble.online /api/*
│   ├── message-router.ts            # Thin command dispatcher (unit-testable with mock ports)
│   └── index.ts                     # chrome.runtime.onMessage entrypoint
├── content/                         # Video bridge + isolated Shadow DOM React overlay
│   ├── video-subtitle-bridge.ts     # Observes <video>, textTracks, fullscreen, local cue override
│   ├── shadow-mount.ts              # Shadow DOM container lifecycle + native ::cue suppressor
│   ├── overlay-styles.ts            # Self-contained Unmumble dark cinema CSS for Shadow DOM
│   ├── use-content-overlay.ts       # React controller hook for cues, selection, auto-pause, lookup
│   ├── components/                  # Thin SubtitleOverlay, LookupPopover, MiniToolbar
│   └── index.tsx                    # Entry script (IIFE bundle for MV3 content_scripts)
└── popup/                           # Toolbar popup React app
    ├── popup.html
    ├── popup.css
    ├── PopupApp.tsx
    └── main.tsx
```

---

## Decisions

### 1. Vite Multi-Target Build for MV3 Compatibility
- **Choice:** Build three clean Vite bundles into `dist/`:
  1. `popup/popup.html` + assets (standard ES module build)
  2. `background.js` (ES module service worker `"type": "module"`)
  3. `content.js` (self-contained IIFE bundle so Chrome content scripts never hit dynamic import path issues inside `about:blank` iframes!)
- **Rationale:** Content scripts injected into `about:blank` iframes cannot reliably load relative ES chunk imports without extra `web_accessible_resources` plumbing; a single self-contained `content.js` IIFE bundle loads instantaneously and reliably in every frame.

### 2. Native `::cue` Suppression vs `track.mode = "hidden"`
- **Choice:** Keep the site's selected `TextTrack` in `mode = "showing"` and hide duplicate browser captions using a scoped `<style>` rule (`video::cue { opacity: 0 !important; color: transparent !important; background: transparent !important; text-shadow: none !important; }`).
- **Rationale:** Changing `track.mode` to `"hidden"` causes some web players (`player-venom`, `video.js`) to show subtitles as "Off" in their UI or overwrite `mode` back to `"showing"`. Suppressing `::cue` visually keeps the player's own track switcher 100% intact while our Shadow DOM overlay renders the interactive words cleanly.

### 3. Unmumble Session Auth via Existing Google Login
- **Choice:** Call `https://unmumble.online/api/me` and `https://unmumble.online/api/phrases` (`GET`/`POST`) with `credentials: "include"` from the extension's background service worker (`host_permissions: ["https://unmumble.online/*"]`).
- **Rationale:** Verified in `koreyba/Unmumble` that `/api/me` and `/api/phrases` authenticate via the Cloudflare Access / Google app-session cookie without rejecting extension origins. The user signs in once with Google on `unmumble.online` and the extension is immediately connected.

### 4. Dual Testing Strategy
- Pure domain logic (`domain/**`), WebVTT/SRT parser (`vtt-parser.ts`), background HTTP clients (`deepl-client.ts`, `unmumble-client.ts`), and `message-router.ts` are all tested in Vitest with injectable `fetch` and mock storage — zero real API keys or network calls needed.

---

## Risks / Trade-offs

- **[Risk] Site adds new player iframe domains beyond `ex-fs.net` / `nextembed.ws` / `stloadi.live`** → **Mitigation:** Keep `content_scripts` matches clean and easy to extend in `public/manifest.json`, and isolate `<video>` detection so any standard HTML5 `<video>` + `<track>` host works immediately once matched.
- **[Risk] Fullscreen requested directly on `<video>` vs wrapper `<div>`** → **Mitigation:** Listen for `fullscreenchange`; if a wrapper element (`#player`, `.player_1JR`, `.video_9Xh`) is the fullscreen element, ensure our Shadow DOM host is attached inside it. (Note: `player-venom` fullscreens `#player`, which contains `.video_9Xh`.)
- **[Risk] Unmumble session cookie expires** → **Mitigation:** Any HTTP `401` response from `/api/phrases` cleanly transitions the popover/popup to a "Sign in with Google on Unmumble" prompt opening `https://unmumble.online/login`.
