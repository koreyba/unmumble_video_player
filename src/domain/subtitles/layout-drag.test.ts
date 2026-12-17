import { describe, expect, it } from "vitest";
import {
  computeMovedPositionPercent,
  computeResizedWidthPercent,
  createResizeSession,
} from "./layout-drag";

describe("subtitle layout drag math", () => {
  it("expands smoothly from current maxWidthPercent when wrapped text is near the limit", () => {
    const session = createResizeSession({
      edge: "right",
      startX: 740,
      boxWidthPx: 470, // 47% vs 50% configured limit (within 6% snap tolerance)
      stageWidthPx: 1000,
      currentMaxWidthPercent: 50,
    });

    // No jitter update before moving >= 2px
    expect(computeResizedWidthPercent(session, 741)).toBeNull();

    // Dragging right edge +150px expands symmetrically by +30% (50% -> 80%)
    expect(computeResizedWidthPercent(session, 890)).toBe(80);
  });

  it("expands symmetrically when dragging the left edge outward", () => {
    const session = createResizeSession({
      edge: "left",
      startX: 250,
      boxWidthPx: 500,
      stageWidthPx: 1000,
      currentMaxWidthPercent: 50,
    });

    // Dragging left edge left by -100px expands symmetrically by +20% (50% -> 70%)
    expect(computeResizedWidthPercent(session, 150)).toBe(70);
  });

  it("shrinks a short single-line cue from its visible width without a dead zone, while expanding keeps the configured limit", () => {
    const session = createResizeSession({
      edge: "right",
      startX: 775,
      boxWidthPx: 550, // 55% visible vs 80% configured limit
      stageWidthPx: 1000,
      currentMaxWidthPercent: 80,
    });

    // Dragging inward by -50px shrinks immediately from 55% -> 45% (no dead zone from 80%)
    expect(computeResizedWidthPercent(session, 725)).toBe(45);

    // Dragging outward by +50px expands from 80% -> 90% (never accidentally shrinks to 65%)
    expect(computeResizedWidthPercent(session, 825)).toBe(90);
  });

  it("clamps resized width within [28, 98]", () => {
    const session = createResizeSession({
      edge: "right",
      startX: 500,
      boxWidthPx: 500,
      stageWidthPx: 1000,
      currentMaxWidthPercent: 50,
    });

    expect(computeResizedWidthPercent(session, 1200)).toBe(98);
    expect(computeResizedWidthPercent(session, 0)).toBe(28);
  });

  it("moves position and snaps X to center within tolerance", () => {
    const pos = computeMovedPositionPercent(
      {
        startX: 500,
        startY: 400,
        startBottomPercent: 10,
        startOffsetXPercent: 0,
        stageWidth: 1000,
        stageHeight: 500,
      },
      510, // +1% X -> snaps to 0
      350, // +10% bottom -> 20
    );

    expect(pos).toEqual({ subtitleBottomPercent: 20, subtitleOffsetXPercent: 0 });
  });
});
