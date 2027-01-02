import { t } from "../shared/i18n";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { TargetLanguageCode } from "../domain/settings/preferences";
import { LruTranslationCache } from "../domain/translation/cache";
import { pageTextChunks, vocabularyLimit } from "../domain/translation/page-text";
import { buildTranslationCacheKey } from "../domain/translation/deepl-routing";
import {
  findTranslatedHighlightRange,
  resolveOnScreenSegment,
  type TextHighlightRange,
} from "../domain/translation/segment-alignment";
import { normalizeHighlightRanges } from "../domain/translation/xml-span";
import type { UndoSaveInput, VocabularySearchMatch } from "../ports/vocabulary-provider";
import type { ExtensionErrorPayload } from "../shared/messages";
import {
  requestOpenUnmumbleLogin,
  requestTranslation,
  requestUnmumbleLookup,
  requestUndoSave,
  requestUnmumbleSave,
} from "./messaging";

export interface SelectionAnchor {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface LookupInput {
  readonly term: string;
  readonly contextSentence: string;
  readonly surroundingContext: string;
  readonly translationContext: string;
  readonly activeCueText?: string;
  readonly startTokenId?: number;
  readonly endTokenId?: number;
  // Page selections are snapshots. Subtitle boxes can move or wrap during a lookup.
  readonly anchor: SelectionAnchor | RefObject<HTMLElement | null>;
  readonly mode?: "selection" | "full_line" | "page";
}

export interface ActiveLookupState extends LookupInput {
  readonly translationStatus: "loading" | "ready" | "error";
  readonly translation: string;
  readonly translationHighlight?: readonly TextHighlightRange[] | null;
  readonly translationError: ExtensionErrorPayload | null;
  readonly lineTranslationStatus: "idle" | "loading" | "ready" | "error";
  readonly lineTranslation: string;
  readonly lineTranslationHighlight?: readonly TextHighlightRange[] | null;
  readonly lineTranslationError: string | null;
  readonly unmumbleStatus: "checking" | "signed_out" | "ready" | "partial" | "saving" | "saved" | "removing" | "removed" | "error";
  readonly undo?: UndoSaveInput;
  readonly unmumbleError: string | null;
}

type TranslationOutcome =
  | {
      readonly ok: true;
      readonly translation: string;
      readonly highlight: readonly TextHighlightRange[] | null;
    }
  | { readonly ok: false; readonly error: ExtensionErrorPayload }
  | null;

interface CheckedTranslation {
  readonly translation: string;
  readonly match: VocabularySearchMatch;
}

type PendingCheck = Promise<CheckedTranslation | null>;

export function useLookup(targetLanguage: TargetLanguageCode, isActiveOnSite: boolean) {
  const [lookup, setLookup] = useState<ActiveLookupState | null>(null);
  const cacheRef = useRef(new LruTranslationCache(200));
  // Pin destructive actions to the account that supplied this translation.
  const ownerRef = useRef<string | null>(null);
  const highlightCacheRef = useRef(new Map<string, readonly TextHighlightRange[]>());
  const lookupSeqRef = useRef(0);
  const checkRef = useRef<PendingCheck | null>(null);
  const languageRef = useRef(targetLanguage);
  languageRef.current = targetLanguage;

  const invalidateLookup = useCallback(() => {
    lookupSeqRef.current += 1;
    checkRef.current = null;
  }, []);

  useEffect(() => invalidateLookup, [invalidateLookup]);

  const clearLookup = useCallback(() => {
    invalidateLookup();
    setLookup(null);
  }, [invalidateLookup]);

  const clearCache = useCallback(() => {
    ownerRef.current = null;
    cacheRef.current = new LruTranslationCache(200);
    highlightCacheRef.current.clear();
  }, []);

  const fetchCachedTranslation = useCallback(
    async (
      text: string,
      context: string,
    ): Promise<
      | { readonly ok: true; readonly translation: string }
      | { readonly ok: false; readonly error: ExtensionErrorPayload }
    > => {
      const targetLang = languageRef.current;
      const cacheKey = buildTranslationCacheKey(text, context, targetLang);
      const cache = cacheRef.current;
      const cached = cache.get(cacheKey);
      if (cached) {
        return { ok: true, translation: cached };
      }

      const result = await requestTranslation(text, context);
      if (!result.ok || !result.data.translation.trim()) {
        return {
          ok: false,
          error: result.ok
            ? { code: "upstream", message: t("emptyTranslation") }
            : result.error,
        };
      }

      const translation = result.data.translation.trim();
      if (cache === cacheRef.current) {
        ownerRef.current ??= result.data.accountId;
        cache.set(cacheKey, translation);
      }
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
    }): Promise<TranslationOutcome> => {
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

      const targetLang = languageRef.current;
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
              ? { code: "upstream", message: t("emptyTranslation") }
              : res.error,
          };
        }
        fullTranslation = res.data.translation.trim();
        ownerRef.current ??= res.data.accountId;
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

  const translateInput = useCallback(async (
    input: LookupInput,
    isCurrent: () => boolean,
  ): Promise<TranslationOutcome> => {
    if (input.mode === "full_line") {
      return translateSentenceWithContext({
        contextSentence: input.term,
        surroundingContext: input.translationContext,
        activeCueText: input.activeCueText ?? input.term,
        isCurrent,
      });
    }

    const chunks = input.mode === "page" ? pageTextChunks(input.term) : [input.term];
    const parts: string[] = [];
    for (const chunk of chunks) {
      const result = await fetchCachedTranslation(chunk, input.translationContext);
      if (!isCurrent()) return null;
      if (!result.ok) return result;
      parts.push(result.translation);
    }
    return { ok: true, translation: parts.join(" "), highlight: null };
  }, [fetchCachedTranslation, translateSentenceWithContext]);

