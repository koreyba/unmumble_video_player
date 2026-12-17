# Chrome Web Store Listing — Unmumble Subtitle Companion

> Last Updated: 2026-12-17

## Store Listing

**Extension Name** [REQUIRED]
Unmumble Subtitle Companion

**Short Description** [REQUIRED]
Click words or select phrases in video subtitles to translate in context with DeepL and save them to your Unmumble vocabulary.

**Detailed Description** [REQUIRED]
Turn any online video with subtitles into an interactive language-learning tool connected to your Unmumble vocabulary.

Key features:
Click any word or drag across multi-word phrases and idioms in video subtitles to get an instant contextual translation powered by your DeepL key.
Optional one-click full-line translation when you want to verify the meaning of the entire sentence.
Save words and phrases directly to your Unmumble (unmumble.online) vocabulary together with the subtitle sentence for later practice, with automatic detection of phrases you already saved.
Step backward or forward between subtitle phrases using the hover buttons or keyboard shortcuts (Left/Right arrows to switch phrases, R to repeat the current line, S to hide or show subtitles).
Customize subtitle appearance to fit any video: proportional font size (14–64px) that scales cleanly between windowed and fullscreen playback, per-line backdrop opacity (0–100%), text color (white, yellow, black), adjustable subtitle width, and Freeze position lock to prevent accidental dragging while selecting words.
Upload your own local .srt or .vtt subtitle file when a video does not include captions.

How to use:
1. Open a webpage with a video and click the Unmumble icon in the Chrome toolbar.
2. Click "Enable on this site" (or "All sites" if the site uses an embedded video player).
3. Enter your DeepL API key (Free or Pro) and sign in to unmumble.online.
4. Click or drag across any words in the subtitles to translate and save them to your vocabulary.

Privacy and permissions:
The extension only activates on websites where you explicitly grant access, and you can revoke access anytime from the popup. Your DeepL API key and appearance preferences stay stored locally on your device. No analytics, tracking, or browsing history are collected.

Support and feedback:
Visit https://unmumble.online or open an issue at https://github.com/koreyba/unmumble_video_player/issues.

**Category** [REQUIRED]
Productivity

**Single Purpose** [REQUIRED]
Makes HTML5 video subtitles interactive so users can translate selected words or phrases in context with DeepL and save them to their Unmumble vocabulary.

**Primary Language** [REQUIRED]
English

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `public/icons/icon-128.png` |
| Screenshot 1 [REQUIRED] | 1280×800 or 640×400 | ⬜ Not created | |
| Screenshot 2 [RECOMMENDED] | 1280×800 or 640×400 | ⬜ Not created | |
| Screenshot 3 [RECOMMENDED] | 1280×800 or 640×400 | ⬜ Not created | |
| Small Promo Tile [RECOMMENDED] | 440×280 | ⬜ Not created | |

### Screenshot Notes
Use neutral, copyright-free sample video (for example, Blender Open Movies such as *Sintel* or *Big Buck Bunny*, or a public educational lecture) — never capture copyrighted streaming websites.
- **Screenshot 1 (1280×800)**: Video playing with per-line interactive subtitles and a highlighted phrase showing the translation & Save to Unmumble popover.
- **Screenshot 2 (1280×800)**: Minimalist Unmumble popup open showing site access toggle, font size, backdrop opacity, color swatches, Freeze position, and connected Unmumble account.
- **Screenshot 3 (1280×800)**: Hovering subtitles showing the in-frame `‹` / `›` phrase navigation buttons and side width resize handles.

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| `storage` | permissions | Stores the user's subtitle display preferences (font size, backdrop opacity, text color, width, position, Freeze position, auto-pause, target translation language) and their user-supplied DeepL API key locally on the device (`chrome.storage.local`). |
| `activeTab` | permissions | Reads the active tab's origin when the user opens the extension popup so the popup can offer a one-click "Enable on this site" button and immediately activate subtitles on the current tab without requiring a page reload. |
| `scripting` | permissions | Dynamically registers and injects the interactive subtitle overlay script exclusively on websites for which the user has explicitly granted optional host permission, and immediately unregisters it if the user revokes access. |
| `https://unmumble.online/*` | host_permissions | Checks the user's existing sign-in status (`GET /api/me`), checks whether a selected phrase is already in the user's vocabulary (`GET /api/phrases`), and saves new words/phrases with their subtitle sentence (`POST /api/phrases`) when the user clicks Save. |
| `https://api-free.deepl.com/*` | host_permissions | Translates user-selected subtitle words, phrases, or lines in context using the user's own DeepL Free API key when the user clicks a subtitle word or requests a line translation. |
| `https://api.deepl.com/*` | host_permissions | Translates user-selected subtitle words, phrases, or lines in context using the user's own DeepL Pro API key when the user clicks a subtitle word or requests a line translation. |
| `https://*/*`, `http://*/*` | optional_host_permissions | Requested only when the user explicitly clicks "Enable on this site" (specific origin) or "All sites" (all HTTP/HTTPS origins, including cross-origin embedded video players) in the extension popup so interactive subtitles can attach to HTML5 `<video>` players on sites of the user's choice. |

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** Yes (only user-initiated subtitle selections sent to DeepL for translation and phrases saved by the user to their Unmumble account; no browsing history, analytics, or passive tracking).

