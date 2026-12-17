# Spec Delta

## Purpose

Provides an extension toolbar popup and persistent `chrome.storage.local` store for managing DeepL credentials, Unmumble account connection, target translation language, subtitle appearance, and overlay enablement.

## ADDED Requirements

### Requirement: Local storage of DeepL API key and preferences
The extension SHALL store the DeepL API key and non-secret user preferences exclusively in `chrome.storage.local` and MUST NOT hardcode keys in source files or log keys to the console.

#### Scenario: Saving a DeepL API key in the popup
- **WHEN** the user enters a DeepL API key in the masked popup field and clicks Save
- **THEN** the key persists in `chrome.storage.local`, remains masked in the UI, and is immediately available for subsequent subtitle translations

### Requirement: Live preference propagation to active video overlays
Changes to target language, subtitle font size, auto-pause behavior, or the extension enabled switch SHALL propagate immediately to open player tabs via `chrome.storage.onChanged`.

#### Scenario: Adjusting subtitle font size while watching a video
- **WHEN** the user changes the subtitle font size slider in the extension popup
- **THEN** the active subtitle overlay on the current video updates immediately without reloading the page
