import { useEffect, useRef, useState } from "react";
import { clampNumber } from "../../domain/media/time-format";
import { normalizeLookupTerm } from "../../domain/subtitles/tokenize";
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
import type { ActiveLookupState } from "../use-content-overlay";

export interface LookupPopoverProps {
  readonly lookup: ActiveLookupState;
  readonly onClose: () => void;
  readonly onRetryTranslation: () => void;
  readonly onTranslateLine: () => void;
  readonly onChangeTranslation: (value: string) => void;
  readonly onSaveToUnmumble: () => void;
  readonly onOpenUnmumbleLogin: () => void;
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

  useEffect(() => {
    if (canSpeak) {
      warmUpSpeechVoices();
    }
  }, [canSpeak]);

  useEffect(() => {
    const el = translationTextareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [lookup.translation, lookup.translationStatus]);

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

  const viewportWidth = typeof window !== "undefined" ? window.innerWidth : 1200;
  const centerX = lookup.anchor.left + lookup.anchor.width / 2;
  const clampedX = clampNumber(centerX, 180, Math.max(180, viewportWidth - 180));
  const clampedY = Math.max(190, lookup.anchor.top);

  const saveLabel = lookup.unmumbleStatus === "partial"
    ? "Save separately in Unmumble"
    : "Save to Unmumble";
  const isWholeLineSelected =
    isFullLineMode ||
    normalizeLookupTerm(lookup.term).toLowerCase() ===
      normalizeLookupTerm(lookup.contextSentence).toLowerCase();

  return (
    <aside
      className={`um-popover${isFullLineMode ? " um-popover--full-line" : ""}`}
      role="dialog"
      aria-label="Translation and Unmumble vocabulary"
      style={{ left: `${clampedX}px`, top: `${clampedY}px` }}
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
      ) : null}

      {lookup.lineTranslationStatus === "loading" ? (
        <p className="um-line-translation um-line-translation--muted">
          Translating line…
        </p>
      ) : lookup.lineTranslationStatus === "ready" ? (
        <p className="um-line-translation">{lookup.lineTranslation}</p>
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
