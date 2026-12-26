import { useEffect, useRef, useState } from "react";
import {
  buildResponsiveSubtitleFontSize,
  type SubtitleTextColor,
} from "../../domain/settings/preferences";
import {
  computeMovedPositionPercent,
  computeResizedWidthPercent,
  createResizeSession,
  type MoveSession,
  type ResizeEdge,
  type ResizeSession,
} from "../../domain/subtitles/layout-drag";
import type { TokenizedSubtitleCue } from "../../domain/subtitles/tokenize";
import { TranslateLineIcon } from "../../shared/BrandIcons";
import { FEATURE_FLAGS } from "../../shared/feature-flags";
import type { ActiveLookupState, SelectionAnchor } from "../use-lookup";

export interface SubtitleLayoutPatch {
  readonly subtitleBottomPercent?: number;
  readonly subtitleOffsetXPercent?: number;
  readonly subtitleMaxWidthPercent?: number;
}

export interface SubtitleOverlayProps {
  readonly cue: TokenizedSubtitleCue;
  readonly fontSizePx: number;
  readonly bottomPercent: number;
  readonly offsetXPercent: number;
  readonly maxWidthPercent: number;
  readonly bgOpacityPercent: number;
  readonly textColor?: SubtitleTextColor;
  readonly positionFrozen?: boolean;
  readonly lookup: ActiveLookupState | null;
  readonly dragRange: readonly [number, number] | null;
  readonly isDragging: boolean;
  readonly onTokenPointerDown: (
    tokenId: number,
    shiftKey: boolean,
    rect: SelectionAnchor,
  ) => void;
  readonly onDragFocusToken: (tokenId: number, rect: SelectionAnchor) => void;
  readonly onFinishDrag: (fallbackTokenId?: number, fallbackRect?: SelectionAnchor) => void;
  readonly onUpdateLayout: (patch: SubtitleLayoutPatch, persist: boolean) => void;
  readonly onTranslateCue?: (anchor: SelectionAnchor) => void;
  readonly onPreviousCue?: () => void;
  readonly onNextCue?: () => void;
}

type ManipulationState =
  | {
      readonly kind: "move";
      readonly session: MoveSession;
      readonly captureTarget: HTMLElement | null;
      readonly pointerId: number;
    }
  | {
      readonly kind: "resize";
      readonly session: ResizeSession;
      readonly captureTarget: HTMLElement | null;
      readonly pointerId: number;
    };

function toAnchor(element: HTMLElement): SelectionAnchor {
  const rect = element.getBoundingClientRect();
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
  };
}

function findNearestWordToken(
  box: HTMLElement,
  clientX: number,
  clientY: number,
): { tokenId: number; rect: SelectionAnchor } | null {
  const wordElements = box.querySelectorAll<HTMLElement>("[data-token-id]");
  let bestElement: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const el of wordElements) {
    const rect = el.getBoundingClientRect();
    const dx =
      clientX < rect.left
        ? rect.left - clientX
        : clientX > rect.right
          ? clientX - rect.right
          : 0;
    const dy =
      clientY < rect.top
        ? rect.top - clientY
        : clientY > rect.bottom
          ? clientY - rect.bottom
          : 0;

    const score = dx + dy * 4;
    if (score < bestScore) {
      bestScore = score;
      bestElement = el;
    }
  }

  if (!bestElement) return null;
  const rawId = bestElement.dataset.tokenId;
  const tokenId = rawId !== undefined ? Number(rawId) : Number.NaN;
  if (!Number.isInteger(tokenId)) return null;

  return { tokenId, rect: toAnchor(bestElement) };
}

function measureStageSize(element: HTMLElement): { width: number; height: number } {
  const stage = element.closest<HTMLElement>(".um-sub-stage");
  const rect = stage?.getBoundingClientRect();
  const win = element.ownerDocument.defaultView ?? window;
  return {
    width: Math.max(320, rect?.width || win.innerWidth || 1280),
    height: Math.max(200, rect?.height || win.innerHeight || 720),
  };
}

function trySetPointerCapture(target: HTMLElement, pointerId: number): void {
  try {
    target.setPointerCapture(pointerId);
  } catch {
    // Ignore in synthetic test environments
  }
}

function tryReleasePointerCapture(target: HTMLElement | null, pointerId: number): void {
  if (!target) return;
  try {
    if (target.hasPointerCapture(pointerId)) {
      target.releasePointerCapture(pointerId);
    }
  } catch {
    // Ignore in synthetic test environments
  }
}

