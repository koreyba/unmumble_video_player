import { t } from "../../shared/i18n";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { clampNumber } from "../../domain/media/time-format";
import { normalizeLookupTerm } from "../../domain/subtitles/tokenize";
import { vocabularyLimit } from "../../domain/translation/page-text";
import type { TextHighlightRange } from "../../domain/translation/segment-alignment";
import { normalizeHighlightRanges } from "../../domain/translation/xml-span";
import {
  BookPlusSaveIcon,
  RemoveCardIcon,
  SavedCheckIcon,
  SpeakerIcon,
  UnmumbleGirlIcon,
} from "../../shared/BrandIcons";
import {
  isSpeechSupported,
  speakTerm,
  warmUpSpeechVoices,
  type SpeechHandle,
} from "../speech";
import type { ActiveLookupState, SelectionAnchor } from "../use-lookup";

export interface LookupPopoverProps {
  readonly lookup: ActiveLookupState;
  readonly onClose: () => void;
  readonly onRetryTranslation: () => void;
  readonly onTranslateLine: () => void;
  readonly onChangeTranslation: (value: string) => void;
  readonly onToggleVocabulary: () => void;
  readonly onOpenUnmumbleLogin: () => void;
}

function renderHighlightedText(
  text: string,
  ranges: readonly TextHighlightRange[] | null | undefined,
) {
  const normalized = normalizeHighlightRanges(text, ranges);
  if (normalized.length === 0) {
    return text;
  }

  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  for (const range of normalized) {
    if (range.start > cursor) {
      nodes.push(text.slice(cursor, range.start));
    }
    nodes.push(
      <mark key={`${range.start}-${range.end}`} className="um-context-match">
        {text.slice(range.start, range.end)}
      </mark>,
    );
    cursor = range.end;
  }
  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return nodes;
}

function placePopover(anchor: SelectionAnchor, page: boolean) {
  const width = window.innerWidth;
  const margin = Math.min(180, width / 2);
  const left = clampNumber(anchor.left + anchor.width / 2, margin, width - margin);

  const height = window.innerHeight;
  const bottom = anchor.top + anchor.height;
  const gap = 14; // Matches the popover transform.
  const inset = 12;
  if (!page) {
    // Keep the entire cue clear, even when the translation grows after loading.
    const above = anchor.top - gap - inset;
    const belowSpace = height - bottom - gap - inset;
    const below = above < 150 && belowSpace > above;
    return {
      left,
      top: below ? bottom : anchor.top,
      maxHeight: Math.max(0, below ? belowSpace : above),
      below,
    };
  }

  const preferredHeight = 250;
  const below = anchor.top < preferredHeight + gap + inset && height - bottom > anchor.top;
  // Leave space for the panel even when a multi-line selection fills the viewport.
  const maxSpace = Math.max(0, height - 2 * inset);
  const minSpace = Math.min(preferredHeight, maxSpace);
  const edge = below ? height - bottom : anchor.top;
  const maxHeight = clampNumber(edge - gap - inset, minSpace, maxSpace);
  const offset = maxHeight + gap + inset;
  return { left, top: below ? height - offset : offset, maxHeight, below };
}

