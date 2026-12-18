import { clampNumber } from "../../domain/media/time-format";
import {
  BookPlusSaveIcon,
  SavedCheckIcon,
  UnmumbleGirlIcon,
} from "../../shared/BrandIcons";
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
  const viewportWidth = typeof window !== "undefined" ? window.innerWidth : 1200;
  const centerX = lookup.anchor.left + lookup.anchor.width / 2;
  const clampedX = clampNumber(centerX, 180, Math.max(180, viewportWidth - 180));
  const clampedY = Math.max(190, lookup.anchor.top);

  const isWholeLineSelected =
    lookup.term.trim().toLowerCase() === lookup.contextSentence.trim().toLowerCase();

  return (
    <aside
      className="um-popover"
      role="dialog"
      aria-label="Translation and Unmumble vocabulary"
      style={{ left: `${clampedX}px`, top: `${clampedY}px` }}
    >
      <div className="um-popover-head">
        <div className="um-term-wrap">
          <h2 className="um-term">{lookup.term}</h2>
          {lookup.existingMatch && lookup.unmumbleStatus !== "saved" ? (
            <span className="um-existing-label">Already in Unmumble</span>
          ) : null}
        </div>
        <button
          type="button"
          className="um-close-btn"
          aria-label="Close"
          onClick={onClose}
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
        <input
          type="text"
          className="um-translation-input"
          aria-label="Editable translation"
          value={lookup.translation}
          onChange={(event) => onChangeTranslation(event.target.value)}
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
        {lookup.unmumbleStatus === "checking" ? (
          <span className="um-status-text">Checking…</span>
        ) : lookup.unmumbleStatus === "signed_out" ? (
          <button
            type="button"
            className="um-btn-primary"
            onClick={onOpenUnmumbleLogin}
          >
            <UnmumbleGirlIcon size={20} />
            <span>Sign in with Google</span>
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
            disabled={lookup.unmumbleStatus === "saving"}
            aria-label={
              lookup.existingMatch ? "Update in Unmumble" : "Save to Unmumble"
            }
            title={lookup.existingMatch ? "Update in Unmumble" : "Save to Unmumble"}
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
