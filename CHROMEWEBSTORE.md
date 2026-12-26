# Chrome Web Store Listing — Unmumble — Translate Subtitles as You Watch

> Last Updated: 2026-12-26

> Before publishing the page selection feature, update the live privacy policy, store listing and permission disclosures using the drafts below.

## Store Listing

**Extension Name** [REQUIRED]
Unmumble — Translate Subtitles as You Watch

**Short name**
Unmumble

**Toolbar tooltip**
Unmumble Subtitles

**Short Description** [REQUIRED]
Translate video subtitles or right-click selected web text to translate it and save words to your Unmumble vocabulary.

**Detailed Description** [REQUIRED]

```text
Learn English while reading or watching videos. Sign in at https://unmumble.online

Select text on a web page, right-click and choose “Translate with Unmumble”. You can edit the translation and save words and phrases of up to 240 characters for practice.

Click a word or drag across a phrase in the subtitles to see what it means in context. Unmumble is your personal vocabulary notebook. Save the translation and original sentence there to practice later. If you add a word by mistake, click Undo in the same popover.

Missed a line? Press R to hear it again, or use ← and → to move between lines.

• Translate a whole line.
• Adjust subtitle size, color, background and position.
• Load an SRT or VTT file when captions are missing.
• Turn Unmumble on or off for each site.

Turn on captions on YouTube or another supported site.
```

**Category** [REQUIRED]
Productivity → Education

**Single Purpose** [REQUIRED]
Unmumble helps learners translate English words and phrases from web pages and video subtitles and save them to their vocabulary for practice.

**Primary Language** [REQUIRED]
English

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `public/icons/icon-128.png` |
| Screenshot 1 [REQUIRED] | 1280×800 PNG | Ready | `01-youtube.png` |
| Screenshot 2 | 1280×800 PNG | Ready | `02-translate.png` |
| Screenshot 3 | 1280×800 PNG | Ready | `03-settings.png` |
| Screenshot 4 | 1280×800 PNG | Ready | `04-navigation.png` |
| Small Promo Tile [OPTIONAL] | 440×280 PNG | Saved in draft | `unmumble-small-timeline-440x280.png` |
| Marquee Promo Tile [OPTIONAL] | 1400×560 PNG | Saved in draft | `unmumble-marquee-timeline-1400x560.png` |

