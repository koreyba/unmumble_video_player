# Spec Delta

## Purpose

Manages player preferences, translation configuration, and Unmumble account connection while enforcing strict separation between non-secret settings and OS-native secure credential storage.

## ADDED Requirements

### Requirement: Settings drawer access without interrupting playback context
The player SHALL provide a Settings drawer accessible from the player chrome and welcome screen without discarding the currently loaded video or playback position.

#### Scenario: Opening and closing Settings during playback
- **WHEN** the user opens Settings while a video is loaded and then closes Settings
- **THEN** the loaded video, active tracks, and playback timestamp remain preserved

### Requirement: Secure storage of API keys and OAuth tokens
The player SHALL persist the DeepL API key and Unmumble OAuth tokens exclusively in OS-native secure credential storage (macOS Keychain / Windows Credential Manager) and MUST NOT write secrets to localStorage, unencrypted JSON files, or application logs.

#### Scenario: Saving a DeepL API key
- **WHEN** the user enters a DeepL API key and clicks Save in Settings
- **THEN** the key is stored in OS-native secure credential storage, masked in the UI, and persists across application restarts

#### Scenario: Clearing a saved DeepL API key
- **WHEN** the user clears or deletes the DeepL API key in Settings
- **THEN** the key is removed from OS-native secure credential storage and translation prompts revert to the unconfigured state

### Requirement: Configurable translation and subtitle preferences
The player SHALL allow configuring and persisting target translation language (defaulting to `RU`), subtitle font size, and auto-pause-on-subtitle-click (defaulting to enabled).

#### Scenario: Changing subtitle font size
- **WHEN** the user adjusts the subtitle font size preference in Settings
- **THEN** the interactive subtitle overlay reflects the new size immediately and retains the preference after restarting the app

#### Scenario: Toggling auto-pause behavior
- **WHEN** the user disables "Auto-pause on subtitle click" in Settings and clicks a subtitle word during playback
- **THEN** the translation popover opens without pausing video playback

#### Scenario: Selecting DeepL target language
- **WHEN** the user selects a supported DeepL target language (such as `RU`, `UK`, `DE`, `ES`, `FR`, `PL`, `JA`)
- **THEN** subsequent translation requests use the selected target language and bypass cached translations from previous target languages