function usePopoverPosition(anchor: ActiveLookupState["anchor"], page: boolean) {
  const panel = useRef<HTMLElement>(null);

  const update = useCallback(() => {
    const el = panel.current;
    const rect = "current" in anchor ? anchor.current?.getBoundingClientRect() : anchor;
    if (!el || !rect) return;
    const { below, ...position } = placePopover(rect, page);
    let { left, top, maxHeight } = position;

    // A transformed player becomes the containing block for fixed descendants.
    const parent = el.offsetParent;
    if (parent instanceof HTMLElement) {
      const bounds = parent.getBoundingClientRect();
      const scaleX = parent.offsetWidth ? bounds.width / parent.offsetWidth : 1;
      const scaleY = parent.offsetHeight ? bounds.height / parent.offsetHeight : 1;
      if (!scaleX || !scaleY) return;
      left = (left - bounds.left) / scaleX + parent.scrollLeft - parent.clientLeft;
      top = (top - bounds.top) / scaleY + parent.scrollTop - parent.clientTop;
      maxHeight /= scaleY;
    }

    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.maxHeight = `${maxHeight}px`;
    el.classList.toggle("um-popover--below", below);
  }, [anchor, page]);

  // A drag changes the box position without necessarily changing its size.
  useLayoutEffect(update);
  useLayoutEffect(() => {
    if (!("current" in anchor)) return;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    if (anchor.current) observer?.observe(anchor.current);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [anchor, update]);

  return panel;
}

function VocabularyButton({ lookup, onToggleVocabulary }: Pick<LookupPopoverProps, "lookup" | "onToggleVocabulary">) {
  const [previewRemoval, setPreviewRemoval] = useState(false);
  const status = lookup.unmumbleStatus;
  const saved = status === "saved";
  const canUndo = saved && !!lookup.undo;
  const removing = status === "removing";
  const pending = removing || status === "saving";
  const showTrash = removing || (canUndo && previewRemoval);
  const saveLabel = status === "partial" ? t("saveSeparately") : t("saveToUnmumble");
  const label = canUndo || removing ? t("undoSave") : saved ? t("saved") : saveLabel;

  return (
    <div className="um-vocabulary-action">
      <button
        type="button"
        className={[
          "um-icon-save",
          pending && "um-icon-save--pending",
          saved && "um-icon-save--saved",
          showTrash && "um-icon-save--remove",
        ].filter(Boolean).join(" ")}
        disabled={pending || (saved && !canUndo) || (lookup.translationStatus === "ready" && !lookup.translation.trim())}
        aria-label={label}
        title={label}
        aria-busy={pending}
        // Keep the new checkmark visible while the pointer is still over Save.
        onPointerEnter={() => setPreviewRemoval(canUndo)}
        onPointerLeave={() => setPreviewRemoval(false)}
        onFocus={event => setPreviewRemoval(canUndo && event.currentTarget.matches(":focus-visible"))}
        onBlur={() => setPreviewRemoval(false)}
        onClick={event => {
          // A host page can synthesize clicks inside the subtitle shadow root.
          if (saved && (!canUndo || !event.isTrusted)) return;
          setPreviewRemoval(false);
          onToggleVocabulary();
        }}
      >
        {showTrash ? <RemoveCardIcon /> : saved ? <SavedCheckIcon /> : <BookPlusSaveIcon />}
        <UnmumbleGirlIcon size={22} />
        {canUndo ? <span>{t("undo")}</span> : null}
      </button>
      <span className="um-card-feedback" role="status">
        {removing ? t("removing") : status === "removed" ? t("removed") : null}
      </span>
    </div>
  );
}

export function LookupPopover({
  lookup,
  onClose,
  onRetryTranslation,
  onTranslateLine,
  onChangeTranslation,
  onToggleVocabulary,
  onOpenUnmumbleLogin,
}: LookupPopoverProps) {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const speechHandleRef = useRef<SpeechHandle | null>(null);
  const translationTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const canSpeak = isSpeechSupported() && lookup.term.trim().length > 0;
  const isFullLineMode = lookup.mode === "full_line";
  const isCompactTerm = isFullLineMode || lookup.term.length > 36;
  const hasTranslationHighlight =
    normalizeHighlightRanges(lookup.translation, lookup.translationHighlight).length > 0;

  useEffect(() => {
    if (canSpeak) {
      warmUpSpeechVoices();
    }
  }, [canSpeak]);

  useEffect(() => {
    const el = translationTextareaRef.current;
    if (!el || globalThis.CSS?.supports?.("field-sizing", "content")) return;
    // Older Chromium needs an explicit border-box height. scrollHeight excludes borders.
    el.style.height = "";
    if (!hasTranslationHighlight) {
      const borderHeight = el.offsetHeight - el.clientHeight;
      el.style.height = `${el.scrollHeight + borderHeight}px`;
    }
  }, [hasTranslationHighlight, lookup.translation, lookup.translationStatus]);

  useEffect(() => {
    return () => {
      speechHandleRef.current?.stop();
      speechHandleRef.current = null;
      setIsSpeaking(false);
    };
  }, [lookup.term]);

  const stopSpeaking = () => {
    speechHandleRef.current?.stop();
    speechHandleRef.current = null;
    setIsSpeaking(false);
  };

  const handleToggleSpeak = () => {
    if (isSpeaking) {
      stopSpeaking();
      return;
    }

    setIsSpeaking(true);
    let settledSynchronously = false;
    const handle = speakTerm(lookup.term, {
      onEnd: () => {
        settledSynchronously = true;
        if (speechHandleRef.current === handle) {
          speechHandleRef.current = null;
        }
        setIsSpeaking(false);
      },
      onError: () => {
        settledSynchronously = true;
        if (speechHandleRef.current === handle) {
          speechHandleRef.current = null;
        }
        setIsSpeaking(false);
      },
    });
    if (!settledSynchronously) {
      speechHandleRef.current = handle;
    }
  };

  const isPage = lookup.mode === "page";
  const panelRef = usePopoverPosition(lookup.anchor, isPage);
  const limit = vocabularyLimit(lookup.term, lookup.translation);
  const isWholeLineSelected =
    isPage || isFullLineMode ||
    normalizeLookupTerm(lookup.term).toLowerCase() ===
      normalizeLookupTerm(lookup.contextSentence).toLowerCase();

  return (
    <aside
      className={[
        "um-popover",
        isFullLineMode && "um-popover--full-line",
        isPage && "um-popover--page",
      ].filter(Boolean).join(" ")}
      role="dialog"
      aria-label={t("translationDialog")}
      ref={panelRef}
    >
      <div className="um-popover-head">
        <div className="um-term-wrap">
          <div className="um-term-row">
            <h2 className={`um-term${isCompactTerm ? " um-term--compact" : ""}`}>
              {lookup.term}
            </h2>
            {canSpeak ? (
              <button
                type="button"
                className={`um-speak-btn${isSpeaking ? " um-speak-btn--speaking" : ""}`}
                aria-label={isSpeaking ? t("stopPronunciation") : t("pronounceTerm", lookup.term)}
                aria-pressed={isSpeaking}
                title={isSpeaking ? t("stopPronunciation") : t("pronounce")}
                onClick={handleToggleSpeak}
              >
                <SpeakerIcon size={16} />
              </button>
            ) : null}
          </div>
          {lookup.unmumbleStatus === "partial" ? (
            <span className="um-existing-label">{t("partialMatch")}</span>
          ) : null}
        </div>
        <button
          type="button"
          className="um-close-btn"
          aria-label={t("close")}
          onClick={() => {
            stopSpeaking();
            onClose();
          }}
        >
          ×
        </button>
      </div>

      {lookup.translationStatus === "loading" ? (
        <p className="um-status-text">{t("translating")}</p>
      ) : lookup.translationStatus === "error" ? (
        <div>
          <p className="um-status-text um-status-text--error">
            {lookup.translationError?.message ?? t("translationFailed")}
          </p>
          {lookup.translationError?.code !== "not_configured" &&
          lookup.translationError?.code !== "unauthorized" ? (
            <button
              type="button"
              className="um-btn-secondary"
              style={{ marginTop: "8px" }}
              onClick={onRetryTranslation}
            >
              {t("retry")}
            </button>
          ) : null}
        </div>
      ) : null}

      {lookup.translationStatus === "ready" || lookup.translation.length > 0 ? (
        <div
          className={hasTranslationHighlight ? "um-translation-field" : undefined}
          title={hasTranslationHighlight ? t("highlightHint") : undefined}
        >
          {hasTranslationHighlight ? (
            <div className="um-translation-backdrop" aria-hidden="true">
              {renderHighlightedText(lookup.translation, lookup.translationHighlight)}
              {lookup.translation.endsWith("\n") ? "\u200b" : null}
            </div>
          ) : null}
          <textarea
            ref={translationTextareaRef}
            rows={1}
            className={`um-translation-input${hasTranslationHighlight ? " um-translation-input--layered" : ""}`}
            aria-label={t("editableTranslation")}
            readOnly={lookup.unmumbleStatus === "saving" || lookup.unmumbleStatus === "removing"}
            value={lookup.translation}
            onChange={(event) => onChangeTranslation(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
            placeholder={t("translation")}
          />
        </div>
      ) : null}

      {lookup.lineTranslationStatus === "loading" ? (
        <p className="um-line-translation um-line-translation--muted">
          {t("translatingLine")}
        </p>
      ) : lookup.lineTranslationStatus === "ready" ? (
        <p className="um-line-translation">
          {renderHighlightedText(
            lookup.lineTranslation,
            lookup.lineTranslationHighlight,
          )}
        </p>
      ) : lookup.lineTranslationStatus === "error" ? (
        <p className="um-line-translation um-status-text--error">
          {lookup.lineTranslationError ?? t("lineFailed")}
        </p>
      ) : null}

      <div className="um-actions">
        {lookup.unmumbleStatus === "signed_out" ? (
          <button
            type="button"
            className="um-btn-primary"
            onClick={onOpenUnmumbleLogin}
          >
            <UnmumbleGirlIcon size={20} />
            <span>{t("signIn")}</span>
          </button>
        ) : limit ? (
          <span className="um-status-text">
            {t(limit.field === "phrase" ? "phraseLimit" : "meaningLimit", limit.limit)}
          </span>
        ) : (
          <VocabularyButton lookup={lookup} onToggleVocabulary={onToggleVocabulary} />
        )}

        {!isWholeLineSelected && lookup.lineTranslationStatus === "idle" ? (
          <button
            type="button"
            className="um-inline-link"
            onClick={onTranslateLine}
          >
            {t("translateLine")}
          </button>
        ) : null}
      </div>

      {lookup.unmumbleError && lookup.unmumbleStatus !== "signed_out" ? (
        <p className="um-status-text um-status-text--error">{lookup.unmumbleError}</p>
      ) : null}
    </aside>
  );
}
