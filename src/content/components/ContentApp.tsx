import { useRef } from "react";
import { useContentOverlay } from "../use-content-overlay";
import type { VideoSubtitleBridge } from "../video-subtitle-bridge";
import { LookupPopover } from "./LookupPopover";
import { SubtitleOverlay } from "./SubtitleOverlay";

export interface ContentAppProps {
  readonly bridge: VideoSubtitleBridge;
}

export function ContentApp({ bridge }: ContentAppProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const overlay = useContentOverlay(bridge);

  if (!overlay.isActiveOnSite) {
    return null;
  }

  return (
    <>
      <div
        className={`um-corner-bar${overlay.localFileName ? " um-corner-bar--active" : ""}`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".srt,.vtt"
          style={{ display: "none" }}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) {
              void overlay.loadLocalSubtitleFile(file);
            }
            event.target.value = "";
          }}
        />
        {overlay.localFileName ? (
          <button
            type="button"
            className="um-pill-btn"
            title={`Local subtitles active: ${overlay.localFileName}. Click to revert to stream subtitles.`}
            onClick={overlay.clearLocalSubtitles}
          >
            {overlay.localFileName} ×
          </button>
        ) : (
          <button
            type="button"
            className="um-pill-btn"
            title="Load local .srt or .vtt subtitle file"
            onClick={() => fileInputRef.current?.click()}
          >
            + .srt / .vtt
          </button>
        )}
      </div>

      {overlay.subtitlesVisible && overlay.cue ? (
        <SubtitleOverlay
          cue={overlay.cue}
          fontSizePx={overlay.preferences.subtitleFontSizePx}
          bottomPercent={overlay.preferences.subtitleBottomPercent}
          offsetXPercent={overlay.preferences.subtitleOffsetXPercent}
          maxWidthPercent={overlay.preferences.subtitleMaxWidthPercent}
          bgOpacityPercent={overlay.preferences.subtitleBgOpacity}
          textColor={overlay.preferences.subtitleTextColor}
          positionFrozen={overlay.preferences.subtitlePositionFrozen}
          lookup={overlay.lookup}
          dragRange={overlay.dragRange}
          isDragging={overlay.isDragging}
          onTokenPointerDown={overlay.handleTokenPointerDown}
          onDragFocusToken={overlay.handleDragFocusToken}
          onFinishDrag={overlay.finishDragSelection}
          onUpdateLayout={overlay.updateSubtitleLayout}
          onTranslateCue={overlay.lookupFullCue}
          onPreviousCue={overlay.goToPreviousCue}
          onNextCue={overlay.goToNextCue}
        />
      ) : null}

      {overlay.lookup ? (
        <LookupPopover
          lookup={overlay.lookup}
          onClose={() => {
            overlay.dismissLookup();
          }}
          onRetryTranslation={overlay.retryTranslation}
          onTranslateLine={() => {
            void overlay.translateFullLine();
          }}
          onChangeTranslation={overlay.updateTranslationDraft}
          onSaveToUnmumble={() => {
            void overlay.saveToUnmumble();
          }}
          onOpenUnmumbleLogin={() => {
            void overlay.openUnmumbleLogin();
          }}
        />
      ) : null}
    </>
  );
}