export function SubtitleOverlay({
  cue,
  fontSizePx,
  bottomPercent,
  offsetXPercent,
  maxWidthPercent,
  bgOpacityPercent,
  textColor = "white",
  positionFrozen = FEATURE_FLAGS.subtitlePositionFrozenByDefault,
  lookup,
  dragRange,
  isDragging,
  onTokenPointerDown,
  onDragFocusToken,
  onFinishDrag,
  onUpdateLayout,
  onTranslateCue,
  onPreviousCue,
  onNextCue,
}: SubtitleOverlayProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const manipRef = useRef<ManipulationState | null>(null);
  const lastPatchRef = useRef<SubtitleLayoutPatch | null>(null);
  const onUpdateLayoutRef = useRef(onUpdateLayout);
  onUpdateLayoutRef.current = onUpdateLayout;

  const [manipulating, setManipulating] = useState<"move" | "resize" | null>(null);
  const canMovePosition = FEATURE_FLAGS.subtitleDragMove && !positionFrozen;

  const activeRange =
    dragRange ??
    (lookup?.startTokenId != null && lookup.endTokenId != null && lookup.mode !== "full_line"
      ? ([lookup.startTokenId, lookup.endTokenId] as const)
      : null);

  const firstWordToken = cue.wordTokens[0];
  const lastWordToken = cue.wordTokens[cue.wordTokens.length - 1];
  const canTranslateCue = Boolean(onTranslateCue && firstWordToken && lastWordToken);
  const isFullCueSelected = Boolean(
    lookup &&
      (lookup.mode === "full_line" ||
        (firstWordToken &&
          lastWordToken &&
          lookup.startTokenId === firstWordToken.id &&
          lookup.endTokenId === lastWordToken.id)),
  );

  const bgAlpha = Math.max(0, Math.min(1, bgOpacityPercent / 100));
  const isTransparentBg = bgAlpha === 0;
  const isLightTheme = textColor === "black";
  const responsiveFontSize = buildResponsiveSubtitleFontSize(fontSizePx);
  const pillBackground = isTransparentBg
    ? "transparent"
    : isLightTheme
      ? `rgba(247, 245, 242, ${bgAlpha.toFixed(2)})`
      : `rgba(20, 20, 22, ${bgAlpha.toFixed(2)})`;

  // Track move/resize on the owner window so dragging smoothly continues even if
  // the pointer leaves the subtitle box or crosses the iframe boundary.
  useEffect(() => {
    if (!manipulating) return;
    const win = boxRef.current?.ownerDocument.defaultView ?? window;

    const handleMove = (event: PointerEvent) => {
      const manip = manipRef.current;
      if (!manip) return;

      if (manip.kind === "move") {
        const patch = computeMovedPositionPercent(
          manip.session,
          event.clientX,
          event.clientY,
        );
        lastPatchRef.current = patch;
        onUpdateLayoutRef.current(patch, false);
        return;
      }

      const nextWidthPercent = computeResizedWidthPercent(manip.session, event.clientX);
      if (nextWidthPercent === null) return;
      const patch: SubtitleLayoutPatch = {
        subtitleMaxWidthPercent: nextWidthPercent,
      };
      lastPatchRef.current = patch;
      onUpdateLayoutRef.current(patch, false);
    };

    const handleEnd = () => {
      const currentManip = manipRef.current;
      const finalPatch = lastPatchRef.current;
      manipRef.current = null;
      lastPatchRef.current = null;
      if (currentManip) {
        tryReleasePointerCapture(currentManip.captureTarget, currentManip.pointerId);
      }
      setManipulating(null);
      if (finalPatch) {
        onUpdateLayoutRef.current(finalPatch, true);
      }
    };

    win.addEventListener("pointermove", handleMove, true);
    win.addEventListener("pointerup", handleEnd, true);
    win.addEventListener("pointercancel", handleEnd, true);
    return () => {
      win.removeEventListener("pointermove", handleMove, true);
      win.removeEventListener("pointerup", handleEnd, true);
      win.removeEventListener("pointercancel", handleEnd, true);
    };
  }, [manipulating]);

  const startMove = (event: React.PointerEvent<HTMLElement>) => {
    if (!canMovePosition) return;
    const box = boxRef.current;
    if (!box) return;
    event.stopPropagation();
    event.preventDefault();

    trySetPointerCapture(box, event.pointerId);
    const stage = measureStageSize(box);
    manipRef.current = {
      kind: "move",
      session: {
        startX: event.clientX,
        startY: event.clientY,
        startBottomPercent: bottomPercent,
        startOffsetXPercent: offsetXPercent,
        stageWidth: stage.width,
        stageHeight: stage.height,
      },
      captureTarget: box,
      pointerId: event.pointerId,
    };
    lastPatchRef.current = null;
    setManipulating("move");
  };

  const startResize = (edge: ResizeEdge, event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const box = boxRef.current;
    if (!box) return;
    event.stopPropagation();
    event.preventDefault();

    const handleEl = event.currentTarget;
    trySetPointerCapture(handleEl, event.pointerId);

    const stage = measureStageSize(box);
    const session = createResizeSession({
      edge,
      startX: event.clientX,
      boxWidthPx: box.getBoundingClientRect().width,
      stageWidthPx: stage.width,
      currentMaxWidthPercent: maxWidthPercent,
    });

    manipRef.current = {
      kind: "resize",
      session,
      captureTarget: handleEl,
      pointerId: event.pointerId,
    };
    lastPatchRef.current = null;
    setManipulating("resize");
  };

  return (
    <div className="um-sub-stage">
      <div
        className="um-sub-layer"
        style={{
          bottom: `${bottomPercent}%`,
          transform: offsetXPercent !== 0 ? `translateX(${offsetXPercent}%)` : undefined,
        }}
      >
        {manipulating === "resize" ? (
          <div
            className="um-width-guide"
            style={{ width: `${maxWidthPercent}cqw` }}
            aria-hidden="true"
          >
            <span className="um-resize-badge">{maxWidthPercent}%</span>
          </div>
        ) : null}

        <div
          ref={boxRef}
          className={`um-sub-box um-sub-box--color-${textColor}${
            isTransparentBg ? " um-sub-box--transparent" : ""
          }${canTranslateCue && onNextCue ? " um-sub-box--with-translate" : ""}${
            canMovePosition ? "" : " um-sub-box--frozen"
          }${
            manipulating === "move"
              ? " um-sub-box--moving"
              : manipulating === "resize"
                ? " um-sub-box--resizing"
                : ""
          }`}
          style={{
            maxWidth: `${maxWidthPercent}cqw`,
            fontSize: responsiveFontSize,
          }}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.stopPropagation();
            event.preventDefault();

            const box = boxRef.current;
            if (!box) return;

            const targetEl = event.target as HTMLElement | null;

            const targetWord = targetEl?.closest<HTMLElement>("[data-token-id]");
            if (targetWord && targetWord.dataset.tokenId !== undefined) {
              trySetPointerCapture(box, event.pointerId);
              onTokenPointerDown(
                Number(targetWord.dataset.tokenId),
                event.shiftKey,
                toAnchor(targetWord),
              );
              return;
            }

            startMove(event);
          }}
          onPointerMove={(event) => {
            event.stopPropagation();
            if (!isDragging || manipRef.current) return;
            const box = boxRef.current;
            if (!box) return;
            const nearest = findNearestWordToken(box, event.clientX, event.clientY);
            if (nearest) {
              onDragFocusToken(nearest.tokenId, nearest.rect);
            }
          }}
          onPointerUp={(event) => {
            event.stopPropagation();
            const box = boxRef.current;
            tryReleasePointerCapture(box, event.pointerId);
            if (!isDragging || manipRef.current) return;
            const nearest = box
              ? findNearestWordToken(box, event.clientX, event.clientY)
              : null;
            onFinishDrag(nearest?.tokenId, nearest?.rect);
          }}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => {
            event.stopPropagation();
            if (!canMovePosition) return;
            const targetWord = (event.target as HTMLElement | null)?.closest("[data-token-id]");
            if (!targetWord) {
              onUpdateLayout({ subtitleOffsetXPercent: 0 }, true);
            }
          }}
        >
          <div
            className="um-edge-handle um-edge-handle--left"
            data-resize-edge="left"
            title="Drag edge to resize subtitle width"
            onPointerDown={(event) => startResize("left", event)}
          />
          <div
            className="um-edge-handle um-edge-handle--right"
            data-resize-edge="right"
            title="Drag edge to resize subtitle width"
            onPointerDown={(event) => startResize("right", event)}
          />

          {onPreviousCue ? (
            <button
              type="button"
              className="um-nav-btn um-nav-btn--prev"
              aria-label="Previous phrase"
              title="Previous phrase (←)"
              onPointerDown={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                onPreviousCue();
              }}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
          ) : null}

          {cue.lines.map((line) => (
            <span key={line.lineIndex} className="um-sub-line">
              <span
                className={`um-sub-pill${
                  isTransparentBg ? " um-sub-pill--transparent" : ""
                }`}
                style={{ background: pillBackground }}
              >
                {line.tokens.map((token) => {
                  if (!token.isWord) {
                    return (
                      <span key={token.id} className="um-sep">
                        {token.raw}
                      </span>
                    );
                  }

                  const selected =
                    activeRange !== null &&
                    token.id >= activeRange[0] &&
                    token.id <= activeRange[1];

                  return (
                    <span
                      key={token.id}
                      data-token-id={token.id}
                      className={`um-word${selected ? " um-word--selected" : ""}`}
                    >
                      {token.raw}
                    </span>
                  );
                })}
              </span>
            </span>
          ))}

          {canTranslateCue && onTranslateCue ? (
            <button
              type="button"
              className={`um-translate-btn${
                !onNextCue ? " um-translate-btn--solo" : ""
              }${isFullCueSelected ? " um-translate-btn--active" : ""}`}
              aria-label="Translate full line"
              aria-pressed={isFullCueSelected}
              title="Translate full line"
              onPointerDown={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                const box = boxRef.current;
                if (box) {
                  onTranslateCue(toAnchor(box));
                }
              }}
            >
              <TranslateLineIcon size={16} />
            </button>
          ) : null}

          {onNextCue ? (
            <button
              type="button"
              className="um-nav-btn um-nav-btn--next"
              aria-label="Next phrase"
              title="Next phrase (→)"
              onPointerDown={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                onNextCue();
              }}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
