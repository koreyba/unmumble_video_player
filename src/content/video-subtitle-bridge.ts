import {
  buildSurroundingContext,
  sliceCueContextWindow,
  type ContextCueItem,
  type CueContextWindow,
} from "../domain/subtitles/context-window";
import { recordObservedDomCue } from "../domain/subtitles/observed-cues";
import { collapseSubtitleContext, sanitizeSubtitleText } from "../domain/subtitles/sanitize";
import type { TimedSubtitleCue } from "../domain/subtitles/vtt-parser";
import {
  areHostCaptionsEnabled,
  CAPTION_SUPPRESSED_ATTR,
  findMatchingCaptionElement,
  isMutationOutsideOverlay,
  normalizeCaptionComparisonKey,
  readDomCaptionText,
  readElementLinesWithBreaks,
  resolveCaptionSearchRoot,
} from "./player-caption-dom";

export interface LiveSubtitleCue {
  readonly text: string;
  readonly surroundingContext: string;
  readonly startTime: number | null;
  readonly contextWindow?: CueContextWindow | null;
}

export type CueListener = (cue: LiveSubtitleCue | null) => void;

export interface ExtractTrackCueOptions {
  readonly allowHidden?: boolean;
  readonly domCaptionHint?: string;
  readonly requireDomMatchWhenMultiple?: boolean;
}

const NATIVE_CUE_STYLE_ID = "unmumble-hide-native-cue";

function readVttCueText(cue: TextTrackCue): string {
  const maybeVtt = cue as TextTrackCue & { text?: unknown };
  return typeof maybeVtt.text === "string" ? maybeVtt.text.trim() : "";
}

function isSubtitleTrackKind(track: TextTrack): boolean {
  const kind = track.kind;
  return !kind || kind === "subtitles" || kind === "captions";
}

function buildContextFromTrackCues(
  track: TextTrack,
  activeCues: readonly TextTrackCue[],
  fallbackText: string,
): {
  readonly surroundingContext: string;
  readonly contextWindow: CueContextWindow | null;
} {
  const trackCues = track.cues;
  if (!trackCues || trackCues.length === 0 || activeCues.length === 0) {
    return {
      surroundingContext: collapseSubtitleContext(sanitizeSubtitleText(fallbackText)),
      contextWindow: null,
    };
  }

  const allItems: ContextCueItem[] = [];
  let activeStartIndex = -1;
  let activeEndIndex = -1;

  for (let i = 0; i < trackCues.length; i += 1) {
    const cue = trackCues[i];
    if (!cue) continue;
    allItems.push({
      startTime: cue.startTime,
      endTime: cue.endTime,
      text: readVttCueText(cue),
    });
    if (activeCues.includes(cue)) {
      if (activeStartIndex === -1) activeStartIndex = allItems.length - 1;
      activeEndIndex = allItems.length - 1;
    }
  }

  if (activeStartIndex < 0) {
    return {
      surroundingContext: collapseSubtitleContext(sanitizeSubtitleText(fallbackText)),
      contextWindow: null,
    };
  }

  return {
    surroundingContext:
      buildSurroundingContext(allItems, activeStartIndex, activeEndIndex) ||
      collapseSubtitleContext(sanitizeSubtitleText(fallbackText)),
    contextWindow: sliceCueContextWindow(allItems, activeStartIndex, activeEndIndex),
  };
}

interface ExtractedTrackMatch {
  readonly track: TextTrack;
  readonly cue: LiveSubtitleCue;
}

