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
  type ContextCueItem,
} from "../domain/subtitles/context-window";
import {
  findNextCueTarget,
  findPreviousCueTarget,
  findRepeatCueTarget,
  type CueNavigationTarget,
} from "../domain/subtitles/cue-navigation";
import { collapseSubtitleContext, sanitizeSubtitleText } from "../domain/subtitles/sanitize";
import {
  extractPhraseFromTokenRange,
  tokenizeSubtitleCue,
  type TokenizedSubtitleCue,
} from "../domain/subtitles/tokenize";
import { parseSubtitleFile } from "../domain/subtitles/vtt-parser";
import { LruTranslationCache } from "../domain/translation/cache";
import { buildTranslationCacheKey } from "../domain/translation/deepl-routing";
import type { VocabularySearchMatch } from "../ports/vocabulary-provider";
import type { ExtensionErrorPayload, ExtensionResponse } from "../shared/messages";
import { collectFrameHosts, isAnyHostDisabled } from "../shared/site-access";
import {
  requestOpenUnmumbleLogin,
  requestTranslation,
  requestUnmumbleLookup,
  requestUnmumbleSave,
  requestUnmumbleStatus,
} from "./messaging";
import {
  setNativeCueSuppressed,
  type LiveSubtitleCue,
  type VideoSubtitleBridge,
} from "./video-subtitle-bridge";