  // Each selection or edit owns one check. A fast Save awaits that same check,
  // including the contextual translation, instead of racing it with a write.
  const startCheck = useCallback(
    (input: LookupInput, draft?: string): PendingCheck => {
      const { term } = input;
      const check = async (): PendingCheck => {
        let translation = draft?.trim();
        if (!translation) {
          const result = await translateInput(input, () => checkRef.current === request);
          if (!result || checkRef.current !== request) return null;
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
          setLookup((current) => current && ({
            ...current,
            translationStatus: "ready",
            translation: result.translation,
            translationHighlight: result.highlight,
            translationError: null,
          }));
        }

        if (vocabularyLimit(term, translation)) {
          setLookup((current) => current && ({ ...current, unmumbleStatus: "ready" }));
          return null;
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
    [translateInput],
  );

  // Only edits wait for a typing pause. An explicit Save starts the check now.
  useEffect(() => {
    if (!isActiveOnSite || !lookup?.translation.trim() || checkRef.current || lookup.unmumbleStatus === "removed") return;
    const timeout = window.setTimeout(() => {
      if (!checkRef.current) startCheck(lookup, lookup.translation);
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [isActiveOnSite, lookup, startCheck]);

  const beginLookup = useCallback((input: LookupInput) => {
    lookupSeqRef.current += 1;
    setLookup({
      ...input,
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
    startCheck(input);
  }, [startCheck]);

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
    startCheck(lookup);
  }, [lookup, startCheck]);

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
      activeCueText: lookup.activeCueText ?? lookup.contextSentence,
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
  }, [lookup, translateSentenceWithContext]);

  const updateTranslationDraft = useCallback((nextValue: string) => {
    checkRef.current = null;
    setLookup((current) => current && ({
      ...current,
      translation: nextValue,
      undo: undefined,
      translationHighlight: null,
      unmumbleStatus: "checking",
      unmumbleError: null,
    }));
  }, []);

  const saveToUnmumble = useCallback(async () => {
    if (
      !lookup ||
      lookup.unmumbleStatus === "saving" ||
      lookup.unmumbleStatus === "removing" ||
      lookup.unmumbleStatus === "saved" ||
      lookup.unmumbleStatus === "signed_out" ||
      vocabularyLimit(lookup.term, lookup.translation) ||
      (lookup.translationStatus === "ready" && !lookup.translation.trim())
    ) return;

    setLookup((current) => current && ({
      ...current,
      unmumbleStatus: "saving",
      unmumbleError: null,
    }));

    const request = lookup.unmumbleStatus === "error" || !checkRef.current
      ? startCheck(lookup, lookup.translation)
      : checkRef.current;
    const checked = await request;
    if (!checked || checkRef.current !== request || checked.match === "saved") return;
    // Show partial matches first so a second card is always an explicit choice.
    if (checked.match === "partial" && lookup.unmumbleStatus !== "partial") return;

    const res = await requestUnmumbleSave(lookup.term, checked.translation, lookup.contextSentence);
    if (checkRef.current !== request) return;

    // Only the open popover receives an undo action, never a cached or duplicate match.
    const accountId = ownerRef.current;
    const undo = res.ok && res.data.status === "added" && accountId && res.data.phraseId && res.data.updatedAt
      ? {
          accountId,
          phraseId: res.data.phraseId,
          updatedAt: res.data.updatedAt,
          text: lookup.term,
          translation: res.data.translation,
        }
      : undefined;
    setLookup((current) => current && ({
      ...current,
      undo,
      unmumbleStatus: res.ok
        ? "saved"
        : res.error.code === "unauthorized" ? "signed_out" : "error",
      unmumbleError: res.ok ? null : res.error.message,
    }));
  }, [lookup, startCheck]);

  const undoSave = useCallback(async () => {
    if (lookup?.unmumbleStatus !== "saved" || !lookup.undo || !isActiveOnSite) return;
    const request = checkRef.current;
    if (!request) return;
    setLookup(current => current && ({ ...current, unmumbleStatus: "removing", unmumbleError: null }));
    const result = await requestUndoSave(lookup.undo);
    if (checkRef.current !== request) return;
    if (result.ok) {
      // Recheck the vocabulary if the user decides to add it again.
      checkRef.current = null;
      setLookup(current => current && ({
        ...current, unmumbleStatus: "removed", undo: undefined, unmumbleError: null,
      }));
    } else {
      setLookup(current => current && ({
        ...current,
        unmumbleStatus: result.error.code === "unauthorized" ? "signed_out" : "saved",
        unmumbleError: result.error.message,
      }));
    }
  }, [isActiveOnSite, lookup]);

  const openUnmumbleLogin = useCallback(async () => {
    await requestOpenUnmumbleLogin();
  }, []);

  return {
    lookup,
    beginLookup,
    clearLookup,
    clearCache,
    popoverActions: {
      onRetryTranslation: retryTranslation,
      onTranslateLine: translateFullLine,
      onChangeTranslation: updateTranslationDraft,
      onToggleVocabulary: lookup?.unmumbleStatus === "saved" ? undoSave : saveToUnmumble,
      onOpenUnmumbleLogin: openUnmumbleLogin,
    },
  };
}