function extractCueFromSingleTrack(track: TextTrack): ExtractedTrackMatch | null {
  if (!track.activeCues || track.activeCues.length === 0) return null;

  const lines: string[] = [];
  const activeList: TextTrackCue[] = [];
  let earliestStart: number | null = null;

  for (let j = 0; j < track.activeCues.length; j += 1) {
    const cue = track.activeCues[j];
    if (!cue) continue;
    const text = readVttCueText(cue);
    if (text) {
      lines.push(text);
      activeList.push(cue);
      if (
        Number.isFinite(cue.startTime) &&
        (earliestStart === null || cue.startTime < earliestStart)
      ) {
        earliestStart = cue.startTime;
      }
    }
  }

  if (lines.length === 0) return null;

  const text = lines.join("\n");
  const { surroundingContext, contextWindow } = buildContextFromTrackCues(
    track,
    activeList,
    text,
  );
  return {
    track,
    cue: { text, surroundingContext, startTime: earliestStart, contextWindow },
  };
}

function collectHiddenTrackMatches(tracks: TextTrackList): ExtractedTrackMatch[] {
  const hiddenMatches: ExtractedTrackMatch[] = [];
  for (let i = 0; i < tracks.length; i += 1) {
    const track = tracks[i];
    if (!track || track.mode !== "hidden" || !isSubtitleTrackKind(track)) continue;
    const match = extractCueFromSingleTrack(track);
    if (match) {
      hiddenMatches.push(match);
    }
  }
  return hiddenMatches;
}

function findShowingTrackMatch(tracks: TextTrackList): ExtractedTrackMatch | null {
  for (let i = 0; i < tracks.length; i += 1) {
    const track = tracks[i];
    if (!track || track.mode !== "showing" || !isSubtitleTrackKind(track)) continue;
    const match = extractCueFromSingleTrack(track);
    if (match) return match;
  }
  return null;
}

function pickHiddenMatchByHint(
  hiddenMatches: readonly ExtractedTrackMatch[],
  hintKey: string,
): ExtractedTrackMatch | null {
  if (!hintKey) return null;

  const exact = hiddenMatches.find(
    (candidate) => normalizeCaptionComparisonKey(candidate.cue.text) === hintKey,
  );
  if (exact) return exact;

  return (
    hiddenMatches.find((candidate) => {
      const key = normalizeCaptionComparisonKey(candidate.cue.text);
      if (key.length < 4 || hintKey.length < 4) return false;
      return (
        Math.abs(key.length - hintKey.length) <= 12 &&
        (key.includes(hintKey) || hintKey.includes(key))
      );
    }) ?? null
  );
}

export function extractActiveCueFromTracks(
  tracks: TextTrackList,
  options?: ExtractTrackCueOptions,
): LiveSubtitleCue | null {
  const showing = findShowingTrackMatch(tracks);
  if (showing) return showing.cue;

  const allowHidden = options?.allowHidden ?? true;
  if (!allowHidden) return null;

  const hiddenMatches = collectHiddenTrackMatches(tracks);
  if (hiddenMatches.length === 0) return null;

  const hintKey = options?.domCaptionHint
    ? normalizeCaptionComparisonKey(options.domCaptionHint)
    : "";

  if (hintKey) {
    const matched = pickHiddenMatchByHint(hiddenMatches, hintKey);
    if (matched) return matched.cue;
  }

  if (options?.requireDomMatchWhenMultiple && hiddenMatches.length > 1) {
    return null;
  }

  return hiddenMatches[0]?.cue ?? null;
}

export function setNativeCueSuppressed(doc: Document, suppressed: boolean): void {
  const existing = doc.getElementById(NATIVE_CUE_STYLE_ID);
  if (!suppressed) {
    existing?.remove();
    return;
  }
  if (existing) return;

  const style = doc.createElement("style");
  style.id = NATIVE_CUE_STYLE_ID;
  style.textContent = `
    video::cue,
    video::-webkit-media-text-track-display,
    video::-webkit-media-text-track-container {
      opacity: 0 !important;
      visibility: hidden !important;
      color: transparent !important;
      background: transparent !important;
      text-shadow: none !important;
    }
    .ytp-caption-window-container,
    .plyr__captions,
    .vjs-text-track-display,
    pjsdiv[id$="_subtitle"],
    [id^="pjs_"][id$="_subtitle"],
    [${CAPTION_SUPPRESSED_ATTR}="true"] {
      opacity: 0 !important;
      visibility: hidden !important;
      pointer-events: none !important;
    }
  `;
  (doc.head ?? doc.documentElement).appendChild(style);
}

