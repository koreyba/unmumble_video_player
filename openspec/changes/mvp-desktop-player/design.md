# Design

## Context

Unmumble Video Player is a greenfield cross-platform desktop application for macOS and Windows (see `proposal.md` for motivation and capability boundaries). It must play multi-track torrent MKV and MP4 files at full native hardware-accelerated quality, render interactive clickable subtitles above the video, translate words/phrases via DeepL with sentence context, and sync vocabulary to `https://unmumble.online` using its existing OAuth 2.1 + PKCE + loopback flow and Streamable HTTP `/mcp` endpoint without modifying the Unmumble backend.

## Goals / Non-Goals

**Goals:**
- Deliver one clean, extensible Tauri v2 + React + TypeScript codebase producing native builds for macOS (`.dmg`) and Windows (`.exe`/`.msi`).
- Enforce strict Single Responsibility Principle (SRP) and Ports-and-Adapters layering across both frontend (`src/`) and Rust backend (`src-tauri/src/`).
- Keep all business logic, subtitle tokenization, selection normalization, and API protocol builders pure and unit-testable without requiring native `libmpv`, OS keychain, or live network calls.
- Achieve near-native video playback performance via direct `libmpv` GPU rendering (`--vo=gpu-next --hwdec=auto-safe`) beneath a transparent WebView overlay.
- Match Unmumble's calm dark design language while keeping video playback visually unobstructed.

**Non-Goals:**
- Embedding a full browser engine (Electron/Chromium) or transcoding MKV files via FFmpeg for HTML5 `<video>`.
- Introducing a custom backend server or modifying `https://unmumble.online` routes.
- Implementing dual subtitles, full transcript sidebars, PGS/VobSub OCR, or auto-updaters in MVP.

---

## Architecture & Module Boundaries

### Layered Ports-and-Adapters Structure (Dependency Rule: UI -> Application -> Domain <- Adapters)

Inner layers (`domain/`) have zero imports from React, Tauri, `fetch`, or external libraries. Application controllers depend only on port interfaces (`ports/`), and concrete adapters (`adapters/`) implement those ports and are wired at the composition root (`src/app/container.ts`).

```text
src/
├── domain/                          # Pure TypeScript (100% unit-testable, zero I/O)
│   ├── media/                       # MediaTrack, PlaybackState, TimeFormat helpers
│   ├── subtitles/                   # Tokenization, punctuation stripping, phrase range normalization, ASS tag stripping
│   ├── translation/                 # TranslationRequest/Result, DeepL URL routing (:fx), cache key & LRU cache
│   ├── vocabulary/                  # VocabularyEntry, MCP JSON-RPC payload builders & response parsers, duplicate matching
│   └── settings/                    # PlayerPreferences schema, defaults, validation
├── ports/                           # Explicit TypeScript interfaces (dependency inversion)
│   ├── playback-engine.ts           # PlaybackEngine port (load, play/pause, seek, tracks, observe)
│   ├── translation-provider.ts      # TranslationProvider port (translate)
│   ├── vocabulary-provider.ts       # VocabularyProvider port (connect, disconnect, status, addPhrase, searchPhrases)
│   ├── secret-store.ts              # SecretStore port (get/set/delete secrets via Rust keychain bridge)
│   └── preferences-store.ts         # PreferencesStore port (load/save non-secret settings)
├── application/                     # Orchestration & state hooks (depend ONLY on domain + ports)
│   ├── use-playback-controller.ts   # Playback state, shortcuts, track switching, auto-hide chrome
│   ├── use-subtitle-interaction.ts  # Active cue -> tokens, word click & phrase drag selection, auto-pause/resume
│   ├── use-lookup-controller.ts     # Coordinates TranslationProvider + VocabularyProvider + in-session cache
│   └── use-settings-controller.ts   # Manages preferences + secret status + Unmumble OAuth status
├── adapters/                        # Concrete implementations of ports (only place touching Tauri IPC)
│   ├── libmpv-playback-engine.ts    # Implements PlaybackEngine over tauri-plugin-libmpv-api
│   ├── tauri-deepl-provider.ts      # Implements TranslationProvider via Rust HTTP command (avoids CORS, keeps key in Rust)
│   ├── tauri-unmumble-provider.ts   # Implements VocabularyProvider via Rust OAuth + MCP commands
│   ├── tauri-secret-store.ts        # Implements SecretStore via Rust keychain commands
│   └── local-preferences-store.ts   # Implements PreferencesStore for non-secret JSON preferences
├── ui/                              # Thin, pure presentation components (zero IPC / zero fetch)
│   ├── tokens.css                   # Unmumble-aligned dark cinema theme variables
│   ├── player/                      # EmptyDropZone, TopBar, TransportBar, TrackMenu, ShortcutOverlay
│   ├── subtitles/                   # SubtitleOverlay, SubtitleLine, SubtitleWordToken
│   ├── lookup/                      # TranslationPopover, SaveToUnmumbleButton, PopoverStates
│   └── settings/                    # SettingsDrawer, DeepLSettingsSection, UnmumbleAccountSection, SubtitleSettingsSection
└── app/
    ├── container.ts                 # Dependency injection root wiring adapters into ports
    └── App.tsx                      # Root layout composing controllers + UI components
```

