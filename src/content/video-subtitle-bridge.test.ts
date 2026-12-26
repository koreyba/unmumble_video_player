import { afterEach, describe, expect, it, vi } from "vitest";
import {
  areHostCaptionsEnabled,
  CAPTION_SUPPRESSED_ATTR,
  readDomCaptionText,
  resolvePlayerRoot,
} from "./player-caption-dom";
import { resolveOverlayContainer } from "./shadow-mount";
import {
  extractActiveCueFromTracks,
  setNativeCueSuppressed,
  VideoSubtitleBridge,
} from "./video-subtitle-bridge";

function createFakeTextTrackList(tracks: Array<Partial<TextTrack>>): TextTrackList {
  const list = Object.assign([...tracks], {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  });
  return list as unknown as TextTrackList;
}

function attachFakeTracks(video: HTMLVideoElement, tracks: Array<Partial<TextTrack>>): void {
  const normalized = tracks.map((t) => ({
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    ...t,
  }));
  Object.defineProperty(video, "textTracks", {
    configurable: true,
    value: createFakeTextTrackList(normalized),
  });
}

afterEach(() => {
  document.body.innerHTML = "";
  setNativeCueSuppressed(document, false);
});

describe("video-subtitle-bridge helpers", () => {
  it("extracts active text, earliest startTime, and ±1 surrounding cue context", () => {
    const prevCue = { text: "Wait a second,", startTime: 8.0, endTime: 9.8 };
    const activeCue1 = { text: "Money, and give you", startTime: 10.5, endTime: 12.0 };
    const activeCue2 = { text: "all the revenue?", startTime: 10.2, endTime: 12.2 };
    const nextCue = { text: "That's the deal.", startTime: 12.6, endTime: 14.0 };

    const fakeTracks = createFakeTextTrackList([
      {
        mode: "disabled",
        kind: "subtitles",
        activeCues: [{ text: "Ignored", startTime: 1, endTime: 2 }] as unknown as TextTrackCueList,
        cues: [] as unknown as TextTrackCueList,
      },
      {
        mode: "showing",
        kind: "subtitles",
        activeCues: [activeCue1, activeCue2] as unknown as TextTrackCueList,
        cues: [prevCue, activeCue1, activeCue2, nextCue] as unknown as TextTrackCueList,
      },
    ]);

    const cue = extractActiveCueFromTracks(fakeTracks);
    expect(cue).toMatchObject({
      text: "Money, and give you\nall the revenue?",
      surroundingContext:
        "Wait a second, Money, and give you all the revenue? That's the deal.",
      startTime: 10.2,
    });
    expect(cue?.contextWindow?.activeStartIndex).toBe(1);
    expect(cue?.contextWindow?.activeEndIndex).toBe(2);
  });

  it("supports Plyr hidden TextTracks and picks the track matching the rendered DOM caption", () => {
    const ruCue = { text: "Если наблюдать после прохождения", startTime: 20, endTime: 23 };
    const enPrev = { text: "Look at the experiment.", startTime: 17, endTime: 19.5 };
    const enActive = {
      text: "If it's observed after it left the plane,\nbefore it hits its target...",
      startTime: 20,
      endTime: 23,
    };

    const fakeTracks = createFakeTextTrackList([
      {
        mode: "hidden",
        kind: "subtitles",
        activeCues: [ruCue] as unknown as TextTrackCueList,
        cues: [ruCue] as unknown as TextTrackCueList,
      },
      {
        mode: "hidden",
        kind: "subtitles",
        activeCues: [enActive] as unknown as TextTrackCueList,
        cues: [enPrev, enActive] as unknown as TextTrackCueList,
      },
    ]);

    const cue = extractActiveCueFromTracks(fakeTracks, {
      allowHidden: true,
      domCaptionHint: "If it's observed after it left the plane,\nbefore it hits its target...",
    });

    expect(cue).toMatchObject({
      text: "If it's observed after it left the plane,\nbefore it hits its target...",
      surroundingContext:
        "Look at the experiment. If it's observed after it left the plane, before it hits its target...",
      startTime: 20,
    });
    expect(cue?.contextWindow?.activeStartIndex).toBe(1);
  });

  it("ignores metadata/chapters hidden tracks and respects allowHidden=false", () => {
    const chapterCue = { text: "Chapter 1", startTime: 0, endTime: 60 };
    const enCue = { text: "Hello there", startTime: 1, endTime: 3 };
    const fakeTracks = createFakeTextTrackList([
      {
        mode: "hidden",
        kind: "chapters",
        activeCues: [chapterCue] as unknown as TextTrackCueList,
        cues: [chapterCue] as unknown as TextTrackCueList,
      },
      {
        mode: "hidden",
        kind: "subtitles",
        activeCues: [enCue] as unknown as TextTrackCueList,
        cues: [enCue] as unknown as TextTrackCueList,
      },
    ]);

    expect(extractActiveCueFromTracks(fakeTracks, { allowHidden: true })?.text).toBe(
      "Hello there",
    );
    expect(extractActiveCueFromTracks(fakeTracks, { allowHidden: false })).toBeNull();
  });

  it("adds and removes native ::cue and Plyr/Video.js caption suppression styles cleanly", () => {
    setNativeCueSuppressed(document, true);
    const style = document.getElementById("unmumble-hide-native-cue");
    expect(style).not.toBeNull();
    expect(style?.textContent).toContain("video::cue");
    expect(style?.textContent).toContain(".plyr__captions");

    setNativeCueSuppressed(document, false);
    expect(document.getElementById("unmumble-hide-native-cue")).toBeNull();
  });
});

