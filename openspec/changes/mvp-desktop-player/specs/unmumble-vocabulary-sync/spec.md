# Spec Delta

## Purpose

Authenticates the desktop player with `https://unmumble.online` via OAuth 2.1 loopback flow and saves or looks up learner vocabulary phrases with subtitle context through the existing Unmumble MCP endpoint.

## ADDED Requirements

### Requirement: OAuth 2.1 loopback authentication with Unmumble
The player SHALL connect to `https://unmumble.online` using OAuth 2.1 with PKCE, dynamic client registration, and a local loopback callback (`http://127.0.0.1:<port>/callback`) requesting `vocabulary` and `offline_access` scopes.

#### Scenario: Successful one-click browser connection
- **WHEN** the user clicks "Connect Unmumble" in Settings and approves the consent screen in the system browser
- **THEN** the player receives the authorization code on its temporary loopback listener, exchanges it for access and refresh tokens, stores them in OS-native secure storage, and displays a connected status

#### Scenario: User denies consent or cancels authorization
- **WHEN** the user clicks "Cancel" on the Unmumble consent screen or closes the browser before completing authorization
- **THEN** the player stops the temporary loopback listener, remains disconnected, and shows a non-blocking status message

### Requirement: Automatic access token refresh and disconnection
The player SHALL transparently refresh expired Unmumble access tokens using the stored refresh token and allow the user to disconnect at any time.

#### Scenario: Refreshing an expired access token on API call
- **WHEN** a vocabulary request receives an HTTP 401 unauthorized response and a refresh token is stored
- **THEN** the player exchanges the refresh token for a fresh access token, updates secure storage, and retries the request once

#### Scenario: Disconnecting Unmumble account
- **WHEN** the user clicks "Disconnect" in Settings
- **THEN** the player removes stored Unmumble tokens from OS-native secure storage and updates the UI to disconnected state

### Requirement: Saving a word or phrase with subtitle context to Unmumble
The player SHALL allow saving the selected word or phrase, its translation, and the active subtitle sentence as `context` directly to the learner's Unmumble "To Learn" vocabulary via the Unmumble MCP `add_phrases` tool.

#### Scenario: Saving a new phrase from the translation popover
- **WHEN** the user is connected to Unmumble and clicks "Save to Unmumble" in the translation popover
- **THEN** the player sends `{ text, translation, context }` to `add_phrases`, transitions the button to a saved indicator, and preserves any existing learning progress if the phrase already existed

#### Scenario: Allowing translation override before saving
- **WHEN** the user edits the translation text in the popover before clicking "Save to Unmumble"
- **THEN** the player sends the user-edited translation string to Unmumble rather than the raw machine output

#### Scenario: Attempting to save while disconnected
- **WHEN** the user opens a translation popover while not connected to Unmumble
- **THEN** the save area displays a prompt to connect Unmumble with a shortcut to Settings

### Requirement: Saved-phrase duplicate detection
When connected to Unmumble, the player SHALL check whether the currently looked-up term already exists in the learner's vocabulary via the MCP `search_phrases` tool.

#### Scenario: Term already exists in Unmumble vocabulary
- **WHEN** the user clicks a word or selects a phrase that matches an entry returned by `search_phrases`
- **THEN** the translation popover indicates that the phrase is already in the learner's Unmumble vocabulary alongside its saved status
