# Spec Delta

## Purpose

Provides local desktop video playback for common multi-track media containers, transport controls, keyboard shortcuts, and audio or subtitle track selection on macOS and Windows.

## ADDED Requirements

### Requirement: Local media file loading
The player SHALL open and play local video files including MKV and MP4 containers via both an open-file picker and drag-and-drop onto the player window.

#### Scenario: Opening a video via file picker
- **WHEN** the user selects a supported local MKV or MP4 file from the file picker
- **THEN** the player loads the file, begins playback from the start, and reveals the available audio and subtitle tracks

#### Scenario: Opening a video via drag-and-drop
- **WHEN** the user drops a supported local video file onto the player window
- **THEN** the player replaces any currently loaded media with the dropped file and starts playback

#### Scenario: Dropping an unsupported or unreadable file
- **WHEN** the user attempts to open a corrupted or non-media file
- **THEN** the player displays a clear, dismissible error message and preserves application stability without crashing

### Requirement: Playback transport controls
The player SHALL provide play/pause toggle, timeline scrubbing with elapsed and total duration, volume adjustment with mute toggle, playback speed control, and fullscreen toggle.

#### Scenario: Scrubbing along the timeline
- **WHEN** the user drags or clicks a position on the timeline bar
- **THEN** playback seeks accurately to the target timestamp and updates the displayed current time

#### Scenario: Adjusting playback speed
- **WHEN** the user selects a playback speed between 0.5x and 2.0x
- **THEN** audio and video play smoothly at the selected speed with pitch preserved

#### Scenario: Auto-hiding player controls during playback
- **WHEN** video is playing and the pointer remains idle outside interactive overlays for 3 seconds
- **THEN** the player chrome fades out so the video remains unobstructed

### Requirement: Keyboard shortcuts for viewing and language review
The player SHALL support keyboard shortcuts for core playback and review actions when no text input is focused.

#### Scenario: Toggling playback with Space
- **WHEN** the user presses Space while a video is loaded and no input field has focus
- **THEN** playback toggles between playing and paused states

#### Scenario: Seeking backward and forward with arrow keys
- **WHEN** the user presses Left Arrow or Right Arrow
- **THEN** playback seeks backward or forward by 5 seconds

#### Scenario: Toggling fullscreen and mute
- **WHEN** the user presses F or M
- **THEN** F toggles fullscreen mode and M toggles audio mute

### Requirement: Embedded audio and subtitle track switching
The player SHALL list all embedded audio tracks and embedded subtitle tracks in the loaded media container and allow switching between them during playback.

#### Scenario: Switching embedded audio tracks
- **WHEN** the user opens the audio track selector on a multi-track MKV and selects a different track
- **THEN** audio playback switches to the selected track without restarting the video

#### Scenario: Switching embedded subtitle tracks or disabling subtitles
- **WHEN** the user selects a different embedded subtitle track or chooses "Off"
- **THEN** the active subtitle source switches immediately or hides subtitles when "Off" is selected

### Requirement: External subtitle file loading
The player SHALL allow loading external text subtitle files (SRT, VTT, and ASS) via a menu action or by dropping a subtitle file onto the player window while a video is loaded.

#### Scenario: Loading an external SRT file via drag-and-drop
- **WHEN** a video is loaded and the user drops an external `.srt`, `.vtt`, or `.ass` file onto the window
- **THEN** the player adds the external subtitle track, selects it as active, and synchronizes it with current playback time