function readTrackOrderedCues(track: TextTrack): readonly ContextCueItem[] {
  if (!track.cues || track.cues.length === 0) return [];
  const items: ContextCueItem[] = [];
  for (let j = 0; j < track.cues.length; j += 1) {
    const cue = track.cues[j];
    if (!cue) continue;
    const text = readVttCueText(cue);
    if (!text) continue;
    items.push({
      startTime: cue.startTime,
      endTime: cue.endTime,
      text,
    });
  }
  return items;
}

export class VideoSubtitleBridge {
  private readonly video: HTMLVideoElement;
  private readonly listeners = new Set<CueListener>();
  private readonly attachedTracks = new Set<TextTrack>();
  private localCues: readonly TimedSubtitleCue[] | null = null;
  private observedDomCues: ContextCueItem[] = [];
  private lastMediaSrc = "";
  private lastActiveTrack: TextTrack | null = null;
  private discoveredCaptionEl: HTMLElement | null = null;
  private observedRoot: HTMLElement | null = null;
  private domObserver: MutationObserver | null = null;
  private lastEmittedKey = "";
  private rafScheduled = false;

  constructor(video: HTMLVideoElement) {
    this.video = video;
    this.bindTrackListeners();
    this.syncPlayerContainer();
    this.video.textTracks.addEventListener("addtrack", this.handleTracksChanged);
    this.video.textTracks.addEventListener("removetrack", this.handleTracksChanged);
    this.video.textTracks.addEventListener("change", this.handleTracksChanged);
    this.lastMediaSrc = video.currentSrc || video.src || "";
    this.video.addEventListener("timeupdate", this.scheduleRefresh);
    this.video.addEventListener("seeked", this.scheduleRefresh);
    this.video.addEventListener("emptied", this.handleMediaEmptied);
    this.video.addEventListener("loadedmetadata", this.handleLoadedMetadata);
  }

  subscribe(listener: CueListener): () => void {
    this.listeners.add(listener);
    listener(this.readCurrentCue());
    return () => {
      this.listeners.delete(listener);
    };
  }

  syncPlayerContainer(): void {
    const nextRoot = resolveCaptionSearchRoot(this.video);
    if (nextRoot === this.observedRoot) return;

    this.domObserver?.disconnect();
    this.domObserver = null;
    this.observedRoot = nextRoot;

    if (!nextRoot || typeof MutationObserver === "undefined") return;

    this.domObserver = new MutationObserver((records) => {
      if (isMutationOutsideOverlay(records)) {
        this.scheduleRefresh();
      }
    });
    this.domObserver.observe(nextRoot, {
      attributes: true,
      attributeFilter: ["class"],
      childList: true,
      characterData: true,
      subtree: true,
    });
  }

  setLocalCues(cues: readonly TimedSubtitleCue[] | null): void {
    this.localCues = cues && cues.length > 0 ? cues : null;
    this.lastEmittedKey = "__force__";
    this.emitCurrentCue();
  }

  hasLocalCues(): boolean {
    return this.localCues !== null;
  }