describe("player caption bridge integration", () => {
  it("does not use a hidden track alone as evidence that subtitles are enabled", () => {
    const video = document.createElement("video");
    document.body.appendChild(video);
    const cue = { text: "Cached line", startTime: 10, endTime: 14 };
    attachFakeTracks(video, [{
      mode: "hidden",
      kind: "subtitles",
      activeCues: [cue] as unknown as TextTrackCueList,
      cues: [cue] as unknown as TextTrackCueList,
    }]);
    const bridge = new VideoSubtitleBridge(video);
    const listener = vi.fn();
    bridge.subscribe(listener);
    expect(listener.mock.calls[0]?.[0]).toBeNull();
    expect(bridge.getOrderedCues()).toEqual([]);
    bridge.destroy();
  });

  it("respects the CC switch over stale text or showing tracks, without disabling a local file", () => {
    document.body.innerHTML = `
      <div class="html5-video-player">
        <video></video>
        <button class="ytp-subtitles-button" aria-pressed="false"></button>
        <div class="ytp-caption-window-container"><span class="captions-text">Stale</span></div>
      </div>
    `;
    const video = document.querySelector("video");
    if (!video) throw new Error("Missing video");
    const cue = { text: "Stale", startTime: 0, endTime: 2 };
    attachFakeTracks(video, [{
      kind: "subtitles",
      mode: "showing",
      activeCues: [cue] as unknown as TextTrackCueList,
      cues: [cue] as unknown as TextTrackCueList,
    }]);
    const bridge = new VideoSubtitleBridge(video);
    const seen: Array<string | null> = [];
    bridge.subscribe((item) => seen.push(item?.text ?? null));
    expect(seen).toEqual([null]);
    expect(bridge.getOrderedCues()).toEqual([]);
    const local = [{ ...cue, text: "Local" }];
    bridge.setLocalCues(local);
    expect(bridge.getOrderedCues()).toEqual(local);
    bridge.setLocalCues(null);
    expect(seen).toEqual([null, "Local", null]);
    bridge.destroy();
  });

  it.each([
    ["video-js", "vjs-text-track-display", "vjs-text-track-cue"],
    ["html5-video-player", "ytp-caption-window-container", "captions-text"],
  ])(
    "does not seek through the history of hidden or removed %s captions",
    (root, container, line) => {
      document.body.innerHTML = `
        <div class="${root}">
          <video></video>
          <div class="${container}"><span class="${line}">Line</span></div>
        </div>
      `;
      const video = document.querySelector("video");
      const captions = document.querySelector<HTMLElement>(`.${container}`);
      if (!video || !captions) throw new Error("Missing video or captions");
      attachFakeTracks(video, []);
      const bridge = new VideoSubtitleBridge(video);
      bridge.subscribe(vi.fn());
      expect(bridge.getOrderedCues()).toHaveLength(1);
      captions.hidden = true;
      expect(bridge.getOrderedCues()).toEqual([]);
      captions.hidden = false;
      expect(bridge.getOrderedCues()).toHaveLength(1);
      captions.remove();
      expect(bridge.getOrderedCues()).toEqual([]);
      bridge.destroy();
    },
  );

  it("resolves .plyr root, respects plyr--captions-active, reads hidden cues, and provides ordered cues for navigation", () => {
    document.body.innerHTML = `
      <div class="plyr plyr--full-ui plyr--video plyr--captions-active">
        <div class="plyr__video-wrapper">
          <video></video>
        </div>
        <div class="plyr__captions">
          <span class="plyr__caption">If it's observed after it left the plane,<br>before it hits its target...</span>
        </div>
      </div>
    `;

    const plyr = document.querySelector<HTMLElement>(".plyr");
    const video = document.querySelector<HTMLVideoElement>("video");
    const captionEl = document.querySelector(".plyr__caption");
    if (!plyr || !video || !captionEl) {
      throw new Error("Expected Plyr DOM elements");
    }
    const cue1 = { text: "First line", startTime: 10, endTime: 12 };
    const cue2 = {
      text: "If it's observed after it left the plane,\nbefore it hits its target...",
      startTime: 15,
      endTime: 19,
    };

    attachFakeTracks(video, [
      {
        mode: "hidden",
        kind: "subtitles",
        activeCues: [cue2] as unknown as TextTrackCueList,
        cues: [cue1, cue2] as unknown as TextTrackCueList,
      },
    ]);

    expect(resolvePlayerRoot(video)).toBe(plyr);
    expect(areHostCaptionsEnabled(video)).toBe(true);
    expect(readDomCaptionText(video)).toBe(
      "If it's observed after it left the plane,\nbefore it hits its target...",
    );

    const bridge = new VideoSubtitleBridge(video);
    const seen: Array<string | null> = [];
    bridge.subscribe((cue) => seen.push(cue?.text ?? null));

    expect(seen).toEqual([
      "If it's observed after it left the plane,\nbefore it hits its target...",
    ]);
    expect(bridge.getOrderedCues()).toHaveLength(2);

    // When captions are turned off in Plyr (class removed & DOM caption cleared), bridge yields null
    plyr.classList.remove("plyr--captions-active");
    captionEl.textContent = "";
    expect(areHostCaptionsEnabled(video)).toBe(false);
    expect(bridge.getOrderedCues()).toEqual([]);

    bridge.destroy();
  });

  it("falls back to reading .plyr__caption DOM text when video.textTracks has no cues", () => {
    document.body.innerHTML = `
      <div class="plyr plyr--captions-active">
        <div class="plyr__video-wrapper"><video></video></div>
        <div class="plyr__captions">
          <span class="plyr__caption">Hello from Plyr DOM<br>second line</span>
        </div>
      </div>
    `;

    const video = document.querySelector<HTMLVideoElement>("video");
    if (!video) throw new Error("Expected video element");
    attachFakeTracks(video, []);

    const bridge = new VideoSubtitleBridge(video);
    const seen: Array<string | null> = [];
    bridge.subscribe((cue) => seen.push(cue?.text ?? null));

    expect(seen).toEqual(["Hello from Plyr DOM\nsecond line"]);
    bridge.destroy();
  });

  it("discovers unknown custom player caption containers, suppresses native captions, and picks the selected English track over Russian", () => {
    document.body.innerHTML = `
      <div class="custom-player-shell">
        <div class="video-wrap"><video></video></div>
        <div class="controls"><button>Play</button></div>
        <div class="custom-subs-wrap">
          <div class="custom-sub-line">If it's observed after it left the plane,</div>
          <div class="custom-sub-line">before it hits its target...</div>
        </div>
      </div>
    `;

    const video = document.querySelector<HTMLVideoElement>("video");
    const subsWrap = document.querySelector<HTMLElement>(".custom-subs-wrap");
    const shell = document.querySelector<HTMLElement>(".custom-player-shell");
    if (!video || !subsWrap || !shell) throw new Error("Expected custom player elements");

    const ruCue = { text: "Если наблюдать после прохождения,", startTime: 20, endTime: 23 };
    const enCue1 = { text: "Look closely.", startTime: 16, endTime: 19 };
    const enCue2 = {
      text: "If it's observed after it left the plane,\nbefore it hits its target...",
      startTime: 20,
      endTime: 23,
    };

    // Russian is track 0, English is track 1 — both in "hidden" mode
    attachFakeTracks(video, [
      {
        mode: "hidden",
        kind: "subtitles",
        activeCues: [ruCue] as unknown as TextTrackCueList,
        cues: [ruCue] as unknown as TextTrackCueList,
      },
      {
        mode: "hidden",
        kind: "subtitles",
        activeCues: [enCue2] as unknown as TextTrackCueList,
        cues: [enCue1, enCue2] as unknown as TextTrackCueList,
      },
    ]);

    setNativeCueSuppressed(document, true);
    const style = document.getElementById("unmumble-hide-native-cue");
    expect(style?.textContent).toContain(`[${CAPTION_SUPPRESSED_ATTR}="true"]`);

    const bridge = new VideoSubtitleBridge(video);
    const seen: Array<string | null> = [];
    bridge.subscribe((cue) => seen.push(cue?.text ?? null));

    // Must pick English (track 1), NOT Russian (track 0)
    expect(seen).toEqual([
      "If it's observed after it left the plane,\nbefore it hits its target...",
    ]);
    // Must suppress the discovered custom caption wrapper, never the player shell
    expect(subsWrap.getAttribute(CAPTION_SUPPRESSED_ATTR)).toBe("true");
    expect(shell.getAttribute(CAPTION_SUPPRESSED_ATTR)).toBeNull();
    // Ordered cues for prev/next navigation must come from the selected English track
    expect(bridge.getOrderedCues().map((c) => c.text)).toEqual([
      "Look closely.",
      "If it's observed after it left the plane,\nbefore it hits its target...",
    ]);

    bridge.destroy();
    expect(subsWrap.getAttribute(CAPTION_SUPPRESSED_ATTR)).toBeNull();
  });

  it("does not guess Russian track 0 when multiple hidden tracks are active but host captions are off", () => {
    document.body.innerHTML = `
      <div class="custom-player-shell">
        <div class="video-wrap"><video></video></div>
        <div class="custom-subs-wrap"></div>
      </div>
    `;

    const video = document.querySelector<HTMLVideoElement>("video");
    if (!video) throw new Error("Expected video element");

    const ruCue = { text: "Привет", startTime: 1, endTime: 3 };
    const enCue = { text: "Hello", startTime: 1, endTime: 3 };

    attachFakeTracks(video, [
      {
        mode: "hidden",
        kind: "subtitles",
        activeCues: [ruCue] as unknown as TextTrackCueList,
        cues: [ruCue] as unknown as TextTrackCueList,
      },
      {
        mode: "hidden",
        kind: "subtitles",
        activeCues: [enCue] as unknown as TextTrackCueList,
        cues: [enCue] as unknown as TextTrackCueList,
      },
    ]);

    const bridge = new VideoSubtitleBridge(video);
    const seen: Array<string | null> = [];
    bridge.subscribe((cue) => seen.push(cue?.text ?? null));

    expect(seen).toEqual([null]);
    bridge.destroy();
  });

  it("supports PlayerJS (<pjsdiv id='pjs_*_subtitle'>), suppresses native captions, and records timeline cues for navigation and context", () => {
    document.body.innerHTML = `
      <div id="cdnplayer">
        <div id="oframecdnplayer">
          <pjsdiv>
            <pjsdiv><video></video></pjsdiv>
            <pjsdiv id="pjs_cdnplayer_subtitle" style="position: absolute;">
              <span>Twenty-six across is MCM.</span>
            </pjsdiv>
          </pjsdiv>
        </div>
      </div>
    `;

    const oframe = document.getElementById("oframecdnplayer");
    const video = document.querySelector<HTMLVideoElement>("video");
    const subEl = document.getElementById("pjs_cdnplayer_subtitle");
    if (!oframe || !video || !subEl) throw new Error("Expected PlayerJS elements");

    let currentTime = 14.2;
    Object.defineProperty(video, "currentTime", {
      configurable: true,
      get: () => currentTime,
    });
    attachFakeTracks(video, []);

    setNativeCueSuppressed(document, true);
    const style = document.getElementById("unmumble-hide-native-cue");
    expect(style?.textContent).toContain('pjsdiv[id$="_subtitle"]');
    expect(resolvePlayerRoot(video)).toBe(oframe);
    expect(readDomCaptionText(video)).toBe("Twenty-six across is MCM.");

    const bridge = new VideoSubtitleBridge(video);
    const seen: Array<{ text: string; context: string; startTime: number | null } | null> = [];
    bridge.subscribe((cue) =>
      seen.push(
        cue
          ? { text: cue.text, context: cue.surroundingContext, startTime: cue.startTime }
          : null,
      ),
    );

    expect(seen[0]).toEqual({
      text: "Twenty-six across is MCM.",
      context: "Twenty-six across is MCM.",
      startTime: 14.2,
    });
    expect(bridge.getOrderedCues()).toHaveLength(1);

    // Next PlayerJS line appears at 17.0s -> recorded in timeline with previous line as context
    currentTime = 17.0;
    subEl.innerHTML = "<span>That's Roman numerals.</span>";
    const secondSeen: Array<{ text: string; context: string } | null> = [];
    bridge.subscribe((cue) =>
      secondSeen.push(cue ? { text: cue.text, context: cue.surroundingContext } : null),
    );

    expect(secondSeen[0]).toEqual({
      text: "That's Roman numerals.",
      context: "Twenty-six across is MCM. That's Roman numerals.",
    });
    expect(bridge.getOrderedCues().map((c) => c.text)).toEqual([
      "Twenty-six across is MCM.",
      "That's Roman numerals.",
    ]);
    subEl.textContent = "";
    expect(bridge.getOrderedCues()).toEqual([]);

    bridge.destroy();
  });

  it("supports YouTube (.html5-video-player & .ytp-caption-window-container) with multi-segment lines and SPA video changes", () => {
    document.body.innerHTML = `
      <div id="movie_player" class="html5-video-player">
        <div class="html5-video-container">
          <video class="video-stream html5-main-video"></video>
        </div>
        <div class="ytp-caption-window-container">
          <div class="caption-window ytp-caption-window-bottom">
            <span class="captions-text">
              <span class="caption-visual-line">
                <span class="ytp-caption-segment">Hello everyone,</span>
                <span class="ytp-caption-segment"> welcome back</span>
              </span>
              <span class="caption-visual-line">
                <span class="ytp-caption-segment">to the channel.</span>
              </span>
            </span>
          </div>
        </div>
      </div>
    `;

    const ytPlayer = document.getElementById("movie_player");
    const video = document.querySelector<HTMLVideoElement>("video");
    if (!ytPlayer || !video) throw new Error("Expected YouTube player elements");

    let currentTime = 5.0;
    let currentSrc = "blob:https://www.youtube.com/video-1";
    Object.defineProperty(video, "currentTime", {
      configurable: true,
      get: () => currentTime,
    });
    Object.defineProperty(video, "currentSrc", {
      configurable: true,
      get: () => currentSrc,
    });
    attachFakeTracks(video, []);

    setNativeCueSuppressed(document, true);
    const style = document.getElementById("unmumble-hide-native-cue");
    expect(style?.textContent).toContain(".ytp-caption-window-container");
    expect(resolvePlayerRoot(video)).toBe(ytPlayer);
    expect(readDomCaptionText(video)).toBe(
      "Hello everyone, welcome back\nto the channel.",
    );

    // Regression guard: when YouTube puts an outer page wrapper (<ytd-watch-flexy>) into
    // fullscreen, the overlay MUST stay mounted in .html5-video-player (not the full page).
    const outerWatchPage = document.createElement("div");
    outerWatchPage.appendChild(ytPlayer);
    document.body.appendChild(outerWatchPage);
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      value: outerWatchPage,
    });
    expect(resolveOverlayContainer(video)).toBe(ytPlayer);
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      value: null,
    });

    const bridge = new VideoSubtitleBridge(video);
    const seen: Array<string | null> = [];
    bridge.subscribe((cue) => seen.push(cue?.text ?? null));

    expect(seen).toEqual(["Hello everyone, welcome back\nto the channel."]);
    expect(bridge.getOrderedCues()).toHaveLength(1);

    // SPA navigation to a new YouTube video clears observed cue history
    currentSrc = "blob:https://www.youtube.com/video-2";
    currentTime = 0.0;
    video.dispatchEvent(new Event("loadedmetadata"));
    expect(bridge.getOrderedCues()).toEqual([]);

    bridge.destroy();
  });

  it("never flashes a hidden Russian track during a cue gap on a native showing English track", () => {
    const video = document.createElement("video");
    document.body.appendChild(video);

    const ruCue = { text: "Я же говорил тебе не делать этого.", startTime: 10, endTime: 13.4 };
    const enCue1 = { text: "I told you not to do that.", startTime: 10, endTime: 12.8 };
    const enCue2 = { text: "Now look what happened.", startTime: 13.5, endTime: 15.2 };

    const ruTrack: Partial<TextTrack> = {
      mode: "hidden",
      kind: "subtitles",
      activeCues: [ruCue] as unknown as TextTrackCueList,
      cues: [ruCue] as unknown as TextTrackCueList,
    };
    const enTrack: Partial<TextTrack> = {
      mode: "showing",
      kind: "subtitles",
      activeCues: [enCue1] as unknown as TextTrackCueList,
      cues: [enCue1, enCue2] as unknown as TextTrackCueList,
    };

    attachFakeTracks(video, [ruTrack, enTrack]);

    const bridge = new VideoSubtitleBridge(video);
    const seen: Array<string | null> = [];
    bridge.subscribe((cue) => seen.push(cue?.text ?? null));
    expect(seen).toEqual(["I told you not to do that."]);

    // English cue #1 ends at 12.8s while hidden Russian cue #1 still lingers until 13.4s
    const attachedEnTrack = video.textTracks[1] as unknown as {
      activeCues: TextTrackCueList;
      mode: TextTrackMode;
    };
    attachedEnTrack.activeCues = [] as unknown as TextTrackCueList;

    expect(extractActiveCueFromTracks(video.textTracks)).toBeNull();

    const gapSeen: Array<string | null> = [];
    bridge.subscribe((cue) => gapSeen.push(cue?.text ?? null));
    expect(gapSeen).toEqual([null]);
    expect(bridge.getOrderedCues().map((c) => c.text)).toEqual([
      "I told you not to do that.",
      "Now look what happened.",
    ]);

    // English track temporarily becomes disabled during track switch while Russian stays hidden
    attachedEnTrack.mode = "disabled";
    const switchSeen: Array<string | null> = [];
    bridge.subscribe((cue) => switchSeen.push(cue?.text ?? null));
    expect(switchSeen).toEqual([null]);
    expect(bridge.getOrderedCues()).toEqual([]);

    bridge.destroy();
  });

  it("never flashes a hidden Russian track in Plyr/custom players when English cue ends earlier than Russian cue", () => {
    document.body.innerHTML = `
      <div class="plyr plyr--full-ui plyr--video plyr--captions-active">
        <div class="plyr__video-wrapper"><video></video></div>
        <div class="plyr__captions">
          <span class="plyr__caption">I told you not to do that.</span>
        </div>
      </div>
    `;

    const video = document.querySelector<HTMLVideoElement>("video");
    const captionEl = document.querySelector<HTMLElement>(".plyr__caption");
    if (!video || !captionEl) throw new Error("Expected Plyr DOM elements");

    const ruCue = { text: "Я же говорил тебе не делать этого.", startTime: 10, endTime: 13.4 };
    const enCue1 = { text: "I told you not to do that.", startTime: 10, endTime: 12.8 };
    const enCue2 = { text: "Now look what happened.", startTime: 13.5, endTime: 15.2 };

    const ruTrack: Partial<TextTrack> = {
      mode: "hidden",
      kind: "subtitles",
      activeCues: [ruCue] as unknown as TextTrackCueList,
      cues: [ruCue] as unknown as TextTrackCueList,
    };
    const enTrack: Partial<TextTrack> = {
      mode: "hidden",
      kind: "subtitles",
      activeCues: [enCue1] as unknown as TextTrackCueList,
      cues: [enCue1, enCue2] as unknown as TextTrackCueList,
    };

    attachFakeTracks(video, [ruTrack, enTrack]);

    const bridge = new VideoSubtitleBridge(video);
    const initial: Array<string | null> = [];
    bridge.subscribe((cue) => initial.push(cue?.text ?? null));
    expect(initial).toEqual(["I told you not to do that."]);

    // Frame A: English cue #1 ends in textTracks 1 frame before Plyr clears .plyr__caption;
    // Russian is now the ONLY hidden track with an active cue. Must keep English, never flash Russian.
    const attachedEnTrack = video.textTracks[1] as unknown as {
      activeCues: TextTrackCueList;
    };
    attachedEnTrack.activeCues = [] as unknown as TextTrackCueList;

    expect(
      extractActiveCueFromTracks(video.textTracks, {
        allowHidden: true,
        domCaptionHint: "I told you not to do that.",
        requireDomMatchWhenMultiple: true,
      }),
    ).toBeNull();

    const staleDomSeen: Array<string | null> = [];
    bridge.subscribe((cue) => staleDomSeen.push(cue?.text ?? null));
    expect(staleDomSeen).toEqual(["I told you not to do that."]);

    // Frame B: Plyr clears .plyr__caption during the gap while Russian cue still lingers.
    // Must emit null (never Russian) and keep ordered cues locked to English.
    captionEl.textContent = "";
    const gapSeen: Array<string | null> = [];
    bridge.subscribe((cue) => gapSeen.push(cue?.text ?? null));
    expect(gapSeen).toEqual([null]);
    expect(bridge.getOrderedCues().map((c) => c.text)).toEqual([
      "I told you not to do that.",
      "Now look what happened.",
    ]);

    bridge.destroy();
  });

  it("never flashes Russian when an unknown custom player removes its caption node during a cue gap", () => {
    document.body.innerHTML = `
      <div class="custom-player-shell">
        <div class="video-wrap"><video></video></div>
        <div class="custom-subs-wrap"><span class="line">I told you not to do that.</span></div>
      </div>
    `;

    const video = document.querySelector<HTMLVideoElement>("video");
    const subsWrap = document.querySelector<HTMLElement>(".custom-subs-wrap");
    if (!video || !subsWrap) throw new Error("Expected custom player elements");

    const ruCue = { text: "Я же говорил тебе не делать этого.", startTime: 10, endTime: 13.4 };
    const enCue = { text: "I told you not to do that.", startTime: 10, endTime: 12.8 };

    const ruTrack: Partial<TextTrack> = {
      mode: "hidden",
      kind: "subtitles",
      activeCues: [ruCue] as unknown as TextTrackCueList,
      cues: [ruCue] as unknown as TextTrackCueList,
    };
    const enTrack: Partial<TextTrack> = {
      mode: "hidden",
      kind: "subtitles",
      activeCues: [enCue] as unknown as TextTrackCueList,
      cues: [enCue] as unknown as TextTrackCueList,
    };

    attachFakeTracks(video, [ruTrack, enTrack]);

    const bridge = new VideoSubtitleBridge(video);
    const initial: Array<string | null> = [];
    bridge.subscribe((cue) => initial.push(cue?.text ?? null));
    expect(initial).toEqual(["I told you not to do that."]);

    // Host player unmounts the caption element between cues while Russian cue still lingers
    subsWrap.remove();
    const attachedEnTrack = video.textTracks[1] as unknown as {
      activeCues: TextTrackCueList;
    };
    attachedEnTrack.activeCues = [] as unknown as TextTrackCueList;

    const gapSeen: Array<string | null> = [];
    bridge.subscribe((cue) => gapSeen.push(cue?.text ?? null));
    expect(gapSeen).toEqual([null]);
    expect(bridge.getOrderedCues()).toEqual([]);

    bridge.destroy();
  });
});