### Rust Backend Module Boundaries (`src-tauri/src/`)

Tauri `#[tauri::command]` handlers in `commands/` are thin wrappers that validate inputs, delegate to dedicated domain/service modules, and map typed errors to serializable frontend error payloads.

```text
src-tauri/src/
├── main.rs / lib.rs                 # App bootstrap, plugin registration (libmpv, dialog, opener), state wiring
├── error.rs                         # Typed AppError enum with clean user-facing serialization
├── commands/                        # Thin Tauri IPC entrypoints (no business logic)
│   ├── secrets.rs                   # set_deepl_key, has_deepl_key, delete_deepl_key
│   ├── translation.rs               # translate_selection (reads key directly from keyring, never returns raw key to JS)
│   └── unmumble.rs                  # start_unmumble_oauth, disconnect_unmumble, unmumble_status, add_phrase, search_phrases
├── secrets/                         # OS-native Keychain (macOS) / Credential Manager (Windows) adapter via `keyring`
│   └── store.rs                     # SecretStore trait + KeyringSecretStore + in-memory mock for Cargo tests
├── deepl/                           # DeepL API client (endpoint routing, request/response parsing, timeout handling)
│   └── client.rs
└── unmumble/                        # Unmumble OAuth 2.1 + MCP client
    ├── oauth.rs                     # Discovery, dynamic registration, PKCE verifier/challenge, loopback listener, token refresh
    └── mcp.rs                       # Stateless Streamable HTTP JSON-RPC client for /mcp (add_phrases, search_phrases)
```

> **Security Benefit of Rust-Side Network Execution:** Both DeepL requests and Unmumble OAuth/MCP requests execute in Rust using `reqwest`, reading secrets directly from the OS keyring. Raw API keys and OAuth tokens never need to enter the WebView JavaScript runtime, eliminating WebView secret exposure and browser CORS constraints in one stroke.

---

## Decisions

### 1. Desktop Runtime & Video Engine: Tauri v2 + `tauri-plugin-libmpv`
- **Choice:** Tauri v2 with `tauri-plugin-libmpv` rendering `libmpv` natively (`--vo=gpu-next --hwdec=auto-safe --sub-visibility=no --secondary-sub-visibility=no`) behind a transparent WebView (`transparent: true`).
- **Rationale:** Plays all torrent MKV/MP4 containers, HEVC/H.265, AC3/EAC3/DTS, and multi-track audio/subtitles natively on GPU on both macOS and Windows; shares TypeScript/React with `Unmumble`; requires no full Xcode installation or Apple ID on macOS (Command Line Tools suffice).
- **Alternatives Considered:**
  - *Flutter + `media_kit`*: Smooth texture widget integration, but requires full `Xcode.app` + Apple ID on macOS and uses ANGLE translation / separate HDR packages on Windows.
  - *HTML5 `<video>` (Web/Electron)*: Cannot play MKV, AC3/DTS, or embedded multi-track subtitles without FFmpeg transcoding.

### 2. Interactive Subtitle Capture Strategy
- **Choice:** Keep `libmpv` responsible for decoding/selecting embedded and external text subtitle tracks, disable `libmpv`'s on-screen subtitle rendering (`sub-visibility=no` — or `sub-ass=no` + zero alpha if a build suppresses `sub-text` when hidden; verified during Phase 1 spike), and observe `sub-text` + `sub-start` properties in real time via `tauri-plugin-libmpv`.
- **Rationale:** Works identically for embedded MKV SRT/ASS tracks and external `.srt`/`.vtt`/`.ass` files with zero pre-extraction wait time. Stripping residual ASS override tags (`{\...}`) in `domain/subtitles/` guarantees clean text tokens.
- **Note on Image Subtitles:** Track metadata (`track-list`) exposes codec names (`hdmv_pgs_subtitle`, `dvd_subtitle`). When an image-based subtitle track is selected, the UI detects the codec and displays a clear non-blocking notice instead of silently showing nothing.

### 3. Single-Word Click & Multi-Word Phrase Selection UX
- **Choice:** Render each subtitle line as discrete `<span data-token-index>` word tokens separated by whitespace/punctuation spans.
  - Single click on a word token → immediate lookup of normalized word.
  - Pointer drag across multiple word tokens (or Shift+click second token) → contiguous phrase selection (`startIndex..endIndex`), normalized cleanly (trimming edge punctuation while preserving internal apostrophes/hyphens).
