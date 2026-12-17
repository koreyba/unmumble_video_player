# Spec Delta

## Purpose

Connects the Chrome extension to `https://unmumble.online` using the learner's existing Google-authenticated browser session so translated words and phrases can be checked and saved with movie sentence context in one click.

## ADDED Requirements

### Requirement: Google-authenticated Unmumble session detection
The extension SHALL detect whether the user is signed into `https://unmumble.online` (via Google) by calling `GET https://unmumble.online/api/me` with browser credentials from the background service worker.

#### Scenario: User is already signed into Unmumble in Chrome
- **WHEN** the user opens the extension popup or a translation popover while signed into `https://unmumble.online`
- **THEN** the extension displays their connected Unmumble account email and enables one-click saving

#### Scenario: User is not signed into Unmumble
- **WHEN** `GET https://unmumble.online/api/me` returns HTTP 401
- **THEN** the extension displays a "Sign in with Google on Unmumble" button that opens `https://unmumble.online/login` in a new tab

### Requirement: Saving words and phrases with context to Unmumble
The extension SHALL save the selected word or phrase, its (optionally edited) translation, and the active subtitle sentence as `context` via `POST https://unmumble.online/api/phrases`.

#### Scenario: One-click save from translation popover
- **WHEN** the user is signed into Unmumble and clicks "Save to Unmumble" in the popover
- **THEN** the service worker sends `{ text, translation, context }` to `POST https://unmumble.online/api/phrases` and transitions the button to a confirmed saved state

### Requirement: Duplicate detection against saved Unmumble phrases
When signed into Unmumble, the extension SHALL check whether the selected term already exists in the learner's saved phrases via `GET https://unmumble.online/api/phrases` and indicate already-saved status in the popover.

#### Scenario: Term already exists in learner's Unmumble library
- **WHEN** the user clicks a word or phrase that matches an existing saved phrase (case-insensitively)
- **THEN** the popover displays an "Already in Unmumble" badge alongside its saved translation
