import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { STORAGE_KEYS } from "../background/storage";
import {
  DEFAULT_PREFERENCES,
  parsePreferences,
  type PlayerPreferences,
} from "../domain/settings/preferences";
import {
  buildSentenceContext,
  buildSurroundingContext,
  extractSentenceFromText,
  sliceCueContextWindow,
} from "../domain/subtitles/context-window";
import {
  findNextCueTarget,
  findPreviousCueTarget,
  findRepeatCueTarget,
} from "../domain/subtitles/cue-navigation";
import { collapseSubtitleContext, sanitizeSubtitleText } from "../domain/subtitles/sanitize";
import {
  extractPhraseFromTokenRange,
  tokenizeSubtitleCue,
  type TokenizedSubtitleCue,
} from "../domain/subtitles/tokenize";
import { parseSubtitleFile } from "../domain/subtitles/vtt-parser";
import { collectFrameHosts, isAnyHostDisabled } from "../shared/site-access";
import { requestUnmumbleStatus } from "./messaging";
import { isPageLookupTarget, resolveOverlayContainer } from "./shadow-mount";
import { useLookup, type SelectionAnchor } from "./use-lookup";
import {
  setNativeCueSuppressed,
  type LiveSubtitleCue,
  type VideoSubtitleBridge,
} from "./video-subtitle-bridge";

function resolveCueContext(
  cue: TokenizedSubtitleCue,
  liveCue: LiveSubtitleCue | null,
  selectedText: string,
): { readonly contextSentence: string; readonly surroundingContext: string } {
  const surroundingContext = liveCue?.surroundingContext || cue.contextSentence;
  const contextSentence =
    (liveCue?.contextWindow
      ? buildSentenceContext(liveCue.contextWindow, { selectedText })
      : extractSentenceFromText(cue.rawText, selectedText)) || cue.contextSentence;
  return { contextSentence, surroundingContext };
}

const SEEK_TOLERANCE_SECONDS = 0.6;

const PLAYER_CONTROL_SELECTOR =
  'button, a, input, select, textarea, [role="button"], [role="slider"], [role="menuitem"], .plyr__controls, .vjs-control-bar, .ytp-chrome-bottom, .ytp-chrome-top, .ytp-popup';

function isPlayerControlTarget(event: Event): boolean {
  for (const node of event.composedPath()) {
    if (node instanceof HTMLElement && node.matches(PLAYER_CONTROL_SELECTOR)) {
      return true;
    }
  }
  return false;
}

