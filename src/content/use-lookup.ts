import { useCallback, useEffect, useRef, useState } from "react";
import type { TargetLanguageCode } from "../domain/settings/preferences";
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
import {
  requestOpenUnmumbleLogin,
  requestTranslation,
  requestUnmumbleLookup,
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
  readonly startTokenId: number;
  readonly endTokenId: number;
  readonly anchor: SelectionAnchor;
  readonly mode?: "selection" | "full_line";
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

interface CheckedTranslation {
  readonly translation: string;
  readonly match: VocabularySearchMatch;
}

type PendingCheck = Promise<CheckedTranslation | null>;

export function useLookup(targetLanguage: TargetLanguageCode, isActiveOnSite: boolean) {
  const [lookup, setLookup] = useState<ActiveLookupState | null>(null);
  const cacheRef = useRef(new LruTranslationCache(200));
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
    cacheRef.current.clear();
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
    startCheck(
      input.term,
      input.translationContext,
      undefined,
      input.mode === "full_line" ? { activeCueText: input.activeCueText ?? input.term } : undefined,
    );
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
    startCheck(
      lookup.term,
      lookup.translationContext,
      undefined,
      lookup.mode === "full_line"
        ? { activeCueText: lookup.activeCueText ?? lookup.term }
        : undefined,
    );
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

  return {
    lookup,
    beginLookup,
    clearLookup,
    clearCache,
    popoverActions: {
      onRetryTranslation: retryTranslation,
      onTranslateLine: translateFullLine,
      onChangeTranslation: updateTranslationDraft,
      onSaveToUnmumble: saveToUnmumble,
      onOpenUnmumbleLogin: openUnmumbleLogin,
    },
  };
}
