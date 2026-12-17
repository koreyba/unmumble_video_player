# Proposal

## Why

Standard desktop video players render subtitles as passive pixels, forcing language learners to pause, manually retype words into external translators, and copy phrases into their vocabulary system. Unmumble Video Player bridges local high-quality video playback (especially multi-track torrent MKV and MP4 files) with instant contextual DeepL translation and one-click saving into the learner's `https://unmumble.online` vocabulary.

## What Changes

- Introduce a cross-platform desktop video player (macOS and Windows from a single Tauri v2 + React + TypeScript codebase) powered by `libmpv` via `tauri-plugin-libmpv`.
- Add full local playback for `.mkv`, `.mp4`, and other `libmpv`-supported formats with hardware decoding, transport controls, keyboard shortcuts, embedded audio/subtitle track switching, and external `.srt`/`.vtt`/`.ass` subtitle loading.
- Render subtitles as an interactive transparent overlay over the native `libmpv` video layer so learners can click individual words or select multi-word phrases, automatically pausing playback and opening an anchored translation card.
- Integrate DeepL `/v2/translate` (supporting both Free `:fx` and Pro keys) using the active subtitle line as translation `context`.
- Integrate `https://unmumble.online` using its existing OAuth 2.1 + PKCE loopback flow and Streamable HTTP MCP endpoint (`/mcp` `add_phrases` and `search_phrases`), storing all tokens and API keys in OS-native secure credential storage.
- Add a settings drawer for managing the DeepL API key, target translation language, Unmumble account connection, and subtitle preferences.

### Out of Scope (Deferred Beyond MVP)

- Dual simultaneous subtitle tracks (e.g., EN + RU rendered together) and full searchable transcript sidebar.
- OCR for image-based Blu-ray/DVD subtitles (PGS / VobSub).
- Capturing video frame screenshots or audio clips for vocabulary cards.
- Automatic app updates, macOS notarization / Windows code signing certificates, and public distribution installers.
- Streaming remote URLs, Plex/Jellyfin integration, or mobile (iOS/Android) targets.
- Any backend changes to `https://unmumble.online`.

## Capabilities

### New Capabilities
- `video-playback`: Local media playback via `libmpv`, file open and drag-and-drop, transport controls, keyboard shortcuts, fullscreen handling, and switching embedded or external audio and subtitle tracks.
- `interactive-subtitles`: Transparent interactive subtitle overlay synced to active playback, word tokenization, single-word click and multi-word phrase selection, auto-pause/resume behavior, and subtitle legibility controls.
- `contextual-translation`: Contextual word and phrase translation through DeepL `/v2/translate` with sentence context, Free/Pro endpoint resolution, configurable target language, and anchored translation popover UI.
- `unmumble-vocabulary-sync`: OAuth 2.1 + PKCE loopback authentication with `https://unmumble.online`, secure token storage and refresh, saving words/phrases with context via MCP `add_phrases`, and duplicate/saved-state lookup via `search_phrases`.
- `player-settings`: Settings UI and persistence layer separating non-secret user preferences from OS-native secure secret storage for DeepL keys and Unmumble credentials.

### Modified Capabilities
<!-- None — greenfield project with no existing specs. -->

## Impact

- **New application codebase**: Tauri v2 Rust backend (`src-tauri/`) and React + TypeScript + Vite frontend (`src/`), plus unit tests (Vitest + Cargo tests) and cross-platform CI build setup for macOS and Windows.
- **Native dependencies**: `libmpv` and `libmpv-wrapper` bundled per platform (`src-tauri/lib/`), OS keychain/credential manager crate (`keyring`), and local loopback HTTP listener for OAuth callback handling.
- **External APIs consumed (read/write, zero changes required on servers)**:
  - DeepL API (`https://api-free.deepl.com/v2/translate` and `https://api.deepl.com/v2/translate`)
  - Unmumble OAuth 2.1 & MCP (`https://unmumble.online/.well-known/oauth-authorization-server`, `/oauth/register`, `/oauth/authorize`, `/oauth/token`, `/mcp`)