function swallowNextClick(win: Window): void {
  let active = true;
  const cleanup = () => {
    if (!active) return;
    active = false;
    win.removeEventListener("click", blockClick, true);
  };
  const blockClick = (clickEvent: MouseEvent) => {
    clickEvent.preventDefault();
    clickEvent.stopImmediatePropagation();
    cleanup();
  };
  win.addEventListener("click", blockClick, true);
  win.setTimeout(cleanup, 400);
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

function mergeRects(a: SelectionAnchor, b: SelectionAnchor): SelectionAnchor {
  const left = Math.min(a.left, b.left);
  const top = Math.min(a.top, b.top);
  const right = Math.max(a.left + a.width, b.left + b.width);
  const bottom = Math.max(a.top + a.height, b.top + b.height);
  return { left, top, width: right - left, height: bottom - top };
}

function getChromeStorage(): typeof chrome.storage | null {
  try {
    return typeof chrome !== "undefined" ? chrome.storage ?? null : null;
  } catch {
    return null;
  }
}

export function useContentOverlay(bridge: VideoSubtitleBridge) {
  const [preferences, setPreferences] = useState<PlayerPreferences>(DEFAULT_PREFERENCES);
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [liveCue, setLiveCue] = useState<LiveSubtitleCue | null>(null);
  const [subtitlesVisible, setSubtitlesVisible] = useState(true);
  const [localFileName, setLocalFileName] = useState<string | null>(null);
  const [dragAnchorId, setDragAnchorId] = useState<number | null>(null);
  const [dragFocusId, setDragFocusId] = useState<number | null>(null);

  const didAutoPauseRef = useRef(false);
  const dragAnchorRef = useRef<number | null>(null);
  const dragFocusRef = useRef<number | null>(null);
  const anchorRectRef = useRef<SelectionAnchor | null>(null);
  const focusRectRef = useRef<SelectionAnchor | null>(null);
  const lastClickedTokenRef = useRef<number | null>(null);
  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const liveCueRef = useRef(liveCue);
  liveCueRef.current = liveCue;
  const navStateRef = useRef<{
    index: number;
    seekTime: number;
    holdUntil: number;
  } | null>(null);

  const video = bridge.getVideo();

  const frameHosts = useMemo(() => {
    const doc = video.ownerDocument;
    const win = doc.defaultView ?? window;
    return collectFrameHosts(win, doc);
  }, [video.ownerDocument]);

  const isActiveOnSite =
    isSignedIn &&
    preferences.enabled &&
    !isAnyHostDisabled(preferences.disabledHosts, frameHosts);

  const { lookup, clearLookup, beginLookup, clearCache, popoverActions } =
    useLookup(preferences.targetLanguage, isActiveOnSite);

  const clearSelection = useCallback(() => {
    clearLookup();
    dragAnchorRef.current = null;
    dragFocusRef.current = null;
    lastClickedTokenRef.current = null;
    setDragAnchorId(null);
    setDragFocusId(null);
  }, [clearLookup]);

  // Load initial preferences, verify mandatory Unmumble sign-in, and react to updates
  useEffect(() => {
    let active = true;
    const doc = video.ownerDocument;
    const win = doc.defaultView ?? window;

    let accountId: string | null = null;
    let authRequest = 0;
    const refreshAuthStatus = async () => {
      const request = ++authRequest;
      const res = await requestUnmumbleStatus();
      if (!active || request !== authRequest) return;
      const nextId = res.ok ? res.data.user?.id ?? null : null;
      if (nextId !== accountId) {
        clearSelection();
        clearCache();
        didAutoPauseRef.current = false;
        accountId = nextId;
      }
      setIsSignedIn(Boolean(nextId));
    };

    void (async () => {
      try {
        const localStorage = getChromeStorage()?.local;
        if (localStorage) {
          const stored = await localStorage.get(STORAGE_KEYS.PREFERENCES);
          if (active) {
            setPreferences(parsePreferences(stored[STORAGE_KEYS.PREFERENCES]));
          }
        }
      } catch {
        // Fallback to defaults if storage unavailable or extension context invalidated
      }
      await refreshAuthStatus();
    })();

    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ) => {
      if (areaName !== "local") return;
      const prefChange = changes[STORAGE_KEYS.PREFERENCES];
      if (prefChange) {
        const next = parsePreferences(prefChange.newValue);
        if (!next.enabled || isAnyHostDisabled(next.disabledHosts, frameHosts)) {
          clearSelection();
          didAutoPauseRef.current = false;
        }
        setPreferences(next);
      }
      if (changes[STORAGE_KEYS.DEEPL_API_KEY]) {
        clearCache();
      }
    };

    const handleVisibilityOrFocus = () => {
      if (doc.visibilityState === "visible") {
        void refreshAuthStatus();
      }
    };

    const storageEvents = getChromeStorage()?.onChanged ?? null;
    if (storageEvents) {
      try {
        storageEvents.addListener(handleStorageChange);
      } catch {
        // Ignore if extension context was invalidated
      }
    }
    doc.addEventListener("visibilitychange", handleVisibilityOrFocus);
    win.addEventListener("focus", handleVisibilityOrFocus);
    return () => {
      active = false;
      if (storageEvents) {
        try {
          storageEvents.removeListener(handleStorageChange);
        } catch {
          // Ignore if extension context was invalidated
        }
      }
      doc.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      win.removeEventListener("focus", handleVisibilityOrFocus);
    };
  }, [video.ownerDocument, clearSelection, clearCache, frameHosts]);

  // Hold the preview through a seek gap, but clear it immediately when CC turns off.
  useEffect(() => {
    let inGap = false;
    const showCue = (next: LiveSubtitleCue | null) => {
      const current = liveCueRef.current;
      // Context can refresh mid-line. Repeated lines can also share the same text.
      if (current?.startTime !== next?.startTime || current?.text !== next?.text) {
        clearSelection();
        didAutoPauseRef.current = false;
      }
      setLiveCue(next);
    };
    const unsubscribe = bridge.subscribe((next, captionsEnabled = true) => {
      inGap = next === null;
      if (next === null) {
        const nav = navStateRef.current;
        if (captionsEnabled && nav && Date.now() < nav.holdUntil) {
          return;
        }
        navStateRef.current = null;
      } else {
        const nav = navStateRef.current;
        if (
          nav &&
          next.startTime !== null &&
          Math.abs(next.startTime - nav.seekTime) > SEEK_TOLERANCE_SECONDS
        ) {
          navStateRef.current = null;
        }
      }
      showCue(next);
    });
    const handleSeeking = () => {
      const nav = navStateRef.current;
      if (nav && Math.abs(video.currentTime - nav.seekTime) > SEEK_TOLERANCE_SECONDS) {
        navStateRef.current = null;
        // Moving between two silent gaps may produce no new cue event.
        if (inGap) showCue(null);
      }
    };
    const handlePlay = () => {
      didAutoPauseRef.current = false;
    };
    video.addEventListener("play", handlePlay);
    video.addEventListener("seeking", handleSeeking);
    return () => {
      video.removeEventListener("play", handlePlay);
      video.removeEventListener("seeking", handleSeeking);
      unsubscribe();
    };
  }, [bridge, clearSelection, video]);

  useEffect(() => {
    setNativeCueSuppressed(video.ownerDocument, isActiveOnSite);
    return () => {
      setNativeCueSuppressed(video.ownerDocument, false);
    };
  }, [isActiveOnSite, video.ownerDocument]);

  const cue = useMemo<TokenizedSubtitleCue | null>(() => {
    if (!liveCue?.text) return null;
    const tokenized = tokenizeSubtitleCue(liveCue.text);
    return tokenized.lines.length > 0 ? tokenized : null;
  }, [liveCue?.text]);

  const pauseForLookupIfNeeded = useCallback(() => {
    if (preferencesRef.current.autoPauseOnSubtitleClick && !video.paused) {
      didAutoPauseRef.current = true;
      video.pause();
    }
  }, [video]);

  const commitSelection = useCallback(
    (
      startId: number,
      endId: number,
      anchor: SelectionAnchor,
      options?: { readonly mode?: "selection" | "full_line" },
    ) => {
      if (!cue) return;
      const selectedTerm = extractPhraseFromTokenRange(cue, startId, endId);
      if (!selectedTerm) return;

      pauseForLookupIfNeeded();

      const mode = options?.mode ?? "selection";
      const { contextSentence, surroundingContext } = resolveCueContext(
        cue,
        liveCueRef.current,
        selectedTerm,
      );
      const isFullLine = mode === "full_line";
      const term = isFullLine ? contextSentence : selectedTerm;
      const translationContext = isFullLine
        ? surroundingContext
        : contextSentence.length >= 25
          ? contextSentence
          : surroundingContext || contextSentence;

      beginLookup({
        term,
        contextSentence,
        surroundingContext,
        translationContext,
        activeCueText: cue.rawText,
        startTokenId: Math.min(startId, endId),
        endTokenId: Math.max(startId, endId),
        anchor,
        mode,
      });
    },
    [cue, pauseForLookupIfNeeded, beginLookup],
  );

  const dismissLookup = useCallback(
    (options?: { readonly resumePlayback?: boolean }): boolean => {
      if (!lookup) return false;
      clearSelection();

      if (didAutoPauseRef.current) {
        didAutoPauseRef.current = false;
        if (options?.resumePlayback !== false) {
          void video.play().catch(() => {});
        }
      }
      return true;
    },
    [clearSelection, lookup, video],
  );

  const lookupFullCue = useCallback(
    (anchor: SelectionAnchor) => {
      if (!cue || cue.wordTokens.length === 0) return;
      const firstToken = cue.wordTokens[0];
      const lastToken = cue.wordTokens[cue.wordTokens.length - 1];
      if (!firstToken || !lastToken) return;
      if (
        lookup &&
        (lookup.mode === "full_line" ||
          (lookup.startTokenId === firstToken.id && lookup.endTokenId === lastToken.id))
      ) {
        dismissLookup();
        return;
      }
      commitSelection(firstToken.id, lastToken.id, anchor, {
        mode: "full_line",
      });
    },
    [commitSelection, cue, dismissLookup, lookup],
  );

  const handleTokenPointerDown = useCallback(
    (tokenId: number, shiftKey: boolean, rect: SelectionAnchor) => {
      // Freeze the video immediately on pointerdown so the subtitle never disappears mid-drag
      pauseForLookupIfNeeded();

      if (shiftKey && lastClickedTokenRef.current !== null) {
        const merged = anchorRectRef.current
          ? mergeRects(anchorRectRef.current, rect)
          : rect;
        commitSelection(lastClickedTokenRef.current, tokenId, merged);
        return;
      }

      anchorRectRef.current = rect;
      focusRectRef.current = rect;
      dragAnchorRef.current = tokenId;
      dragFocusRef.current = tokenId;
      setDragAnchorId(tokenId);
      setDragFocusId(tokenId);
    },
    [commitSelection, pauseForLookupIfNeeded],
  );

  const handleDragFocusToken = useCallback(
    (tokenId: number, rect: SelectionAnchor) => {
      if (dragAnchorRef.current === null) return;
      if (dragFocusRef.current === tokenId) return;
      dragFocusRef.current = tokenId;
      focusRectRef.current = rect;
      setDragFocusId(tokenId);
    },
    [],
  );

  const finishDragSelection = useCallback(
    (fallbackTokenId?: number, fallbackRect?: SelectionAnchor) => {
      const start = dragAnchorRef.current;
      if (start === null) return;

      const end = fallbackTokenId ?? dragFocusRef.current ?? start;
      const startRect = anchorRectRef.current ?? fallbackRect;
      const endRect = fallbackRect ?? focusRectRef.current ?? startRect;

      dragAnchorRef.current = null;
      dragFocusRef.current = null;
      setDragAnchorId(null);
      setDragFocusId(null);
      lastClickedTokenRef.current = start;

      if (startRect && endRect) {
        commitSelection(start, end, mergeRects(startRect, endRect));
      }
    },
    [commitSelection],
  );

  // Commit selection even if the user releases the pointer outside the subtitle box
  useEffect(() => {
    if (dragAnchorId === null) return;
    const win = video.ownerDocument.defaultView ?? window;
    const handleGlobalPointerUp = () => {
      finishDragSelection();
    };
    win.addEventListener("pointerup", handleGlobalPointerUp, true);
    win.addEventListener("pointercancel", handleGlobalPointerUp, true);
    return () => {
      win.removeEventListener("pointerup", handleGlobalPointerUp, true);
      win.removeEventListener("pointercancel", handleGlobalPointerUp, true);
    };
  }, [dragAnchorId, finishDragSelection, video.ownerDocument.defaultView]);

  const loadLocalSubtitleFile = useCallback(
    async (file: File) => {
      const raw = await file.text();
      const parsed = parseSubtitleFile(raw);
      if (parsed.length === 0) return;
      bridge.setLocalCues(parsed);
      setLocalFileName(file.name);
      setSubtitlesVisible(true);
    },
    [bridge],
  );

  const clearLocalSubtitles = useCallback(() => {
    bridge.setLocalCues(null);
    setLocalFileName(null);
  }, [bridge]);

  const updateSubtitleLayout = useCallback(
    (
      partial: Partial<
        Pick<
          PlayerPreferences,
          "subtitleBottomPercent" | "subtitleOffsetXPercent" | "subtitleMaxWidthPercent"
        >
      >,
      persist: boolean,
    ) => {
      const next = parsePreferences({ ...preferencesRef.current, ...partial });
      preferencesRef.current = next;
      setPreferences(next);
      if (persist) {
        try {
          const localStorage = getChromeStorage()?.local;
          if (localStorage) {
            void localStorage
              .set({ [STORAGE_KEYS.PREFERENCES]: next })
              .catch(() => {});
          }
        } catch {
          // Ignore if storage unavailable or extension context invalidated
        }
      }
    },
    [],
  );

  const navigateToCue = useCallback(
    (findTarget: typeof findPreviousCueTarget): boolean => {
      if (!subtitlesVisible) return false;
      const nav = navStateRef.current;
      const index = nav && Date.now() < nav.holdUntil ? nav.index : null;
      const cues = bridge.getOrderedCues(index !== null);
      if (cues.length === 0) {
        navStateRef.current = null;
        return false;
      }
      const target = findTarget(cues, video.currentTime, index);
      if (!target) return false;

      clearSelection();
      didAutoPauseRef.current = false;
      const surroundingContext =
        buildSurroundingContext(cues, target.index, target.index) ||
        collapseSubtitleContext(sanitizeSubtitleText(target.cue.text));
      navStateRef.current = {
        index: target.index,
        seekTime: target.seekTime,
        holdUntil: Date.now() + 2000,
      };
      setLiveCue({
        text: target.cue.text,
        surroundingContext,
        startTime: target.cue.startTime,
        contextWindow: sliceCueContextWindow(cues, target.index, target.index),
      });

      video.currentTime = target.seekTime;
      if (video.paused) {
        void video.play().catch(() => {});
      }
      return true;
    },
    [bridge, clearSelection, subtitlesVisible, video],
  );

  const goToPreviousCue = useCallback(() => navigateToCue(findPreviousCueTarget), [navigateToCue]);
  const goToNextCue = useCallback(() => navigateToCue(findNextCueTarget), [navigateToCue]);

  // Global keyboard shortcuts:
  // ArrowLeft / ArrowRight = previous / next subtitle phrase (when subtitles are active)
  // R = repeat current phrase, S = toggle subtitles, Escape = close popover & resume
  useEffect(() => {
    if (!isActiveOnSite) return;
    const doc = video.ownerDocument;
    const win = doc.defaultView ?? window;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isPageLookupTarget(event.target)) return;
      if (event.code === "Escape" && lookup) {
        event.preventDefault();
        event.stopImmediatePropagation();
        dismissLookup();
        return;
      }
      if (isEditableTarget(event.composedPath()[0] ?? event.target)) return;
      if (!["KeyS", "KeyR", "ArrowLeft", "ArrowRight"].includes(event.code)) return;

      // Some players mount a hidden ad video with its own overlay in the same frame.
      if (video.clientWidth === 0 && doc.querySelectorAll("video").length > 1) return;

      if (event.code === "KeyS") {
        event.preventDefault();
        event.stopImmediatePropagation();
        navStateRef.current = null;
        if (!event.repeat) setSubtitlesVisible((prev) => !prev);
        return;
      }

      const handled =
        (event.code === "ArrowLeft" && goToPreviousCue()) ||
        (event.code === "ArrowRight" && goToNextCue()) ||
        (event.code === "KeyR" && navigateToCue(findRepeatCueTarget));
      if (handled) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };

    const handleOutsideClick = (event: PointerEvent) => {
      if (!lookup || isPageLookupTarget(event.target)) return;
      const path = event.composedPath();
      const clickedInsideOverlay = path.some(
        (node) =>
          node instanceof HTMLElement &&
          (node.classList.contains("um-popover") || node.classList.contains("um-sub-box")),
      );
      if (clickedInsideOverlay) return;

      const player = video.closest(".allplay") ?? resolveOverlayContainer(video);
      const isControl = isPlayerControlTarget(event);
      if (path.includes(video) || (player !== doc.body && path.includes(player))) {
        // Keep the lookup on its cue. Controls handle playback themselves, while
        // a surface click must resume even on players without click-to-toggle.
        if (!isControl && didAutoPauseRef.current && video.paused) {
          didAutoPauseRef.current = false;
          void video.play().catch(() => {});
          swallowNextClick(win);
        }
        return;
      }

      dismissLookup({ resumePlayback: !isControl });
    };

    win.addEventListener("keydown", handleKeyDown, true);
    doc.addEventListener("pointerdown", handleOutsideClick, true);
    return () => {
      win.removeEventListener("keydown", handleKeyDown, true);
      doc.removeEventListener("pointerdown", handleOutsideClick, true);
    };
  }, [
    dismissLookup,
    goToNextCue,
    goToPreviousCue,
    isActiveOnSite,
    lookup,
    navigateToCue,
    subtitlesVisible,
    video,
  ]);

  const dragRange = useMemo<readonly [number, number] | null>(() => {
    if (dragAnchorId === null || dragFocusId === null) return null;
    return [Math.min(dragAnchorId, dragFocusId), Math.max(dragAnchorId, dragFocusId)];
  }, [dragAnchorId, dragFocusId]);

  return {
    preferences,
    isActiveOnSite,
    cue,
    subtitlesVisible,
    localFileName,
    lookup,
    dragRange,
    isDragging: dragAnchorId !== null,
    handleTokenPointerDown,
    handleDragFocusToken,
    finishDragSelection,
    lookupFullCue,
    dismissLookup,
    popoverActions,
    loadLocalSubtitleFile,
    clearLocalSubtitles,
    updateSubtitleLayout,
    goToPreviousCue,
    goToNextCue,
  };
}
