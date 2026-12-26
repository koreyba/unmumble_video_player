import { useEffect, useRef, useState } from "react";
import { clampNumber } from "../../domain/media/time-format";
import { normalizeLookupTerm } from "../../domain/subtitles/tokenize";
import { vocabularyLimitMessage } from "../../domain/translation/page-text";
import type { TextHighlightRange } from "../../domain/translation/segment-alignment";
import { normalizeHighlightRanges } from "../../domain/translation/xml-span";
import {
  BookPlusSaveIcon,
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
  readonly onSaveToUnmumble: () => void;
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
  if (!page) return { left, top: Math.max(190, anchor.top) };

  const height = window.innerHeight;
  const bottom = anchor.top + anchor.height;
  const gap = 14; // Matches the popover transform.
  const inset = 12;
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

export function LookupPopover({
  lookup,
  onClose,
  onRetryTranslation,
  onTranslateLine,
  onChangeTranslation,
  onSaveToUnmumble,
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
    if (!el) return;
    if (hasTranslationHighlight) {
      el.style.height = "";
      return;
    }
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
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
  const { below, ...position } = placePopover(lookup.anchor, isPage);
  const limitMessage = vocabularyLimitMessage(lookup.term, lookup.translation);
  const saveLabel = lookup.unmumbleStatus === "partial"
    ? "Save separately in Unmumble"
    : "Save to Unmumble";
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
        below && "um-popover--below",
      ].filter(Boolean).join(" ")}
      role="dialog"
      aria-label="Translation and Unmumble vocabulary"
      style={position}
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
                aria-label={isSpeaking ? "Stop pronunciation" : `Pronounce ${lookup.term}`}
                aria-pressed={isSpeaking}
                title={isSpeaking ? "Stop pronunciation" : "Pronounce"}
                onClick={handleToggleSpeak}
              >
                <SpeakerIcon size={16} />
              </button>
            ) : null}
          </div>
          {lookup.unmumbleStatus === "partial" ? (
            <span className="um-existing-label">Partial match</span>
          ) : null}
        </div>
        <button
          type="button"
          className="um-close-btn"
          aria-label="Close"
          onClick={() => {
            stopSpeaking();
            onClose();
          }}
        >
          ×
        </button>
      </div>

      {lookup.translationStatus === "loading" ? (
        <p className="um-status-text">Translating…</p>
      ) : lookup.translationStatus === "error" ? (
        <div>
          <p className="um-status-text um-status-text--error">
            {lookup.translationError?.message ?? "Translation failed."}
          </p>
          {lookup.translationError?.code !== "not_configured" &&
          lookup.translationError?.code !== "unauthorized" ? (
            <button
              type="button"
              className="um-btn-secondary"
              style={{ marginTop: "8px" }}
              onClick={onRetryTranslation}
            >
              Retry
            </button>
          ) : null}
        </div>
      ) : null}

      {lookup.translationStatus === "ready" || lookup.translation.length > 0 ? (
        hasTranslationHighlight ? (
          <div
            className="um-translation-field"
            title="Highlighted part matches the on-screen subtitle"
          >
            <div className="um-translation-backdrop" aria-hidden="true">
              {renderHighlightedText(lookup.translation, lookup.translationHighlight)}
              {lookup.translation.endsWith("\n") ? "\u200b" : null}
            </div>
            <textarea
              ref={translationTextareaRef}
              rows={1}
              className="um-translation-input um-translation-input--layered"
              aria-label="Editable translation"
              readOnly={lookup.unmumbleStatus === "saving"}
              value={lookup.translation}
              onChange={(event) => onChangeTranslation(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
              placeholder="Translation"
            />
          </div>
        ) : (
          <textarea
            ref={translationTextareaRef}
            rows={1}
            className="um-translation-input"
            aria-label="Editable translation"
            readOnly={lookup.unmumbleStatus === "saving"}
            value={lookup.translation}
            onChange={(event) => onChangeTranslation(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
            placeholder="Translation"
          />
        )
      ) : null}

      {lookup.lineTranslationStatus === "loading" ? (
        <p className="um-line-translation um-line-translation--muted">
          Translating line…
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
          {lookup.lineTranslationError ?? "Could not translate line."}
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
            <span>Sign in on Unmumble</span>
          </button>
        ) : limitMessage ? (
          <span className="um-status-text">{limitMessage}</span>
        ) : lookup.unmumbleStatus === "saved" ? (
          <span
            className="um-icon-save um-icon-save--saved"
            role="status"
            aria-label="Saved to Unmumble"
            title="Saved to Unmumble"
          >
            <SavedCheckIcon size={17} />
            <UnmumbleGirlIcon size={22} />
          </span>
        ) : (
          <button
            type="button"
            className={`um-icon-save${lookup.unmumbleStatus === "saving" ? " um-icon-save--saving" : ""}`}
            disabled={lookup.unmumbleStatus === "saving" ||
              (lookup.translationStatus === "ready" && !lookup.translation.trim())}
            aria-label={saveLabel}
            title={saveLabel}
            onClick={onSaveToUnmumble}
          >
            <BookPlusSaveIcon size={18} />
            <UnmumbleGirlIcon size={22} />
          </button>
        )}

        {!isWholeLineSelected && lookup.lineTranslationStatus === "idle" ? (
          <button
            type="button"
            className="um-inline-link"
            onClick={onTranslateLine}
          >
            Translate line
          </button>
        ) : null}
      </div>

      {lookup.unmumbleStatus === "error" && lookup.unmumbleError ? (
        <p className="um-status-text um-status-text--error">{lookup.unmumbleError}</p>
      ) : null}
    </aside>
  );
}
