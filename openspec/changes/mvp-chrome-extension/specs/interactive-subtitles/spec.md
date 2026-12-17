# Spec Delta

## Purpose

Renders active subtitle cues inside an isolated Shadow DOM overlay so learners can click words or select multi-word phrases with automatic pause/resume and quick language-learning shortcuts.

## ADDED Requirements

### Requirement: Style-isolated interactive subtitle overlay
The extension SHALL render active subtitle lines inside a Shadow DOM root so host-page CSS cannot distort typography, contrast, or popover layout.

#### Scenario: Rendering tokenized subtitle words over video
- **WHEN** an active subtitle cue is emitted by the video bridge
- **THEN** each word renders as a hoverable, clickable token preserving punctuation, contractions, hyphenated words, and line breaks

### Requirement: Single-word click and multi-word phrase selection
The subtitle overlay SHALL support clicking a single word or dragging/Shift-clicking across multiple words to select a normalized lookup term while preserving the full subtitle line as sentence context.

#### Scenario: Clicking a word with adjacent punctuation
- **WHEN** the user clicks `"revenue?"` in `"Money, and give you all the revenue?"`
- **THEN** the extension selects `"revenue"` with sentence context `"Money, and give you all the revenue?"`

#### Scenario: Drag-selecting a multi-word phrase
- **WHEN** the user drags from `"give"` to `"up"` in `"Never give up on it."`
- **THEN** the extension selects `"give up"` with sentence context `"Never give up on it."`

### Requirement: Auto-pause and smart resume around lookups
When auto-pause is enabled, selecting a word or phrase SHALL pause the `<video>` element and resume playback upon dismissal only if the extension caused the pause.

#### Scenario: Auto-pausing during playback and resuming on Escape
- **WHEN** the video is playing, auto-pause is enabled, the user clicks a word, and later presses Escape or clicks outside the popover
- **THEN** the video pauses on word click and resumes automatically when the popover closes

#### Scenario: Staying paused if the user manually paused first
- **WHEN** the video was already paused before clicking a subtitle word and the user closes the popover
- **THEN** the video remains paused

### Requirement: Language-learning keyboard shortcuts
The overlay SHALL support keyboard shortcuts for replaying the current subtitle cue (`R`) and toggling interactive subtitle visibility (`S`) when no text input is focused.

#### Scenario: Replaying the active subtitle line
- **WHEN** the user presses `R` while an active subtitle cue has a known start time
- **THEN** the video seeks to the start of that subtitle cue