- **Rationale:** Token-indexed selection is deterministic, immune to quirky WebView `window.getSelection()` edge cases over transparent overlays, and trivially unit-testable as pure functions over token arrays.

### 4. Unmumble Integration via Existing OAuth 2.1 + `/mcp` Endpoint
- **Choice:** Authenticate via `https://unmumble.online/.well-known/oauth-authorization-server` → Dynamic Client Registration (`/oauth/register`) → Browser OAuth 2.1 + PKCE with ephemeral loopback server (`http://127.0.0.1:<ephemeral_port>/callback`) requesting `vocabulary offline_access` → store `client_id`, `access_token`, `refresh_token`, and `expires_at` in OS keyring → call `POST https://unmumble.online/mcp` with JSON-RPC `tools/call` (`add_phrases`, `search_phrases`) and `Accept: application/json, text/event-stream`.
- **Rationale:** Unmumble's REST `/api/phrases` relies on Cloudflare Access browser cookies, whereas `/mcp` already has full OAuth 2.1 loopback support specifically designed for native/external clients (`redirectIsLoopback` consent UI already deployed). Zero changes required on `unmumble.online`.
- **Alternatives Considered:**
  - *Manual session cookie pasting*: Fragile, poor UX, expires unpredictably.
  - *Adding personal API tokens to Unmumble backend*: Violates zero-backend-change constraint.

### 5. Visual Design System (Cinema-First + Unmumble Tokens)
- **Choice:** Adopt Unmumble's calm dark theme palette (`#0d1116` canvas, `#151a21` surface, `rgba(21, 26, 33, 0.88)` translucent glass panels, `#f3f5f2` primary text, `#b5bec8` muted text, `#b7c9aa` sage accent, `#dd9876` warm clay secondary accent, `#aee8ff` focus ring, `Inter` UI font).
- **Cinema Principles:**
  - When a video is playing, the viewport is 100% video; top bar and transport controls auto-fade out after 3s of pointer inactivity.
  - Subtitle overlay sits in the lower safe area with subtle dark translucent pill/text-shadow legibility and subtle sage highlight on token hover/selection.
  - Translation popover anchors cleanly *above* the selected token(s) so the user can always keep reading the full English sentence while inspecting the translation and saving.

### 6. Unit Testing & Isolation Strategy
- **TypeScript (`vitest`)**: Tests all `src/domain/**` pure functions (subtitle tokenization, ASS tag stripping, punctuation trimming, contiguous phrase range extraction, DeepL endpoint selection, LRU translation cache, MCP response parsing) and `src/application/**` controllers using lightweight in-memory mock implementations of `src/ports/*`.
- **Rust (`cargo test`)**: Tests `deepl::client` (endpoint routing, request JSON building, error mapping), `unmumble::oauth` (PKCE challenge generation, callback query parsing, token refresh logic), and `unmumble::mcp` (JSON-RPC request framing and structured result parsing) against trait-injected mock `SecretStore` and mock HTTP/wire fixtures.

---

## Risks / Trade-offs

- **[Risk] `libmpv` suppressing `sub-text` when `sub-visibility=no`** → **Mitigation:** Verify empirically in the initial `libmpv` bootstrap task. If `sub-visibility=no` suppresses `sub-text` on the installed `libmpv` build, keep `sub-visibility=yes` while setting `sub-color=#00000000`, `sub-border-color=#00000000`, `sub-back-color=#00000000`, and `sub-ass-override=force` so native pixels are 100% invisible while `sub-text` still emits live.
- **[Risk] Transparent WebView + native `libmpv` resize/fullscreen quirks on macOS and Windows** → **Mitigation:** Use Tauri borderless fullscreen rather than exclusive hardware fullscreen, disable macOS window shadow artifacts if needed (`window.set_shadow`), and test live resize + HiDPI scaling early on macOS and in Windows CI builds.
- **[Risk] Platform-specific `libmpv` binary bundling (`dylib` on macOS, `dll` on Windows)** → **Mitigation:** Automate library setup via `tauri-plugin-libmpv-api` / scripted fetch into `src-tauri/lib/` (gitignored binaries) and include a GitHub Actions workflow matrix (`macos-latest`, `windows-latest`) to verify both targets compile and bundle cleanly.
- **[Risk] Image-based subtitles in Blu-ray MKV rips (PGS / VobSub)** → **Mitigation:** Detect non-text subtitle codecs from `track-list` and display a clear inline prompt to load an external `.srt`/`.vtt`/`.ass` file via drag-and-drop.
- **[Risk] Unmumble OAuth loopback port conflict or abandoned browser flow** → **Mitigation:** Bind to `127.0.0.1:0` so the OS assigns a guaranteed free ephemeral port, enforce a 3-minute listener timeout, and allow cancelling an in-progress sign-in cleanly from Settings.
