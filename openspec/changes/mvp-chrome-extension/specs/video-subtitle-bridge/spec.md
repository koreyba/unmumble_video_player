# Spec Delta

## Purpose

Detects embedded HTML5 video players across standard and `about:blank` iframes, observes live WebVTT text tracks, suppresses duplicate native cues, stays visible in fullscreen, and supports loading local subtitle files.

## ADDED Requirements

### Requirement: Multi-frame HTML5 video detection
The extension SHALL detect HTML5 `<video>` elements inside top-level pages, same-origin `about:blank` iframes, and supported embedded player iframes dynamically as players mount.

#### Scenario: Player injected dynamically into an `about:blank` iframe
- **WHEN** a supported movie page injects an HTML5 `<video>` element into a `src`-less iframe after initial page load
- **THEN** the content script attaches to the `<video>` element and begins monitoring its `textTracks` without requiring a page reload

### Requirement: Live WebVTT cue capture without duplicate native subtitles
The extension SHALL read active cues from the currently showing `TextTrack` and suppress the browser's duplicate native `::cue` rendering while the interactive overlay is enabled.

#### Scenario: Active English subtitle track selected in site player
- **WHEN** the user enables an English WebVTT subtitle track in the site's player controls and playback reaches a cue
- **THEN** the extension hides native `::cue` rendering and displays the cue text in the interactive overlay synchronized with playback

#### Scenario: Disabling the extension restores native subtitles
- **WHEN** the user disables the interactive overlay from the extension popup
- **THEN** the extension removes its `::cue` suppression rule so native browser subtitles render normally

### Requirement: Fullscreen overlay persistence
The extension SHALL keep its interactive subtitle overlay and translation popover visible and interactive when the video player enters or exits browser fullscreen mode.

#### Scenario: Entering fullscreen on the embedded player
- **WHEN** the user switches the site's video player into fullscreen mode
- **THEN** the interactive subtitle overlay remains mounted inside the active fullscreen container above the video frame

### Requirement: Local subtitle file override
The extension SHALL allow loading a local `.srt` or `.vtt` subtitle file onto the active `<video>` element when the streaming site lacks English subtitles.

#### Scenario: Loading a local SRT file from the overlay or popup
- **WHEN** the user selects a local `.srt` or `.vtt` file while a video is present
- **THEN** the extension parses the cues and renders them in sync with `video.currentTime` in the interactive subtitle overlay
