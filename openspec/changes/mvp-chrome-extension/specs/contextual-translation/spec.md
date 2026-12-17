# Spec Delta

## Purpose

Translates selected subtitle words and phrases through DeepL from the MV3 background service worker using the surrounding subtitle line as context and displays results in an anchored popover.

## ADDED Requirements

### Requirement: Contextual DeepL translation in background service worker
The extension SHALL translate English selections into the configured target language via DeepL `/v2/translate` from the background service worker, sending the active subtitle line as `context` when distinct from the selected text.

#### Scenario: Translating a word with sentence context
- **WHEN** the user clicks `"bark"` in `"The dog's bark woke everyone up."` with target language `RU`
- **THEN** the service worker sends a DeepL request for `"bark"` (`EN` -> `RU`) with `context` set to the full sentence and returns the translation to the popover

### Requirement: Automatic DeepL Free and Pro endpoint routing
The DeepL client SHALL route keys ending with `:fx` to `https://api-free.deepl.com/v2/translate` and all other keys to `https://api.deepl.com/v2/translate`.

#### Scenario: Routing a Free API key
- **WHEN** the saved DeepL API key ends with `:fx`
- **THEN** translation requests are sent to the DeepL Free API host

### Requirement: Anchored popover states and session cache
The translation popover SHALL anchor cleanly above the selected subtitle tokens with loading, success, editable translation, missing-key, and retryable error states, caching successful lookups per session.

#### Scenario: Missing DeepL API key
- **WHEN** the user clicks a word before configuring a DeepL API key
- **THEN** the popover informs the user to add their DeepL key in the extension popup

#### Scenario: Re-clicking a cached word in the same context
- **WHEN** the user clicks a previously translated word with the same context and target language
- **THEN** the cached translation displays immediately without a duplicate API request
