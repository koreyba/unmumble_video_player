# Spec Delta

## Purpose

Translates clicked words and selected phrases using DeepL with the surrounding subtitle sentence as context, presenting results in a non-intrusive anchored popover.

## ADDED Requirements

### Requirement: Contextual DeepL translation
The player SHALL translate a selected English word or phrase into the configured target language via the DeepL translation endpoint, passing the active subtitle line as translation context when it differs from the selected text.

#### Scenario: Translating a single word in sentence context
- **WHEN** the user clicks `"bark"` in `"The dog's bark woke everyone up."` with target language `RU`
- **THEN** the player requests translation of `"bark"` from `EN` to `RU` with `context` set to `"The dog's bark woke everyone up."` and displays the returned translation

#### Scenario: Translating an entire subtitle line
- **WHEN** the user selects the entire active subtitle line
- **THEN** the player sends the text without duplicating identical text in the `context` parameter and displays the returned translation

### Requirement: Automatic DeepL Free and Pro endpoint selection
The translation adapter SHALL automatically select the DeepL Free API endpoint when the configured API key ends with `:fx` and the DeepL Pro API endpoint otherwise.

#### Scenario: Free API key routing
- **WHEN** the user configures a DeepL API key ending with `:fx`
- **THEN** translation requests are sent to the DeepL Free API host

#### Scenario: Pro API key routing
- **WHEN** the user configures a DeepL API key not ending with `:fx`
- **THEN** translation requests are sent to the DeepL Pro API host

### Requirement: Anchored translation popover states
The player SHALL display an anchored translation popover near the selected subtitle word or phrase with clear loading, success, unconfigured, and error states without obscuring the selected subtitle line.

#### Scenario: Loading and displaying translation result
- **WHEN** a translation request is in flight and subsequently succeeds
- **THEN** the popover shows the selected term with a loading indicator and updates in place with the translation and save action once resolved

#### Scenario: Missing DeepL API key
- **WHEN** the user clicks a subtitle word while no DeepL API key is configured
- **THEN** the popover explains that DeepL is not configured and offers a direct button to open Settings

#### Scenario: DeepL network or quota error
- **WHEN** DeepL returns an authentication, quota, timeout, or network error
- **THEN** the popover displays a concise actionable error message and a Retry button

### Requirement: In-session translation caching
The player SHALL cache successful translations in memory for the current session keyed by normalized text, context, and target language so repeated clicks do not waste DeepL quota.

#### Scenario: Re-clicking a previously translated word in the same sentence
- **WHEN** the user clicks a word with the same sentence context and target language already translated during the session
- **THEN** the popover renders the cached translation immediately without issuing a duplicate network request
