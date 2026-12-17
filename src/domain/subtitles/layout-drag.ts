import {
  clampSubtitleBottomPercent,
  clampSubtitleMaxWidth,
  clampSubtitleOffsetXPercent,
} from "../settings/preferences";

export type ResizeEdge = "left" | "right";

export interface ResizeSession {
  readonly edge: ResizeEdge;
  readonly startX: number;
  readonly shrinkBaseWidthPercent: number;
  readonly expandBaseWidthPercent: number;
  readonly stageWidth: number;
}

export interface MoveSession {
  readonly startX: number;
  readonly startY: number;
  readonly startBottomPercent: number;
  readonly startOffsetXPercent: number;
  readonly stageWidth: number;
  readonly stageHeight: number;
}

const RENDERED_WIDTH_SNAP_TOLERANCE_PERCENT = 6;
const DRAG_ACTIVATION_THRESHOLD_PX = 2;
const CENTER_SNAP_THRESHOLD_PERCENT = 1.5;

/**
 * Starts a symmetric horizontal resize session from either the left or right edge
 * of the subtitle box.
 *
 * When the rendered text is already close to the configured maxWidthPercent, both
 * shrinking and expanding start smoothly from maxWidthPercent (preventing any sudden
 * re-wrap jump on pointerdown). When the current cue is much shorter than maxWidthPercent,
 * dragging inward starts from the visible box width (no dead zone) while dragging outward
 * starts from maxWidthPercent (never accidentally shrinking the saved limit).
 */
export function createResizeSession(params: {
  readonly edge: ResizeEdge;
  readonly startX: number;
  readonly boxWidthPx: number;
  readonly stageWidthPx: number;
  readonly currentMaxWidthPercent: number;
}): ResizeSession {
  const stageWidth = Math.max(320, params.stageWidthPx);
  const clampedCurrent = clampSubtitleMaxWidth(params.currentMaxWidthPercent);

  if (params.boxWidthPx <= 0) {
    return {
      edge: params.edge,
      startX: params.startX,
      shrinkBaseWidthPercent: clampedCurrent,
      expandBaseWidthPercent: clampedCurrent,
      stageWidth,
    };
  }

  const renderedPercent = (params.boxWidthPx / stageWidth) * 100;
  const nearConfiguredLimit =
    renderedPercent >= clampedCurrent - RENDERED_WIDTH_SNAP_TOLERANCE_PERCENT;

  const shrinkBaseWidthPercent = nearConfiguredLimit
    ? clampedCurrent
    : clampSubtitleMaxWidth(renderedPercent);

  const expandBaseWidthPercent = Math.max(clampedCurrent, shrinkBaseWidthPercent);

  return {
    edge: params.edge,
    startX: params.startX,
    shrinkBaseWidthPercent,
    expandBaseWidthPercent,
    stageWidth,
  };
}

/**
 * Computes the next subtitleMaxWidthPercent during a resize drag, or null if the
 * pointer has not moved past the activation jitter threshold yet.
 */
export function computeResizedWidthPercent(
  session: ResizeSession,
  clientX: number,
): number | null {
  const signedDeltaPx =
    session.edge === "right" ? clientX - session.startX : session.startX - clientX;

  if (Math.abs(signedDeltaPx) < DRAG_ACTIVATION_THRESHOLD_PX) {
    return null;
  }

  const deltaPercent = ((signedDeltaPx * 2) / session.stageWidth) * 100;
  const baseWidthPercent =
    signedDeltaPx < 0
      ? session.shrinkBaseWidthPercent
      : session.expandBaseWidthPercent;

  return clampSubtitleMaxWidth(baseWidthPercent + deltaPercent);
}

/**
 * Computes the next subtitle position percentages during a move drag.
 */
export function computeMovedPositionPercent(
  session: MoveSession,
  clientX: number,
  clientY: number,
): { readonly subtitleBottomPercent: number; readonly subtitleOffsetXPercent: number } {
  const dxPercent = ((clientX - session.startX) / session.stageWidth) * 100;
  const dyPercent = ((session.startY - clientY) / session.stageHeight) * 100;
  const rawX = session.startOffsetXPercent + dxPercent;
  const snappedX = Math.abs(rawX) < CENTER_SNAP_THRESHOLD_PERCENT ? 0 : rawX;

  return {
    subtitleBottomPercent: clampSubtitleBottomPercent(
      session.startBottomPercent + dyPercent,
    ),
    subtitleOffsetXPercent: clampSubtitleOffsetXPercent(snappedX),
  };
}
