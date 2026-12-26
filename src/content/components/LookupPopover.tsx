import { useEffect, useRef, useState } from "react";
import { clampNumber } from "../../domain/media/time-format";
import { normalizeLookupTerm } from "../../domain/subtitles/tokenize";
import { vocabularyLimitMessage } from "../../domain/translation/page-text";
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

function VocabularyButton({ lookup, onToggleVocabulary }: Pick<LookupPopoverProps, "lookup" | "onToggleVocabulary">) {
  const [previewRemoval, setPreviewRemoval] = useState(false);
  const status = lookup.unmumbleStatus;
  const saved = status === "saved";
  const canUndo = saved && !!lookup.undo;
  const removing = status === "removing";
  const pending = removing || status === "saving";
  const showTrash = removing || (canUndo && previewRemoval);
  const saveLabel = status === "partial" ? "Save separately in Unmumble" : "Save to Unmumble";
  const label = canUndo || removing ? "Undo save to Unmumble" : saved ? "Saved to Unmumble" : saveLabel;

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
        {canUndo ? <span>Undo</span> : null}
      </button>
      <span className="um-card-feedback" role="status">
        {removing ? "Removing…" : status === "removed" ? "Removed" : null}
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
  const { below, ...position } = placePopover(lookup.anchor, isPage);
  const limitMessage = vocabularyLimitMessage(lookup.term, lookup.translation);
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
        <div
          className={hasTranslationHighlight ? "um-translation-field" : undefined}
          title={hasTranslationHighlight ? "Highlighted part matches the on-screen subtitle" : undefined}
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
            aria-label="Editable translation"
            readOnly={lookup.unmumbleStatus === "saving" || lookup.unmumbleStatus === "removing"}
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
        ) : (
          <VocabularyButton lookup={lookup} onToggleVocabulary={onToggleVocabulary} />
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

      {lookup.unmumbleError && lookup.unmumbleStatus !== "signed_out" ? (
        <p className="um-status-text um-status-text--error">{lookup.unmumbleError}</p>
      ) : null}
    </aside>
  );
}
