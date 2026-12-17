# Tasks

## 1. Project Scaffolding & Tauri + libmpv Bootstrap

- [ ] 1.1 Initialize the Tauri v2 + React + TypeScript + Vite desktop project structure with strict TypeScript (`strict: true`, no `any`), ESLint, Vitest, `.gitignore` (ignoring `node_modules/`, `dist/`, `src-tauri/target/`, and downloaded native binaries in `src-tauri/lib/`), and verify `npm run typecheck`, `npm test`, and `cargo check` pass on the baseline scaffold
- [ ] 1.2 Add `tauri-plugin-libmpv`, `tauri-plugin-dialog`, and `tauri-plugin-opener` to `src-tauri/Cargo.toml` and `package.json`, configure `tauri.conf.json` for transparent WebView overlay (`transparent: true`) and bundled `src-tauri/lib/**/*` resources, run native `libmpv` wrapper setup for macOS, and verify `cargo build` succeeds locally
- [ ] 1.3 Configure global styling tokens in `src/ui/tokens.css` (aligned with Unmumble's dark cinema palette `#0d1116`, `#151a21`, `#b7c9aa`, `#dd9876`, transparent root background) and verify the transparent Tauri window renders cleanly over a live `libmpv` video frame during a smoke launch

## 2. Pure Domain Modules & Port Interfaces

- [ ] 2.1 Define typed port interfaces in `src/ports/` (`PlaybackEngine`, `TranslationProvider`, `VocabularyProvider`, `SecretStore`, `PreferencesStore`) and composition root wiring in `src/app/container.ts`, verifying `npm run typecheck` passes with zero errors
- [ ] 2.2 Implement pure media and settings domain modules (`src/domain/media/` time formatting, track classification including image-subtitle codec detection; `src/domain/settings/` preference schema, defaults, and validation) with Vitest unit tests passing via `npm test`
- [ ] 2.3 Implement pure subtitle domain modules (`src/domain/subtitles/` ASS override tag stripping, word/punctuation tokenization preserving contractions and hyphens, single-word and contiguous multi-word phrase extraction) with Vitest unit tests covering edge cases passing via `npm test`
- [ ] 2.4 Implement pure translation and vocabulary domain modules (`src/domain/translation/` DeepL request normalization, `:fx` host classification, in-session LRU cache; `src/domain/vocabulary/` phrase normalization and duplicate matching) with Vitest unit tests passing via `npm test`

## 3. Native Playback Engine & Player Chrome

- [ ] 3.1 Implement `LibmpvPlaybackEngine` in `src/adapters/libmpv-playback-engine.ts` wrapping `tauri-plugin-libmpv-api` (`--vo=gpu-next`, `--hwdec=auto-safe`, track list observation, time/duration/pause/volume/speed properties, external subtitle loading, and live `sub-text` + `sub-start` capture while keeping native subtitle rendering invisible), verifying playback and live `sub-text` emission against a sample video with embedded/external subtitles
- [ ] 3.2 Implement `usePlaybackController` in `src/application/use-playback-controller.ts` (file picker and drag-and-drop routing for video vs `.srt`/`.vtt`/`.ass` files, transport actions, keyboard shortcuts Space/Arrows/F/M/S/R, and 3-second auto-hide chrome timer) with Vitest unit tests against a mock `PlaybackEngine` passing via `npm test`
- [ ] 3.3 Build thin presentation components in `src/ui/player/` (`EmptyDropZone`, `TopBar`, `TransportBar`, `TrackMenu`) wired solely to `usePlaybackController`, and verify opening MKV/MP4 files, scrubbing, switching audio/subtitle tracks, and borderless fullscreen transitions work smoothly on macOS

## 4. Interactive Subtitle Overlay & Selection

- [ ] 4.1 Implement `useSubtitleInteraction` in `src/application/use-subtitle-interaction.ts` managing active cue tokenization, single-word click, pointer-drag / Shift+click contiguous multi-word phrase selection, auto-pause when playing, smart resume on dismiss, and image-subtitle track notice state, with Vitest unit tests passing via `npm test`
- [ ] 4.2 Build thin subtitle overlay components in `src/ui/subtitles/` (`SubtitleOverlay`, `SubtitleLine`, `SubtitleWordToken`) with high-contrast styling, hover/selection highlights, configurable font size, and visibility toggle, verifying single-word click, multi-word phrase selection, and auto-pause/resume visually during video playback

## 5. OS Credential Storage & Contextual DeepL Translation

- [ ] 5.1 Implement Rust `secrets::store` (`SecretStore` trait + `KeyringSecretStore` via `keyring` crate for macOS Keychain / Windows Credential Manager) and thin `commands/secrets.rs` handlers (`set_deepl_key`, `has_deepl_key`, `delete_deepl_key`), with Cargo unit tests using an in-memory mock `SecretStore` passing via `cargo test`
- [ ] 5.2 Implement Rust `deepl::client` (`:fx` Free vs Pro host selection, `/v2/translate` JSON payload with `source_lang: "EN"`, `target_lang`, and conditional `context`, timeout and typed error mapping) and thin `commands/translation.rs` (`translate_selection`), with Cargo unit tests verifying Free/Pro routing, context omission when identical, and error mapping via `cargo test`
- [ ] 5.3 Implement `TauriDeepLProvider` (`src/adapters/tauri-deepl-provider.ts`) and `useLookupController` (`src/application/use-lookup-controller.ts`) integrating in-session caching, loading/error/unconfigured states, and editable translation state, with Vitest unit tests passing via `npm test`
- [ ] 5.4 Build thin `src/ui/lookup/` components (`TranslationPopover`, `SaveToUnmumbleButton`, `PopoverStates`) anchored above the selected subtitle tokens without obscuring the active sentence, verifying Escape/outside-click dismissal, retry on error, and editable translation UI

## 6. Unmumble OAuth 2.1 + MCP Vocabulary Sync

- [ ] 6.1 Implement Rust `unmumble::oauth` (server metadata discovery from `https://unmumble.online/.well-known/oauth-authorization-server`, dynamic client registration via `/oauth/register`, PKCE `S256` verifier/challenge generation, ephemeral `127.0.0.1:0` loopback callback listener with timeout/cancel, authorization code exchange, and refresh-token rotation) with Cargo unit tests for PKCE, callback parsing, and token refresh via `cargo test`
- [ ] 6.2 Implement Rust `unmumble::mcp` (stateless Streamable HTTP JSON-RPC client calling `POST https://unmumble.online/mcp` for `add_phrases` and `search_phrases`, automatic single retry after 401 token refresh) and thin `commands/unmumble.rs` handlers, with Cargo unit tests for JSON-RPC framing and response parsing via `cargo test`
- [ ] 6.3 Implement `TauriUnmumbleProvider` (`src/adapters/tauri-unmumble-provider.ts`) and connect it to `useLookupController` so every lookup checks existing Unmumble entries via `search_phrases` and saves `{ text, translation, context }` via `add_phrases`, verifying with Vitest unit tests and a live test save against `https://unmumble.online`

## 7. Settings Drawer & Preferences Persistence

- [ ] 7.1 Implement `LocalPreferencesStore` (`src/adapters/local-preferences-store.ts` for non-secret settings only) and `useSettingsController` (`src/application/use-settings-controller.ts`) coordinating preferences, DeepL key status, and Unmumble connection actions, with Vitest unit tests verifying secrets are never written to preferences storage via `npm test`
- [ ] 7.2 Build thin `src/ui/settings/` components (`SettingsDrawer`, `DeepLSettingsSection`, `UnmumbleAccountSection`, `SubtitleSettingsSection`) accessible from both the welcome screen and active player chrome without resetting playback state, and verify all preferences and secure credentials persist across app restarts

## 8. Cross-Platform CI & Final Integration Verification

- [ ] 8.1 Add a GitHub Actions workflow (`.github/workflows/build.yml`) running TypeScript typecheck, Vitest, `cargo test`, and cross-platform Tauri bundle builds on `macos-latest` and `windows-latest` (including automated `libmpv` library fetch for each OS) and verify workflow syntax and local macOS build succeed
- [ ] 8.2 Run full local verification suite (`npm run typecheck`, `npm test`, `cargo test`, and an interactive macOS manual walkthrough playing an MKV file with embedded tracks, clicking a word and dragging a phrase, translating via DeepL, and saving to `https://unmumble.online`) and document setup/usage in `README.md`