  getOrderedCues(): readonly ContextCueItem[] {
    if (this.localCues) {
      return this.localCues;
    }

    const tracks = this.video.textTracks;
    for (let i = 0; i < tracks.length; i += 1) {
      const track = tracks[i];
      if (!track || track.mode !== "showing" || !isSubtitleTrackKind(track)) continue;
      const items = readTrackOrderedCues(track);
      if (items.length > 0) return items;
    }

    if (!areHostCaptionsEnabled(this.video)) {
      return [];
    }

    if (
      this.lastActiveTrack &&
      this.lastActiveTrack.mode === "hidden" &&
      isSubtitleTrackKind(this.lastActiveTrack)
    ) {
      const items = readTrackOrderedCues(this.lastActiveTrack);
      if (items.length > 0) return items;
    }

    const hiddenSubtitleTracks: TextTrack[] = [];
    for (let i = 0; i < tracks.length; i += 1) {
      const track = tracks[i];
      if (!track || track.mode !== "hidden" || !isSubtitleTrackKind(track)) continue;
      if (track.cues && track.cues.length > 0) {
        hiddenSubtitleTracks.push(track);
      }
    }

    if (hiddenSubtitleTracks.length === 1 && hiddenSubtitleTracks[0]) {
      return readTrackOrderedCues(hiddenSubtitleTracks[0]);
    }

    if (this.observedDomCues.length > 0) {
      return this.observedDomCues;
    }

    return [];
  }

  getVideo(): HTMLVideoElement {
    return this.video;
  }

  destroy(): void {
    this.video.textTracks.removeEventListener("addtrack", this.handleTracksChanged);
    this.video.textTracks.removeEventListener("removetrack", this.handleTracksChanged);
    this.video.textTracks.removeEventListener("change", this.handleTracksChanged);
    this.video.removeEventListener("timeupdate", this.scheduleRefresh);
    this.video.removeEventListener("seeked", this.scheduleRefresh);
    this.video.removeEventListener("emptied", this.handleMediaEmptied);
    this.video.removeEventListener("loadedmetadata", this.handleLoadedMetadata);

    this.domObserver?.disconnect();
    this.domObserver = null;
    this.observedRoot = null;

    if (this.discoveredCaptionEl) {
      this.discoveredCaptionEl.removeAttribute(CAPTION_SUPPRESSED_ATTR);
      this.discoveredCaptionEl = null;
    }

    for (const track of this.attachedTracks) {
      track.removeEventListener("cuechange", this.scheduleRefresh);
    }
    this.attachedTracks.clear();
    this.listeners.clear();
  }

  private bindTrackListeners(): void {
    const tracks = this.video.textTracks;
    for (let i = 0; i < tracks.length; i += 1) {
      const track = tracks[i];
      if (!track || this.attachedTracks.has(track)) continue;
      track.addEventListener("cuechange", this.scheduleRefresh);
      this.attachedTracks.add(track);
    }
  }

  private readonly handleTracksChanged = (): void => {
    this.bindTrackListeners();
    this.scheduleRefresh();
  };

  private readonly handleMediaEmptied = (): void => {
    this.observedDomCues = [];
    this.lastActiveTrack = null;
    this.lastMediaSrc = this.video.currentSrc || this.video.src || "";
    this.scheduleRefresh();
  };

  private readonly handleLoadedMetadata = (): void => {
    const nextSrc = this.video.currentSrc || this.video.src || "";
    if (nextSrc && nextSrc !== this.lastMediaSrc) {
      this.observedDomCues = [];
      this.lastActiveTrack = null;
      this.lastMediaSrc = nextSrc;
    }
    this.scheduleRefresh();
  };

  private readonly scheduleRefresh = (): void => {
    if (this.rafScheduled) return;
    this.rafScheduled = true;
    requestAnimationFrame(() => {
      this.rafScheduled = false;
      this.emitCurrentCue();
    });
  };

  private markSuppressedCaptionElement(element: HTMLElement): void {
    if (this.discoveredCaptionEl && this.discoveredCaptionEl !== element) {
      this.discoveredCaptionEl.removeAttribute(CAPTION_SUPPRESSED_ATTR);
    }
    element.setAttribute(CAPTION_SUPPRESSED_ATTR, "true");
    this.discoveredCaptionEl = element;
  }

  private readKnownDomCaptionText(): string {
    if (this.discoveredCaptionEl?.isConnected) {
      const text = readElementLinesWithBreaks(this.discoveredCaptionEl);
      if (text) return text;
    }
    return readDomCaptionText(this.video);
  }

