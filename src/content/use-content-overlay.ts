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
import type { ExtensionErrorPayload } from "../shared/messages";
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
  readonly mode?: "selection" | "full_line";
  readonly translationStatus: "loading" | "ready" | "error";
  readonly translation: string;
  readonly translationError: ExtensionErrorPayload | null;
  readonly lineTranslationStatus: "idle" | "loading" | "ready" | "error";
  readonly lineTranslation: string;
  readonly lineTranslationError: string | null;
  readonly unmumbleStatus: "checking" | "signed_out" | "ready" | "partial" | "saving" | "saved" | "error";
  readonly unmumbleError: string | null;
}

interface CheckedTranslation {
  readonly translation: string;
  readonly match: VocabularySearchMatch;
}

type PendingCheck = Promise<CheckedTranslation | null>;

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
  const [lookup, setLookup] = useState<ActiveLookupState | null>(null);
  const [dragAnchorId, setDragAnchorId] = useState<number | null>(null);
  const [dragFocusId, setDragFocusId] = useState<number | null>(null);

  const cacheRef = useRef(new LruTranslationCache(200));
  const lookupSeqRef = useRef(0);
  const checkRef = useRef<PendingCheck | null>(null);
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

  const clearSelection = useCallback(() => {
    lookupSeqRef.current += 1;
    checkRef.current = null;
    setLookup(null);
    dragAnchorRef.current = null;
    dragFocusRef.current = null;
    lastClickedTokenRef.current = null;
    setDragAnchorId(null);
    setDragFocusId(null);
  }, []);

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
        cacheRef.current.clear();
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
        cacheRef.current.clear();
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
      checkRef.current = null;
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
  }, [video.ownerDocument, clearSelection, frameHosts]);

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

  // Each selection or edit owns one check. A fast Save awaits that same check,
  // including the contextual translation, instead of racing it with a write.
  const startCheck = useCallback(
    (term: string, context: string, draft?: string): PendingCheck => {
      const check = async (): PendingCheck => {
        let translation = draft?.trim();
        if (!translation) {
          const key = buildTranslationCacheKey(term, context, preferencesRef.current.targetLanguage);
          translation = cacheRef.current.get(key);
          if (!translation) {
            const result = await requestTranslation(term, context);
            if (checkRef.current !== request) return null;

            if (!result.ok || !result.data.translation.trim()) {
              const error: ExtensionErrorPayload = result.ok
                ? { code: "upstream", message: "Translation returned empty text." }
                : result.error;
              setLookup((current) => current && ({
                ...current,
                translationStatus: "error",
                translationError: error,
                unmumbleStatus: error.code === "unauthorized" ? "signed_out" : "error",
              }));
              return null;
            }

            translation = result.data.translation.trim();
            cacheRef.current.set(key, translation);
          }

          const suggested = translation;
          setLookup((current) => current && ({
            ...current,
            translationStatus: "ready",
            translation: suggested,
            translationError: null,
          }));
        }

        const result = await requestUnmumbleLookup(term, translation);
        if (checkRef.current !== request) return null;
        if (!result.ok) {
          setLookup((current) => current && ({
            ...current,
            unmumbleStatus: result.error.code === "unauthorized" ? "signed_out" : "error",
            unmumbleError: result.error.message,
          }));
          return null;
        }

        const { match } = result.data;
        setLookup((current) => current && ({
          ...current,
          unmumbleStatus: match === "none"
            ? current.unmumbleStatus === "saving" ? "saving" : "ready"
            : match,
          unmumbleError: null,
        }));
        return { translation, match };
      };

      const request = check();
      checkRef.current = request;
      return request;
    },
    [],
  );

  // Only edits wait for a typing pause. An explicit Save starts the check now.
  const term = lookup?.term;
  const draft = lookup?.translation;
  const translationContext = lookup?.translationContext;
  useEffect(() => {
    if (!isActiveOnSite || !term || !draft?.trim() || translationContext === undefined || checkRef.current) return;
    const timeout = window.setTimeout(() => {
      if (!checkRef.current) startCheck(term, translationContext, draft);
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [isActiveOnSite, term, draft, translationContext, startCheck]);

  const commitSelection = useCallback(
    (
      startId: number,
      endId: number,
      anchor: SelectionAnchor,
      options?: { readonly mode?: "selection" | "full_line" },
    ) => {
      if (!cue) return;
      const term = extractPhraseFromTokenRange(cue, startId, endId);
      if (!term) return;

      pauseForLookupIfNeeded();

      lookupSeqRef.current += 1;
      const mode = options?.mode ?? "selection";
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
        mode,
        translationStatus: "loading",
        translation: "",
        translationError: null,
        lineTranslationStatus: "idle",
        lineTranslation: "",
        lineTranslationError: null,
        unmumbleStatus: "checking",
        unmumbleError: null,
      });

      startCheck(term, translationContext);
    },
    [cue, pauseForLookupIfNeeded, startCheck],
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

  const retryTranslation = useCallback(() => {
    if (!lookup || lookup.unmumbleStatus === "saving") return;
    setLookup((current) => current && ({
      ...current,
      translationStatus: "loading",
      translationError: null,
      unmumbleStatus: "checking",
      unmumbleError: null,
    }));
    startCheck(lookup.term, lookup.translationContext);
  }, [lookup, startCheck]);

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
    checkRef.current = null;
    setLookup((current) => current && ({
      ...current,
      translation: nextValue,
      unmumbleStatus: "checking",
      unmumbleError: null,
    }));
  }, []);

  const saveToUnmumble = useCallback(async () => {
    if (
      !lookup ||
      lookup.unmumbleStatus === "saving" ||
      lookup.unmumbleStatus === "saved" ||
      lookup.unmumbleStatus === "signed_out" ||
      (lookup.translationStatus === "ready" && !lookup.translation.trim())
    ) return;

    setLookup((current) => current && ({
      ...current,
      unmumbleStatus: "saving",
      unmumbleError: null,
    }));

    const request = lookup.unmumbleStatus === "error" || !checkRef.current
      ? startCheck(lookup.term, lookup.translationContext, lookup.translation)
      : checkRef.current;
    const checked = await request;
    if (!checked || checkRef.current !== request || checked.match === "saved") return;
    // Show partial matches first so a second card is always an explicit choice.
    if (checked.match === "partial" && lookup.unmumbleStatus !== "partial") return;

    const res = await requestUnmumbleSave(lookup.term, checked.translation, lookup.contextSentence);
    if (checkRef.current !== request) return;

    setLookup((current) => current && ({
      ...current,
      unmumbleStatus: res.ok
        ? "saved"
        : res.error.code === "unauthorized" ? "signed_out" : "error",
      unmumbleError: res.ok ? null : res.error.message,
    }));
  }, [lookup, startCheck]);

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

  const seekToCueTarget = useCallback(
    (
      targetSeconds: number,
      navTarget?: { readonly cues: readonly ContextCueItem[]; readonly target: CueNavigationTarget },
    ) => {
      clearSelection();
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
    [clearSelection, video],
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
      if (isEditableTarget(event.composedPath()[0] ?? event.target)) return;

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
    lookupFullCue,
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