All four screenshots were uploaded in this order. The first shows a hot air balloon over snowy mountains in YouTube with English subtitles and Spanish translations of a phrase and the complete line. The [20-second English demo](https://www.youtube.com/watch?v=l-W9A1NGTJo) is unlisted on the [Unmumble YouTube channel](https://www.youtube.com/@Unmumble). It has English captions and allows embedding. The Global promo video URL was saved on the store draft and playback was verified in the Chrome Web Store preview on 2026-12-18. The first gallery item is the video, followed by the four screenshots.

## Permissions Justification

**storage**

The extension uses chrome.storage.local to remember subtitle appearance and position, playback preferences, the target language, disabled sites, and the optional personal DeepL API key. These settings persist between sessions on this device. The personal key is used only to authenticate translation requests sent directly to DeepL.

**activeTab**

When the user opens the popup, the extension reads the current tab’s hostname so it can show the site name and let the user enable or disable subtitles and selected text translation for that site. It does not record browsing history.

**contextMenus**

“Translate with Unmumble” lets the user explicitly request translation of selected text on HTTP and HTTPS pages. Chrome supplies the selection and identifies the frame. The extension uses the page and frame URLs locally to check site settings and target the popover.

**Host permission**

Content scripts run on HTTP and HTTPS pages and embedded frames to detect HTML5 video players, read captions locally, display interactive subtitles and show the translation popover for selected page text on request. Players can appear on many sites, including in cross-origin frames. Users can disable the overlay per site or globally. The extension contacts unmumble.online to verify the existing session, translate selected text through DeepL with nearby context only for subtitles, check for existing entries, save words and undo new saves on request. Only users who supply a personal DeepL key send translation requests directly to api-free.deepl.com or api.deepl.com.

Manifest hosts include `https://unmumble.online/*`, `https://api-free.deepl.com/*` and `https://api.deepl.com/*`. Content scripts match `https://*/*` and `http://*/*`.

## Privacy & Data Use

The [Privacy form](https://chrome.google.com/webstore/devconsole/f53f43c5-5838-4674-9651-16dd64ab67e6/bmchgagajcocljcdiebhffambdbcalnj/edit/privacy) was saved for version 0.1.1. The draft uses the purpose and justifications above.

**Remote code** — No. All executable code is packaged with the extension. The Unmumble and DeepL APIs return data.

### Data usage

**Does the extension handle user data?** Yes.

| Dashboard category | Select | What the extension handles |
|---|---|---|
| Personally identifiable information | Yes | Unmumble returns the signed-in user's account ID, name and email during automatic session checks. The popup displays the email. These account fields are not sent to DeepL. |
| Authentication information | Yes | Chrome sends the existing Unmumble session cookie with authenticated requests to Unmumble. The optional personal API key is stored locally and sent only to DeepL in the authorization header. |
| Website content | Yes | Selected web text after the menu command, or subtitle text with nearby lines, and the target language go to Unmumble for translation through DeepL, or directly to DeepL with a personal key. The extension sends the selected term and the suggested or edited translation to Unmumble for a vocabulary check, including when you use a personal DeepL key. Clicking Save sends the term and translation to Unmumble, plus the sentence for subtitles. Clicking Undo checks and removes the newly saved card by ID. A local SRT or VTT file is parsed on the device. |
| Health information | No | |
| Financial and payment information | No | |
| Personal communications | No | |
| Location | No | |
| Web history | No | The current hostname is used for site controls. The disabled-site list stays on the device. No history of visits is recorded or sent. |
| User activity | No | No clickstream, keystroke or playback tracking is collected. |

### Data use certifications

All three certifications are selected in the draft.

- Data is shared only for the disclosed functions under the permitted uses and is never sold.
- Data is used only for the extension's stated purpose.
- Data is never used for credit checks or lending decisions.

The [Limited Use statement](https://developer.chrome.com/docs/webstore/program-policies/limited-use) is in the privacy policy linked from the Unmumble home page. See [Google's privacy field instructions](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy).

## Privacy Policy

**Privacy Policy URL** [REQUIRED]
`https://unmumble.online/privacy` — verified HTTP 200 on production without a session or redirect on 2026-12-18.

### Ready-to-Publish Privacy Policy Text

```markdown
# Privacy Policy for Unmumble — Translate Subtitles as You Watch

Last updated: 2026-12-26

## Overview

The Unmumble Chrome extension ("the Extension") helps you learn English by translating selected web text and video subtitles with DeepL and saving vocabulary to your account on [https://unmumble.online](https://unmumble.online/).

## Limited Use

The Extension complies with the Chrome Web Store User Data Policy, including its [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use). We use your data only to verify your account, display interactive subtitles, translate text you select, and manage your vocabulary. We share data only with the services described below for these purposes. We do not sell or rent your data or use it for advertising, credit checks, or lending decisions.

## What Data Is Handled

1. **Unmumble Account:** The Extension automatically checks whether you are signed in (`GET /api/me`), even before you select text. It uses your existing session cookie for `unmumble.online` to verify your account, access your vocabulary, and use the built-in translator. Unmumble returns your account ID, name, and email address. The popup shows your email address.
2. **Extension Preferences (Stored Locally):** Subtitle appearance settings (font size, backdrop opacity, text color, width, position, freeze lock, auto-pause preference, and target translation language) and the list of sites where you disable the Extension are stored locally in your browser using Chrome local storage.
3. **DeepL API Key (Stored Locally):** If you enter your own DeepL API key in the Extension, it is stored locally in your browser (`chrome.storage.local`) and is sent only in the authorization header of translation requests to DeepL's official API (`api-free.deepl.com` or `api.deepl.com`). It is never sent to Unmumble or any other server.
4. **Text selected for translation.** On a web page, the Extension sends your selected text and target language only when you choose “Translate with Unmumble”. Longer selections are sent in parts. The page URL and surrounding page text stay in your browser. For video subtitles, clicking a word, selecting a phrase or requesting a full line sends the requested text, nearby subtitle lines for context and your target language. By default, it sends this information to Unmumble (`POST /api/translate`), which forwards it to DeepL. If you enter your own DeepL API key in the Extension, it sends the translation request directly to DeepL instead.
5. **Vocabulary checks, saves and Undo.** When you request a translation that fits a vocabulary card, the Extension automatically sends the term and the suggested translation to Unmumble to check for a match (`POST /api/phrases/lookup`). If you edit the translation, it checks again after a brief pause or when you click Save. This also applies when you use a personal DeepL key. The check returns only the match status. Clicking Save sends the term and translation, plus the sentence for subtitles, to your Unmumble account (`POST /api/phrases`). When you click Undo in the same popover, the Extension requests the new card by ID (`GET /api/phrases?id=…`). It verifies the account and card before requesting removal (`DELETE /api/phrases?id=…`).

## What Data Is NOT Collected

The Extension does not collect browsing history, analytics, telemetry, or advertising identifiers. It detects HTML5 video players and reads captions in your browser. If you open a local SRT or VTT file, the file stays on your device. The same translation and vocabulary rules apply to text you select from it. You can disable the Extension per site or globally at any time.

## Third-Party Services

- **[DeepL SE](https://www.deepl.com/en/privacy)** receives the text you request for translation, your target language and any subtitle context through Unmumble or directly from the Extension when you use your own DeepL API key.
- **[Unmumble](https://unmumble.online/)** verifies your account, provides the default translation service through DeepL, checks translations against your vocabulary, and stores entries you choose to save.

## Data Retention and Deletion

- Local preferences and your DeepL API key remain in your browser until you uninstall the Extension. You can also remove the key at any time in the Extension popup.
- Saved phrases in your Unmumble account can be viewed or deleted anytime at https://unmumble.online/practice.
- You can disable the Extension on a website from the popup or revoke website permissions at `chrome://extensions`.

## Changes to This Policy

We may update this policy if the Extension's data practices change. The latest version will always be published at this URL with an updated revision date.

## Contact

For privacy questions or support, contact: [koreybadenis@gmail.com](mailto:koreybadenis@gmail.com)
```

## Distribution

The draft uses the default settings of free of charge, public visibility and all regions. The item has not been submitted for review.

## Developer Info

- **Publisher** — Unmumble
- **Verified contact** — koreybadenis@gmail.com
- **Homepage** — https://unmumble.online/
- **Support** — [Contact section](https://unmumble.online/privacy#:~:text=For%20privacy%20questions%20or%20support)
- **Official URL** — Left blank. The domain was unavailable in the verified sites list.
- **Store listing** — [Unmumble — Translate Subtitles as You Watch](https://chrome.google.com/webstore/devconsole/f53f43c5-5838-4674-9651-16dd64ab67e6/bmchgagajcocljcdiebhffambdbcalnj/edit/listing)

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 0.1.3 | 2026-12-18 | Check each translation separately, including edits and comma-separated alternatives. | Local package |
| 0.1.2 | 2026-12-18 | Simplified the short and detailed store descriptions. |
| 0.1.1 | 2026-12-18 | Updated the store title, compact name and toolbar tooltip. |
| 0.1.0 | 2026-12-17 | Initial Chrome Web Store release: per-site controls, interactive HTML5 video subtitles, contextual DeepL translation, Unmumble vocabulary sync, phrase navigation, and local .srt/.vtt upload. | Draft |

## Review Notes

### Reviewer Testing Steps

1. Sign in with Google at https://unmumble.online in the same Chrome profile. No separate password or DeepL key is needed.
2. In the extension popup, choose a target language. Play a YouTube video with English captions and turn on CC, or load a local SRT/VTT file.
3. Click a subtitle word or drag across a phrase to see the translation. Press R to replay a line.
4. Click “Save to Unmumble” for a new phrase and keep the translation popover open.
5. Click Undo in that popover and verify that “Removed” appears. Save again and verify the phrase at https://unmumble.online/practice. Reopen the word to see an inactive checkmark. Edit the translation to a different meaning and save a separate card.
6. Select English text on an ordinary HTTPS article without video. Right-click, choose “Translate with Unmumble”, edit the translation and save it. Disable **This site** and repeat to check that no popover opens.

### Submission status

The dashboard accepted `unmumble-subtitles-v0.1.2.zip` and enabled **Submit for review** on 2026-12-18. The English listing, icon, four screenshots, both promo tiles, privacy disclosures and testing steps are saved. The reviewer instructions use Google sign-in. No personal credentials were shared.
