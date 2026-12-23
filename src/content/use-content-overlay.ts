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
import {
  findTranslatedHighlightRange,
  resolveOnScreenSegment,
  type TextHighlightRange,
} from "../domain/translation/segment-alignment";
import { normalizeHighlightRanges } from "../domain/translation/xml-span";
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
  readonly activeCueText?: string;
  readonly startTokenId: number;
  readonly endTokenId: number;
  readonly anchor: SelectionAnchor;
  readonly mode?: "selection" | "full_line";
  readonly translationStatus: "loading" | "ready" | "error";
  readonly translation: string;
  readonly translationHighlight?: readonly TextHighlightRange[] | null;
  readonly translationError: ExtensionErrorPayload | null;
  readonly lineTranslationStatus: "idle" | "loading" | "ready" | "error";
  readonly lineTranslation: string;
  readonly lineTranslationHighlight?: readonly TextHighlightRange[] | null;
  readonly lineTranslationError: string | null;
  readonly unmumbleStatus: "checking" | "signed_out" | "ready" | "partial" | "saving" | "saved" | "error";
  readonly unmumbleError: string | null;
}

type FullLineTranslationOutcome =
  | {
      readonly ok: true;
      readonly translation: string;
      readonly highlight: readonly TextHighlightRange[] | null;
    }
  | { readonly ok: false; readonly error: ExtensionErrorPayload }
  | null;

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
  const highlightCacheRef = useRef(new Map<string, readonly TextHighlightRange[]>());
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
        highlightCacheRef.current.clear();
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
        highlightCacheRef.current.clear();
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

  const fetchCachedTranslation = useCallback(
    async (
      text: string,
      context: string,
    ): Promise<
      | { readonly ok: true; readonly translation: string }
      | { readonly ok: false; readonly error: ExtensionErrorPayload }
    > => {
      const targetLang = preferencesRef.current.targetLanguage;
      const cacheKey = buildTranslationCacheKey(text, context, targetLang);
      const cached = cacheRef.current.get(cacheKey);
      if (cached) {
        return { ok: true, translation: cached };
      }

      const result = await requestTranslation(text, context);
      if (!result.ok || !result.data.translation.trim()) {
        return {
          ok: false,
          error: result.ok
            ? { code: "upstream", message: "Translation returned empty text." }
            : result.error,
        };
      }

      const translation = result.data.translation.trim();
      cacheRef.current.set(cacheKey, translation);
      return { ok: true, translation };
    },
    [],
  );

  // Single unified contextual full-line translator shared by the subtitle hover
  // button and the popover's "Translate line" link. When neighbor cues were
  // stitched into `contextSentence`, it requests XML-tagged DeepL spans first
  // (1 exact call on custom DeepL keys) and otherwise falls back to joint
  // partition alignment over the stitched prefix / active / suffix pieces.
  const translateSentenceWithContext = useCallback(
    async (params: {
      readonly contextSentence: string;
      readonly surroundingContext: string;
      readonly activeCueText: string;
      readonly isCurrent: () => boolean;
    }): Promise<FullLineTranslationOutcome> => {
      const segment = resolveOnScreenSegment(
        params.contextSentence,
        params.activeCueText,
      );

      if (!segment.hasAddedContext) {
        const fullResult = await fetchCachedTranslation(
          params.contextSentence,
          params.surroundingContext,
        );
        if (!params.isCurrent()) return null;
        if (!fullResult.ok) return fullResult;
        return { ok: true, translation: fullResult.translation, highlight: null };
      }

      const targetLang = preferencesRef.current.targetLanguage;
      const fullCacheKey = buildTranslationCacheKey(
        params.contextSentence,
        params.surroundingContext,
        targetLang,
      );
      const highlightCacheKey = `${fullCacheKey}::${segment.span.start}:${segment.span.end}`;
      const cachedFull = cacheRef.current.get(fullCacheKey);
      const cachedHighlight = highlightCacheRef.current.get(highlightCacheKey);

      if (cachedFull && cachedHighlight !== undefined) {
        return {
          ok: true,
          translation: cachedFull,
          highlight: cachedHighlight.length > 0 ? cachedHighlight : null,
        };
      }

      let fullTranslation = cachedFull ?? "";
      let xmlHighlightRanges: readonly TextHighlightRange[] | undefined;

      if (!fullTranslation) {
        const res = await requestTranslation(
          params.contextSentence,
          params.surroundingContext,
          { highlightSpan: segment.span },
        );
        if (!params.isCurrent()) return null;
        if (!res.ok || !res.data.translation.trim()) {
          return {
            ok: false,
            error: res.ok
              ? { code: "upstream", message: "Translation returned empty text." }
              : res.error,
          };
        }
        fullTranslation = res.data.translation.trim();
        cacheRef.current.set(fullCacheKey, fullTranslation);
        xmlHighlightRanges = res.data.highlightRanges;
      }

      if (xmlHighlightRanges !== undefined) {
        const normalized = normalizeHighlightRanges(fullTranslation, xmlHighlightRanges);
        highlightCacheRef.current.set(highlightCacheKey, normalized);
        return {
          ok: true,
          translation: fullTranslation,
          highlight: normalized.length > 0 ? normalized : null,
        };
      }

      // Fallback for backends without XML tag preservation (e.g. default /api/translate):
      // translate stitched neighbor pieces + active fragment with non-overlapping context
      // and jointly partition `fullTranslation`.
      const prefixContext = [segment.segment, segment.suffix].filter(Boolean).join(" ");
      const activeContext =
        segment.prefix && segment.suffix
          ? `${segment.prefix} ... ${segment.suffix}`
          : segment.prefix || segment.suffix;
      const suffixContext = [segment.prefix, segment.segment].filter(Boolean).join(" ");

      const [prefixRes, activeRes, suffixRes] = await Promise.all([
        segment.prefix
          ? fetchCachedTranslation(segment.prefix, prefixContext).catch(() => null)
          : Promise.resolve(null),
        fetchCachedTranslation(segment.segment, activeContext).catch(() => null),
        segment.suffix
          ? fetchCachedTranslation(segment.suffix, suffixContext).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (!params.isCurrent()) return null;

      const aligned = findTranslatedHighlightRange(
        fullTranslation,
        {
          prefixTranslation: prefixRes && prefixRes.ok ? prefixRes.translation : null,
          activeTranslation: activeRes && activeRes.ok ? activeRes.translation : null,
          suffixTranslation: suffixRes && suffixRes.ok ? suffixRes.translation : null,
        },
        { startRatio: segment.startRatio, endRatio: segment.endRatio },
      );

      const normalized = normalizeHighlightRanges(
        fullTranslation,
        aligned ? [aligned] : [],
      );
      highlightCacheRef.current.set(highlightCacheKey, normalized);

      return {
        ok: true,
        translation: fullTranslation,
        highlight: normalized.length > 0 ? normalized : null,
      };
    },
    [fetchCachedTranslation],
  );

  // Each selection or edit owns one check. A fast Save awaits that same check,
  // including the contextual translation, instead of racing it with a write.
  const startCheck = useCallback(
    (
      term: string,
      context: string,
      draft?: string,
      fullLineOptions?: { readonly activeCueText: string },
    ): PendingCheck => {
      const check = async (): PendingCheck => {
        let translation = draft?.trim();
        let highlight: readonly TextHighlightRange[] | null = null;
        if (!translation) {
          if (fullLineOptions) {
            const result = await translateSentenceWithContext({
              contextSentence: term,
              surroundingContext: context,
              activeCueText: fullLineOptions.activeCueText,
              isCurrent: () => checkRef.current === request,
            });
            if (!result) return null;

            if (!result.ok) {
              setLookup((current) => current && ({
                ...current,
                translationStatus: "error",
                translationHighlight: null,
                translationError: result.error,
                unmumbleStatus: result.error.code === "unauthorized" ? "signed_out" : "error",
              }));
              return null;
            }

            translation = result.translation;
            highlight = result.highlight;
          } else {
            const result = await fetchCachedTranslation(term, context);
            if (checkRef.current !== request) return null;

            if (!result.ok) {
              setLookup((current) => current && ({
                ...current,
                translationStatus: "error",
                translationHighlight: null,
                translationError: result.error,
                unmumbleStatus: result.error.code === "unauthorized" ? "signed_out" : "error",
              }));
              return null;
            }

            translation = result.translation;
          }

          const suggested = translation;
          const suggestedHighlight = highlight;
          setLookup((current) => current && ({
            ...current,
            translationStatus: "ready",
            translation: suggested,
            translationHighlight: suggestedHighlight,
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
    [fetchCachedTranslation, translateSentenceWithContext],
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
      const selectedTerm = extractPhraseFromTokenRange(cue, startId, endId);
      if (!selectedTerm) return;

      pauseForLookupIfNeeded();

      lookupSeqRef.current += 1;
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

      setLookup({
        term,
        contextSentence,
        surroundingContext,
        translationContext,
        activeCueText: cue.rawText,
        startTokenId: Math.min(startId, endId),
        endTokenId: Math.max(startId, endId),
        anchor,
        mode,
        translationStatus: "loading",
        translation: "",
        translationHighlight: null,
        translationError: null,
        lineTranslationStatus: "idle",
        lineTranslation: "",
        lineTranslationHighlight: null,
        lineTranslationError: null,
        unmumbleStatus: "checking",
        unmumbleError: null,
      });

      startCheck(
        term,
        translationContext,
        undefined,
        isFullLine ? { activeCueText: cue.rawText } : undefined,
      );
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
      translationHighlight: null,
      translationError: null,
      unmumbleStatus: "checking",
      unmumbleError: null,
    }));
    startCheck(
      lookup.term,
      lookup.translationContext,
      undefined,
      lookup.mode === "full_line"
        ? { activeCueText: lookup.activeCueText ?? cue?.rawText ?? lookup.term }
        : undefined,
    );
  }, [cue?.rawText, lookup, startCheck]);

  const translateFullLine = useCallback(async () => {
    if (!lookup || lookup.lineTranslationStatus === "loading") return;
    const activeSeq = lookupSeqRef.current;

    setLookup((current) =>
      current
        ? {
            ...current,
            lineTranslationStatus: "loading",
            lineTranslationHighlight: null,
            lineTranslationError: null,
          }
        : null,
    );

    const result = await translateSentenceWithContext({
      contextSentence: lookup.contextSentence,
      surroundingContext: lookup.surroundingContext,
      activeCueText: lookup.activeCueText ?? cue?.rawText ?? lookup.contextSentence,
      isCurrent: () => lookupSeqRef.current === activeSeq,
    });
    if (!result) return;

    if (!result.ok) {
      setLookup((current) =>
        current
          ? {
              ...current,
              lineTranslationStatus: "error",
              lineTranslationHighlight: null,
              lineTranslationError: result.error.message,
            }
          : null,
      );
      return;
    }

    setLookup((current) =>
      current
        ? {
            ...current,
            lineTranslationStatus: "ready",
            lineTranslation: result.translation,
            lineTranslationHighlight: result.highlight,
            lineTranslationError: null,
          }
        : null,
    );
  }, [cue?.rawText, lookup, translateSentenceWithContext]);

  const updateTranslationDraft = useCallback((nextValue: string) => {
    checkRef.current = null;
    setLookup((current) => current && ({
      ...current,
      translation: nextValue,
      translationHighlight: null,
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