export interface SelectionAnchor {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface ActiveLookupState {
  readonly term: string;
  readonly contextSentence: string;
  readonly surroundingContext: string;
  readonly translationContext: string;
  readonly startTokenId: number;
  readonly endTokenId: number;
  readonly anchor: SelectionAnchor;
  readonly translationStatus: "loading" | "ready" | "error";
  readonly translation: string;
  readonly translationError: ExtensionErrorPayload | null;
  readonly lineTranslationStatus: "idle" | "loading" | "ready" | "error";
  readonly lineTranslation: string;
  readonly lineTranslationError: string | null;
  readonly unmumbleStatus: "checking" | "signed_out" | "ready" | "saving" | "saved" | "error";
  readonly existingMatch: VocabularySearchMatch | null;
  readonly unmumbleError: string | null;
}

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

export function useContentOverlay(bridge: VideoSubtitleBridge) {
  const [preferences, setPreferences] = useState<PlayerPreferences>(DEFAULT_PREFERENCES);
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [liveCue, setLiveCue] = useState<LiveSubtitleCue | null>(null);
  const [subtitlesVisible, setSubtitlesVisible] = useState(true);
  const [localFileName, setLocalFileName] = useState<string | null>(null);
  const [lookup, setLookup] = useState<ActiveLookupState | null>(null);
  const [dragAnchorId, setDragAnchorId] = useState<number | null>(null);
  const [dragFocusId, setDragFocusId] = useState<number | null>(null);

  const cacheRef = useRef(new LruTranslationCache(200));
  const lookupSeqRef = useRef(0);
  const inFlightTranslationRef = useRef<{
    readonly seq: number;
    readonly promise: Promise<ExtensionResponse<{ readonly translation: string }>>;
  } | null>(null);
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

  // Load initial preferences, verify mandatory Unmumble sign-in, and react to updates
  useEffect(() => {
    let active = true;
    const doc = video.ownerDocument;
    const win = doc.defaultView ?? window;

    const refreshAuthStatus = async () => {
      const res = await requestUnmumbleStatus();
      if (!active) return;
      setIsSignedIn(Boolean(res.ok && res.data.user));
    };

    void (async () => {
      try {
        const stored = await chrome.storage.local.get(STORAGE_KEYS.PREFERENCES);
        if (active) {
          setPreferences(parsePreferences(stored[STORAGE_KEYS.PREFERENCES]));
        }
      } catch {
        // Fallback to defaults if storage unavailable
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
        setPreferences(parsePreferences(prefChange.newValue));
      }
      if (changes[STORAGE_KEYS.DEEPL_API_KEY]) {
        cacheRef.current.clear();
      }
    };

    const handleVisibilityOrFocus = () => {
      if (doc.visibilityState === "visible") {
        void refreshAuthStatus();
      }
    };

    chrome.storage.onChanged.addListener(handleStorageChange);
    doc.addEventListener("visibilitychange", handleVisibilityOrFocus);
    win.addEventListener("focus", handleVisibilityOrFocus);
    return () => {
      active = false;
      chrome.storage.onChanged.removeListener(handleStorageChange);
      doc.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      win.removeEventListener("focus", handleVisibilityOrFocus);
    };
  }, [video.ownerDocument]);

  // Subscribe to live cues & toggle native ::cue suppression cleanly.
  // While a phrase-navigation seek is settling, ignore transient null cues so the
  // subtitle frame and prev/next buttons never flicker or disappear mid-stepping.
  useEffect(() => {
    const unsubscribe = bridge.subscribe((next) => {
      if (next === null) {
        const nav = navStateRef.current;
        if (nav && Date.now() < nav.holdUntil) {
          return;
        }
        navStateRef.current = null;
      } else {
        const nav = navStateRef.current;
        if (
          nav &&
          next.startTime !== null &&
          Math.abs(next.startTime - nav.seekTime) > 0.6
        ) {
          navStateRef.current = null;
        }
      }
      setLiveCue(next);
    });
    return unsubscribe;
  }, [bridge]);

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

  const runLookupRequests = useCallback(
    async (term: string, translationContext: string, seq: number) => {
      const targetLang = preferencesRef.current.targetLanguage;
      const cacheKey = buildTranslationCacheKey(term, translationContext, targetLang);
      const cached = cacheRef.current.get(cacheKey);

      const translationPromise = cached
        ? Promise.resolve({ ok: true as const, data: { translation: cached } })
        : requestTranslation(term, translationContext);

      inFlightTranslationRef.current = { seq, promise: translationPromise };

      const unmumblePromise = requestUnmumbleLookup(term);

      const [translationRes, unmumbleRes] = await Promise.all([
        translationPromise,
        unmumblePromise,
      ]);

      if (inFlightTranslationRef.current?.seq === seq) {
        inFlightTranslationRef.current = null;
      }

      if (lookupSeqRef.current !== seq) return;

      if (translationRes.ok) {
        cacheRef.current.set(cacheKey, translationRes.data.translation);
      }

      setLookup((current) => {
        if (!current) return null;

        const nextTranslation = translationRes.ok
          ? translationRes.data.translation
          : unmumbleRes.ok && unmumbleRes.data.match?.translation
            ? unmumbleRes.data.match.translation
            : "";

        return {
          ...current,
          translationStatus: translationRes.ok ? "ready" : "error",
          translation: nextTranslation,
          translationError: translationRes.ok ? null : translationRes.error,
          unmumbleStatus: !unmumbleRes.ok
            ? "error"
            : unmumbleRes.data.signedIn
              ? "ready"
              : "signed_out",
          existingMatch: unmumbleRes.ok ? unmumbleRes.data.match : null,
          unmumbleError: unmumbleRes.ok ? null : unmumbleRes.error.message,
        };
      });
    },
    [],
  );

  const commitSelection = useCallback(
    (startId: number, endId: number, anchor: SelectionAnchor) => {
      if (!cue) return;
      const term = extractPhraseFromTokenRange(cue, startId, endId);
      if (!term) return;

      pauseForLookupIfNeeded();

      const seq = lookupSeqRef.current + 1;
      lookupSeqRef.current = seq;
      const currentLiveCue = liveCueRef.current;
      const surroundingContext =
        currentLiveCue?.surroundingContext || cue.contextSentence;
      const contextSentence =
        (currentLiveCue?.contextWindow
          ? buildSentenceContext(currentLiveCue.contextWindow, {
              selectedText: term,
            })
          : extractSentenceFromText(cue.rawText, term)) || cue.contextSentence;
      const translationContext =
        contextSentence.length >= 25
          ? contextSentence
          : surroundingContext || contextSentence;

      setLookup({
        term,
        contextSentence,
        surroundingContext,
        translationContext,
        startTokenId: Math.min(startId, endId),
        endTokenId: Math.max(startId, endId),
        anchor,
        translationStatus: "loading",
        translation: "",
        translationError: null,
        lineTranslationStatus: "idle",
        lineTranslation: "",
        lineTranslationError: null,
        unmumbleStatus: "checking",
        existingMatch: null,
        unmumbleError: null,
      });

      void runLookupRequests(term, translationContext, seq);
    },
    [cue, pauseForLookupIfNeeded, runLookupRequests],
  );

  const dismissLookup = useCallback(
    (options?: { readonly resumePlayback?: boolean }): boolean => {
      if (!lookup) return false;
      lookupSeqRef.current += 1;
      inFlightTranslationRef.current = null;
      setLookup(null);
      dragAnchorRef.current = null;
      dragFocusRef.current = null;
      setDragAnchorId(null);
      setDragFocusId(null);

      if (didAutoPauseRef.current) {
        didAutoPauseRef.current = false;
        if (options?.resumePlayback !== false) {
          void video.play().catch(() => {});
        }
      }
      return true;
    },
    [lookup, video],
  );

  const retryTranslation = useCallback(() => {
    if (!lookup) return;
    const seq = lookupSeqRef.current + 1;
    lookupSeqRef.current = seq;
    setLookup((current) =>
      current
        ? { ...current, translationStatus: "loading", translationError: null }
        : null,
    );
    void runLookupRequests(lookup.term, lookup.translationContext, seq);
  }, [lookup, runLookupRequests]);

  const translateFullLine = useCallback(async () => {
    if (!lookup || lookup.lineTranslationStatus === "loading") return;
    const activeSeq = lookupSeqRef.current;
    const targetLang = preferencesRef.current.targetLanguage;
    const cacheKey = buildTranslationCacheKey(
      lookup.contextSentence,
      lookup.surroundingContext,
      targetLang,
    );
    const cached = cacheRef.current.get(cacheKey);

    if (cached) {
      setLookup((current) =>
        current
          ? {
              ...current,
              lineTranslationStatus: "ready",
              lineTranslation: cached,
              lineTranslationError: null,
            }
          : null,
      );
      return;
    }

    setLookup((current) =>
      current
        ? {
            ...current,
            lineTranslationStatus: "loading",
            lineTranslationError: null,
          }
        : null,
    );

    const res = await requestTranslation(
      lookup.contextSentence,
      lookup.surroundingContext,
    );
    if (lookupSeqRef.current !== activeSeq) return;

    if (!res.ok) {
      setLookup((current) =>
        current
          ? {
              ...current,
              lineTranslationStatus: "error",
              lineTranslationError: res.error.message,
            }
          : null,
      );
      return;
    }

    cacheRef.current.set(cacheKey, res.data.translation);
    setLookup((current) =>
      current
        ? {
            ...current,
            lineTranslationStatus: "ready",
            lineTranslation: res.data.translation,
            lineTranslationError: null,
          }
        : null,
    );
  }, [lookup]);

  const updateTranslationDraft = useCallback((nextValue: string) => {
    setLookup((current) =>
      current
        ? {
            ...current,
            translation: nextValue,
            unmumbleStatus:
              current.unmumbleStatus === "saved" ? "ready" : current.unmumbleStatus,
          }
        : null,
    );
  }, []);

  const saveToUnmumble = useCallback(async () => {
    if (!lookup) return;
    const activeSeq = lookupSeqRef.current;
    const currentLookup = lookup;

    setLookup((current) =>
      current ? { ...current, unmumbleStatus: "saving", unmumbleError: null } : null,
    );

    let resolvedTranslation = currentLookup.translation.trim();
    if (!resolvedTranslation) {
      const targetLang = preferencesRef.current.targetLanguage;
      const cacheKey = buildTranslationCacheKey(
        currentLookup.term,
        currentLookup.translationContext,
        targetLang,
      );
      const cached = cacheRef.current.get(cacheKey);
      if (cached) {
        resolvedTranslation = cached;
      } else {
        const pendingPromise =
          inFlightTranslationRef.current?.seq === activeSeq
            ? inFlightTranslationRef.current.promise
            : requestTranslation(currentLookup.term, currentLookup.translationContext);

        const translationRes = await pendingPromise;
        if (lookupSeqRef.current !== activeSeq) return;

        if (!translationRes.ok || !translationRes.data.translation.trim()) {
          const errorPayload: ExtensionErrorPayload = translationRes.ok
            ? { code: "upstream", message: "Translation returned empty text." }
            : translationRes.error;
          setLookup((current) =>
            current
              ? {
                  ...current,
                  translationStatus: "error",
                  translationError: errorPayload,
                  unmumbleStatus:
                    errorPayload.code === "unauthorized" ? "signed_out" : "error",
                  unmumbleError: errorPayload.message,
                }
              : null,
          );
          return;
        }

        resolvedTranslation = translationRes.data.translation.trim();
        cacheRef.current.set(cacheKey, resolvedTranslation);
      }

      if (lookupSeqRef.current !== activeSeq) return;
      setLookup((current) =>
        current
          ? {
              ...current,
              translationStatus: "ready",
              translation: resolvedTranslation,
              translationError: null,
            }
          : null,
      );
    }

    const res = await requestUnmumbleSave(
      currentLookup.term,
      resolvedTranslation,
      currentLookup.contextSentence,
    );

    if (lookupSeqRef.current !== activeSeq) return;

    if (!res.ok) {
      setLookup((current) =>
        current
          ? {
              ...current,
              unmumbleStatus:
                res.error.code === "unauthorized" ? "signed_out" : "error",
              unmumbleError: res.error.message,
            }
          : null,
      );
      return;
    }

    setLookup((current) =>
      current
        ? {
            ...current,
            unmumbleStatus: "saved",
            unmumbleError: null,
            existingMatch: {
              phraseId: res.data.phraseId,
              text: current.term,
              translation: res.data.translation || resolvedTranslation,
              category: "to_learn",
            },
          }
        : null,
    );
  }, [lookup]);

  const openUnmumbleLogin = useCallback(async () => {
    await requestOpenUnmumbleLogin();
  }, []);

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
        void chrome.storage.local
          .set({ [STORAGE_KEYS.PREFERENCES]: next })
          .catch(() => {});
      }
    },
    [],
  );

  const seekToCueTarget = useCallback(
    (
      targetSeconds: number,
      navTarget?: { readonly cues: readonly ContextCueItem[]; readonly target: CueNavigationTarget },
    ) => {
      lookupSeqRef.current += 1;
      inFlightTranslationRef.current = null;
      setLookup(null);
      didAutoPauseRef.current = false;

      if (navTarget) {
        const { cues, target } = navTarget;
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
      }

      video.currentTime = targetSeconds;
      if (video.paused) {
        void video.play().catch(() => {});
      }
    },
    [video],
  );

  const getActiveNavIndex = useCallback((): number | null => {
    const nav = navStateRef.current;
    if (!nav) return null;
    if (Date.now() > nav.holdUntil) {
      navStateRef.current = null;
      return null;
    }
    return nav.index;
  }, []);

  const goToPreviousCue = useCallback((): boolean => {
    const cues = bridge.getOrderedCues();
    if (cues.length === 0) return false;
    const target = findPreviousCueTarget(cues, video.currentTime, getActiveNavIndex());
    if (!target) return false;
    seekToCueTarget(target.seekTime, { cues, target });
    return true;
  }, [bridge, getActiveNavIndex, seekToCueTarget, video]);

  const goToNextCue = useCallback((): boolean => {
    const cues = bridge.getOrderedCues();
    if (cues.length === 0) return false;
    const target = findNextCueTarget(cues, video.currentTime, getActiveNavIndex());
    if (!target) return false;
    seekToCueTarget(target.seekTime, { cues, target });
    return true;
  }, [bridge, getActiveNavIndex, seekToCueTarget, video]);

  const repeatCurrentCue = useCallback(() => {
    const cues = bridge.getOrderedCues();
    const target = findRepeatCueTarget(cues, video.currentTime);
    if (target) {
      seekToCueTarget(target.seekTime, { cues, target });
      return;
    }
    const fallbackTime =
      liveCueRef.current?.startTime !== null &&
      liveCueRef.current?.startTime !== undefined
        ? Math.max(0, liveCueRef.current.startTime - 0.04)
        : Math.max(0, video.currentTime - 3);
    seekToCueTarget(fallbackTime);
  }, [bridge, seekToCueTarget, video]);

  // Global keyboard shortcuts:
  // ArrowLeft / ArrowRight = previous / next subtitle phrase (when subtitles are active)
  // R = repeat current phrase, S = toggle subtitles, Escape = close popover & resume
  useEffect(() => {
    if (!isActiveOnSite) return;
    const doc = video.ownerDocument;
    const win = doc.defaultView ?? window;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.code === "Escape" && lookup) {
        event.preventDefault();
        event.stopImmediatePropagation();
        dismissLookup();
        return;
      }
      if (isEditableTarget(event.target)) return;

      if (event.code === "ArrowLeft") {
        if (goToPreviousCue()) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }

      if (event.code === "ArrowRight") {
        if (goToNextCue()) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }

      if (event.code === "KeyS") {
        event.preventDefault();
        event.stopImmediatePropagation();
        setSubtitlesVisible((prev) => !prev);
      } else if (event.code === "KeyR") {
        event.preventDefault();
        event.stopImmediatePropagation();
        repeatCurrentCue();
      }
    };

    const handleOutsideClick = (event: PointerEvent) => {
      if (!lookup) return;
      const path = event.composedPath();
      const clickedInsideOverlay = path.some(
        (node) =>
          node instanceof HTMLElement &&
          (node.classList.contains("um-popover") || node.classList.contains("um-sub-box")),
      );
      if (clickedInsideOverlay) return;

      // If the user clicked a native player control (such as Plyr's centered Play button
      // or control bar), close the popover and let the control handle playback directly.
      if (isPlayerControlTarget(event)) {
        dismissLookup({ resumePlayback: false });
        return;
      }

      // Clicking the video surface dismisses the popover and resumes playback; swallow
      // the matching click event so players with click-to-toggle (like Plyr) do not
      // immediately pause the video right after we resumed it.
      const willResume = didAutoPauseRef.current;
      dismissLookup({ resumePlayback: true });
      if (willResume) {
        swallowNextClick(win);
      }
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
    repeatCurrentCue,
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
    dismissLookup,
    retryTranslation,
    translateFullLine,
    updateTranslationDraft,
    saveToUnmumble,
    openUnmumbleLogin,
    loadLocalSubtitleFile,
    clearLocalSubtitles,
    updateSubtitleLayout,
    goToPreviousCue,
    goToNextCue,
  };
}