| Data Type | Collected? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
|-----------|-----------|------------------------|---------|---------------------------|
| Personally identifiable info | No | No | Displays signed-in Unmumble account email in popup from user's existing `unmumble.online` session; not collected or stored by the extension | No |
| Health info | No | No | — | No |
| Financial info | No | No | — | No |
| Authentication info | Yes (local only) | Sent only to DeepL API as `Authorization` header | User-provided DeepL API key stored locally in `chrome.storage.local` to authenticate translation requests | Sent only to DeepL SE (user's chosen translation provider) |
| Personal communications | No | No | — | No |
| Location | No | No | — | No |
| Web history | No | No | — | No |
| User activity | No | No | — | No |
| Website content | Yes (user-initiated only) | Yes (user-initiated only) | Selected subtitle words/phrases and surrounding subtitle lines are sent to DeepL for translation and, when the user clicks Save, to `unmumble.online` to save into the user's personal vocabulary | Sent only to DeepL SE (translation) and `unmumble.online` (user's own vocabulary account) |

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Privacy Policy

**Privacy Policy URL** [REQUIRED]
`https://unmumble.online/privacy` *(publish the policy text below at this URL and verify it returns HTTP 200 before submitting)*

### Ready-to-Publish Privacy Policy Text

```markdown
# Privacy Policy for Unmumble Subtitle Companion

Last updated: 2026-12-17

## Overview

Unmumble Subtitle Companion ("the Extension") helps you learn languages from web videos by making subtitles interactive, translating selected words or phrases with DeepL, and saving vocabulary to your account on https://unmumble.online.

## What Data Is Handled

1. **Extension Preferences (Stored Locally):** Subtitle appearance settings (font size, backdrop opacity, text color, width, position, freeze lock, auto-pause preference, and target translation language) are stored locally in your browser using Chrome local storage.
2. **DeepL API Key (Stored Locally):** Your DeepL API key is stored locally in your browser (`chrome.storage.local`) and is sent only in the authorization header of translation requests to DeepL's official API (`api-free.deepl.com` or `api.deepl.com`). It is never sent to Unmumble or any other server.
3. **Selected Subtitle Text (User-Initiated Only):** Only when you click or select words in a video subtitle, the selected word or phrase and its surrounding subtitle line are sent to DeepL to provide contextual translation.
4. **Saved Vocabulary (User-Initiated Only):** Only when you look up or click Save on a word or phrase, the selected term, your translation, and the subtitle sentence are sent to your authenticated account on `https://unmumble.online`. Your existing browser session cookie for `unmumble.online` is used to verify your account (`GET /api/me`) and access your phrase list (`GET/POST /api/phrases`).

## What Data Is NOT Collected

The Extension does not collect browsing history, analytics, telemetry, advertising identifiers, or passive webpage content. It only runs on websites where you explicitly grant permission.

## Third-Party Services

- **DeepL SE** (https://www.deepl.com/en/privacy): Receives subtitle text that you explicitly click or select to translate, using your own DeepL API key.
- **Unmumble** (https://unmumble.online): Receives vocabulary items that you explicitly look up or save to your personal account.

## Data Sharing

We do not sell, rent, or share your data with any third parties outside the user-initiated translation (DeepL) and vocabulary storage (Unmumble) actions described above.

## Data Retention and Deletion

- Local preferences and your DeepL API key remain in your browser until you remove the key in the Extension popup or uninstall the Extension.
- Saved phrases in your Unmumble account can be viewed or deleted anytime at https://unmumble.online/library.
- Website permissions can be revoked anytime from the Extension popup or `chrome://extensions`.

## Changes to This Policy

We may update this policy if the Extension's data practices change. The latest version will always be published at this URL with an updated revision date.

## Contact

For privacy questions or support, contact: [INSERT YOUR CONTACT EMAIL]
```

## Distribution

**Visibility**: Public *(or Unlisted while testing with early Unmumble users)*
**Regions**: All regions

## Developer Info

**Publisher Name** [REQUIRED]
Unmumble *(or your developer name)*

**Contact Email** [REQUIRED]
`[INSERT YOUR MONITORED EMAIL]`

**Support URL / Email** [RECOMMENDED]
`https://github.com/koreyba/unmumble_video_player/issues`

**Homepage URL** [RECOMMENDED]
`https://unmumble.online`

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 0.1.0 | 2026-12-17 | Initial Chrome Web Store release: opt-in site activation, interactive HTML5 video subtitles, contextual DeepL translation, Unmumble vocabulary sync, phrase navigation, and local .srt/.vtt upload. | Draft |

## Review Notes

### Reviewer Testing Steps
1. Install the extension and open any webpage with an HTML5 video that includes WebVTT subtitles (or any HTML5 video and upload a local `.vtt`/`.srt` file via the top-right `+ .srt / .vtt` button).
2. Click the extension icon in the toolbar and click **Enable on this site** (or **All sites**).
3. Hover over subtitles to see phrase navigation (`‹` / `›`) and width resize handles, or click/drag across words to open the translation popover.
4. Provide a DeepL Free/Pro API key in the popup to test live translation, and sign in at `https://unmumble.online` to test saving vocabulary.

### Pre-Submission Remaining Manual Steps
1. Publish the Privacy Policy text above at `https://unmumble.online/privacy` (replace `[INSERT YOUR CONTACT EMAIL]`) and verify it returns HTTP 200.
2. Capture 1–3 screenshots at `1280×800` using a copyright-free sample video.
3. Run `npm run package` to generate `unmumble-subtitle-companion-v0.1.0.zip`.
4. Upload the ZIP in the Chrome Web Store Developer Dashboard and copy-paste metadata, justifications, and privacy disclosures from this file.