  private readCurrentCue(): LiveSubtitleCue | null {
    if (this.localCues) {
      const t = this.video.currentTime;
      for (let i = this.localCues.length - 1; i >= 0; i -= 1) {
        const cue = this.localCues[i];
        if (cue && t >= cue.startTime && t <= cue.endTime) {
          const surroundingContext =
            buildSurroundingContext(this.localCues, i, i) ||
            collapseSubtitleContext(sanitizeSubtitleText(cue.text));
          return {
            text: cue.text,
            surroundingContext,
            startTime: cue.startTime,
            contextWindow: sliceCueContextWindow(this.localCues, i, i),
          };
        }
      }
      return null;
    }

    // Priority 1: native "showing" track
    const showingMatch = findShowingTrackMatch(this.video.textTracks);
    if (showingMatch) {
      this.lastActiveTrack = showingMatch.track;
      return showingMatch.cue;
    }

    // Priority 2: "hidden" tracks rendered by custom players (Plyr, Alloha, Video.js, etc.)
    const allowHidden = areHostCaptionsEnabled(this.video);
    const knownDomText = this.readKnownDomCaptionText();

    if (allowHidden) {
      const hiddenMatches = collectHiddenTrackMatches(this.video.textTracks);
      if (hiddenMatches.length > 0) {
        if (knownDomText) {
          const matched = pickHiddenMatchByHint(
            hiddenMatches,
            normalizeCaptionComparisonKey(knownDomText),
          );
          if (matched) {
            this.lastActiveTrack = matched.track;
            return matched.cue;
          }
        }

        // Dynamically locate whatever DOM element the player is rendering captions into,
        // suppress it to avoid duplicate subtitles, and select the exact active language track.
        const candidateKeys = hiddenMatches.map((m) =>
          normalizeCaptionComparisonKey(m.cue.text),
        );
        const discovered = findMatchingCaptionElement(this.video, candidateKeys);
        if (discovered) {
          this.markSuppressedCaptionElement(discovered.element);
          const matched = hiddenMatches[discovered.candidateIndex];
          if (matched) {
            this.lastActiveTrack = matched.track;
            return matched.cue;
          }
        }

        // If a previously discovered host caption container is currently empty while
        // hidden tracks have active cues, the user turned captions OFF in the host player.
        if (this.discoveredCaptionEl?.isConnected && !knownDomText) {
          return null;
        }

        // Never guess an arbitrary language when multiple hidden tracks are active
        // without DOM confirmation (avoids showing Russian when English is selected or off).
        if (hiddenMatches.length === 1 && hiddenMatches[0]) {
          this.lastActiveTrack = hiddenMatches[0].track;
          return hiddenMatches[0].cue;
        }

        return null;
      }
    }

    // Priority 3: DOM-only fallback when custom player (e.g. PlayerJS) renders captions
    // directly into DOM elements without exposing cues on video.textTracks.
    if (knownDomText) {
      const recorded = recordObservedDomCue(
        this.observedDomCues,
        knownDomText,
        this.video.currentTime,
      );
      this.observedDomCues = recorded.cues;
      const surroundingContext =
        buildSurroundingContext(this.observedDomCues, recorded.index, recorded.index) ||
        collapseSubtitleContext(sanitizeSubtitleText(knownDomText));
      return {
        text: knownDomText,
        surroundingContext,
        startTime: recorded.cue.startTime,
        contextWindow: sliceCueContextWindow(
          this.observedDomCues,
          recorded.index,
          recorded.index,
        ),
      };
    }

    return null;
  }

  private emitCurrentCue(): void {
    const cue = this.readCurrentCue();
    const key = cue
      ? `${cue.startTime ?? ""}::${cue.text}::${cue.surroundingContext}`
      : "";
    if (key === this.lastEmittedKey) return;
    this.lastEmittedKey = key;

    for (const listener of this.listeners) {
      listener(cue);
    }
  }
}
