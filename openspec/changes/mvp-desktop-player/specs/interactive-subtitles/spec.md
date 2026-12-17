# Spec Delta

## Purpose

Renders active text subtitles as an interactive overlay over video playback so learners can click individual words or select multi-word phrases while automatically managing pause and resume.

## ADDED Requirements

### Requirement: Interactive text subtitle overlay
The player SHALL render the active text subtitle cue as selectable, high-contrast overlay text above the video while suppressing duplicate native subtitle rendering for text tracks.

#### Scenario: Displaying an active embedded or external text subtitle cue
- **WHEN** playback reaches the timestamp of a text subtitle cue
- **THEN** the cue appears centered near the bottom of the video viewport as styled overlay text without duplicate subtitles rendered behind it

#### Scenario: Image-based subtitle track notice
- **WHEN** the user selects an image-based subtitle track (such as PGS or VobSub) that cannot expose text cues
- **THEN** the player informs the user that word lookup requires a text subtitle track or an external `.srt`/`.vtt`/`.ass` file

### Requirement: Word tokenization and single-word click lookup
The subtitle overlay SHALL tokenize subtitle lines into clickable word tokens while preserving punctuation, apostrophes inside contractions, hyphenated words, and line breaks.

#### Scenario: Clicking a word with adjacent punctuation
- **WHEN** the user clicks the word `"don't,"` in `"I don't, really, know."`
- **THEN** the player normalizes the selected lookup term to `"don't"` while keeping the full subtitle line as sentence context

#### Scenario: Hovering over subtitle tokens
- **WHEN** the user moves the pointer over a word token in the subtitle overlay
- **THEN** the token displays a clear visual highlight indicating it can be clicked or selected

### Requirement: Multi-word phrase selection
The subtitle overlay SHALL allow selecting a contiguous range of words within the active subtitle cue to look up idioms, phrasal verbs, or multi-word expressions.

#### Scenario: Selecting a multi-word phrase across tokens
- **WHEN** the user drags across or extends selection from `"give"` through `"up"` in `"Never give up on it."`
- **THEN** the player extracts the normalized phrase `"give up"` and uses `"Never give up on it."` as the sentence context

### Requirement: Auto-pause and resume around subtitle lookup
When auto-pause is enabled, interacting with a word or phrase in the subtitle overlay SHALL pause active playback and allow seamless resumption once the lookup card closes.

#### Scenario: Auto-pausing on word click during playback
- **WHEN** video is playing, auto-pause is enabled, and the user clicks a subtitle word
- **THEN** playback pauses immediately and the translation popover opens anchored to the selected word

#### Scenario: Resuming playback when dismissing the popover
- **WHEN** playback was auto-paused by a subtitle lookup and the user dismisses the popover via Escape or clicking outside
- **THEN** the popover closes and playback resumes automatically

#### Scenario: Staying paused when video was already paused
- **WHEN** video was already paused manually before clicking a subtitle word and the user dismisses the popover
- **THEN** playback remains paused

### Requirement: Subtitle visibility and line replay controls
The player SHALL provide quick keyboard and UI controls to toggle subtitle visibility and step back to replay the current subtitle line.

#### Scenario: Toggling subtitle visibility with keyboard shortcut
- **WHEN** the user presses S while no text input is focused
- **THEN** the interactive subtitle overlay toggles between visible and hidden without changing the selected subtitle track

#### Scenario: Replaying the current subtitle line
- **WHEN** the user triggers "Replay current line" (e.g., via hotkey R) while a cue has an active start timestamp
- **THEN** playback seeks to the start of the active subtitle cue (or back 3 seconds if the cue start timestamp is unavailable)
