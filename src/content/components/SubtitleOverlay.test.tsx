import { useState } from "react";
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { tokenizeSubtitleCue } from "../../domain/subtitles/tokenize";
import { OVERLAY_CSS } from "../overlay-styles";
import { SubtitleOverlay, type SubtitleLayoutPatch } from "./SubtitleOverlay";

function mockRect(
  el: Element,
  rect: { width: number; height: number; left: number; top: number },
) {
  return vi.spyOn(el, "getBoundingClientRect").mockReturnValue({
    width: rect.width,
    height: rect.height,
    left: rect.left,
    top: rect.top,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    x: rect.left,
    y: rect.top,
    toJSON: () => ({}),
  });
}

describe("SubtitleOverlay", () => {
  it("keeps maxWidth on .um-sub-box, expands from right edge with nav buttons inside frame, and never resets on release", () => {
    const cue = tokenizeSubtitleCue(
      "If a photon is directed through a plane\nwith two slits in it",
    );
    expect(cue.lines).toHaveLength(1);

    const patches: Array<{ patch: SubtitleLayoutPatch; persist: boolean }> = [];

    function StatefulHarness() {
      const [maxWidthPercent, setMaxWidthPercent] = useState(50);
      return (
        <SubtitleOverlay
          cue={cue}
          fontSizePx={24}
          bottomPercent={9}
          offsetXPercent={0}
          maxWidthPercent={maxWidthPercent}
          bgOpacityPercent={70}
          lookup={null}
          dragRange={null}
          isDragging={false}
          onTokenPointerDown={vi.fn()}
          onDragFocusToken={vi.fn()}
          onFinishDrag={vi.fn()}
          onPreviousCue={vi.fn()}
          onNextCue={vi.fn()}
          onUpdateLayout={(patch, persist) => {
            patches.push({ patch, persist });
            if (patch.subtitleMaxWidthPercent !== undefined) {
              setMaxWidthPercent(patch.subtitleMaxWidthPercent);
            }
          }}
        />
      );
    }

    const { container } = render(<StatefulHarness />);

    const stage = container.querySelector(".um-sub-stage");
    const box = container.querySelector<HTMLElement>(".um-sub-box");
    const rightHandle = container.querySelector('[data-resize-edge="right"]');
    if (!stage || !box || !rightHandle) {
      throw new Error("Expected subtitle overlay elements missing");
    }

    expect(box.style.maxWidth).toBe("50cqw");

    mockRect(stage, { width: 1000, height: 560, left: 0, top: 0 });
    mockRect(box, { width: 480, height: 60, left: 260, top: 440 });

    // Pointer down alone must NOT shrink or mutate width
    fireEvent.pointerDown(rightHandle, { button: 0, clientX: 740, pointerId: 1 });
    expect(patches).toHaveLength(0);
    expect(box.classList.contains("um-sub-box--resizing")).toBe(true);
    expect(box.style.maxWidth).toBe("50cqw");

    // Drag right edge outward by +150px (+30% symmetrical width: 50% -> 80%)
    fireEvent.pointerMove(window, { clientX: 890, pointerId: 1 });
    expect(box.style.maxWidth).toBe("80cqw");

    // Release and confirm persisted width stays at 80cqw without snapping back
    fireEvent.pointerUp(window, { clientX: 890, pointerId: 1 });
    expect(box.classList.contains("um-sub-box--resizing")).toBe(false);
    expect(box.style.maxWidth).toBe("80cqw");

    const finalPersisted = patches.find((entry) => entry.persist);
    expect(finalPersisted).toEqual({
      patch: { subtitleMaxWidthPercent: 80 },
      persist: true,
    });
  });

  it("expands symmetrically from the left edge and persists on pointercancel", () => {
    const cue = tokenizeSubtitleCue("A longer subtitle phrase that wraps across two lines");
    const patches: Array<{ patch: SubtitleLayoutPatch; persist: boolean }> = [];

    const { container } = render(
      <SubtitleOverlay
        cue={cue}
        fontSizePx={24}
        bottomPercent={9}
        offsetXPercent={0}
        maxWidthPercent={50}
        bgOpacityPercent={70}
        lookup={null}
        dragRange={null}
        isDragging={false}
        onTokenPointerDown={vi.fn()}
        onDragFocusToken={vi.fn()}
        onFinishDrag={vi.fn()}
        onPreviousCue={vi.fn()}
        onNextCue={vi.fn()}
        onUpdateLayout={(patch, persist) => patches.push({ patch, persist })}
      />,
    );

    const stage = container.querySelector(".um-sub-stage");
    const box = container.querySelector(".um-sub-box");
    const leftHandle = container.querySelector('[data-resize-edge="left"]');
    if (!stage || !box || !leftHandle) throw new Error("Expected elements missing");

    mockRect(stage, { width: 1000, height: 560, left: 0, top: 0 });
    mockRect(box, { width: 500, height: 60, left: 250, top: 440 });

    // Drag left edge outward (leftward) by 125px -> +25% symmetrical width (50% -> 75%)
    fireEvent.pointerDown(leftHandle, { button: 0, clientX: 250, pointerId: 3 });
    fireEvent.pointerMove(window, { clientX: 125, pointerId: 3 });
    fireEvent.pointerCancel(window, { clientX: 125, pointerId: 3 });

    const finalPersisted = patches.find((entry) => entry.persist);
    expect(finalPersisted).toEqual({
      patch: { subtitleMaxWidthPercent: 75 },
      persist: true,
    });
  });

  it("does not shrink or reset maxWidthPercent when clicking a resize handle without dragging", () => {
    const cue = tokenizeSubtitleCue("Okay.");
    const onUpdateLayout = vi.fn();

    const { container } = render(
      <SubtitleOverlay
        cue={cue}
        fontSizePx={24}
        bottomPercent={9}
        offsetXPercent={0}
        maxWidthPercent={82}
        bgOpacityPercent={70}
        lookup={null}
        dragRange={null}
        isDragging={false}
        onTokenPointerDown={vi.fn()}
        onDragFocusToken={vi.fn()}
        onFinishDrag={vi.fn()}
        onUpdateLayout={onUpdateLayout}
      />,
    );

    const stage = container.querySelector(".um-sub-stage");
    const box = container.querySelector(".um-sub-box");
    const rightHandle = container.querySelector('[data-resize-edge="right"]');
    if (!stage || !box || !rightHandle) throw new Error("Expected elements missing");

    mockRect(stage, { width: 1000, height: 560, left: 0, top: 0 });
    mockRect(box, { width: 140, height: 48, left: 430, top: 440 });

    fireEvent.pointerDown(rightHandle, { button: 0, clientX: 570, pointerId: 4 });
    fireEvent.pointerUp(window, { clientX: 570, pointerId: 4 });

    expect(onUpdateLayout).not.toHaveBeenCalled();
  });

  it("shrinks a shorter single-line cue smoothly from its rendered width without a dead zone", () => {
    const cue = tokenizeSubtitleCue("Before it hits its target...");
    const patches: Array<{ patch: SubtitleLayoutPatch; persist: boolean }> = [];

    const { container } = render(
      <SubtitleOverlay
        cue={cue}
        fontSizePx={24}
        bottomPercent={9}
        offsetXPercent={0}
        maxWidthPercent={80}
        bgOpacityPercent={70}
        lookup={null}
        dragRange={null}
        isDragging={false}
        onTokenPointerDown={vi.fn()}
        onDragFocusToken={vi.fn()}
        onFinishDrag={vi.fn()}
        onUpdateLayout={(patch, persist) => patches.push({ patch, persist })}
      />,
    );

    const stage = container.querySelector(".um-sub-stage");
    const box = container.querySelector(".um-sub-box");
    const rightHandle = container.querySelector('[data-resize-edge="right"]');
    if (!stage || !box || !rightHandle) throw new Error("Expected elements missing");

    mockRect(stage, { width: 1000, height: 560, left: 0, top: 0 });
    mockRect(box, { width: 550, height: 48, left: 225, top: 440 });

    // Drag right edge inward by -50px (-10% from rendered 55% -> 45%)
    fireEvent.pointerDown(rightHandle, { button: 0, clientX: 775, pointerId: 5 });
    fireEvent.pointerMove(window, { clientX: 725, pointerId: 5 });
    fireEvent.pointerUp(window, { clientX: 725, pointerId: 5 });

    const finalPersisted = patches.find((entry) => entry.persist);
    expect(finalPersisted).toEqual({
      patch: { subtitleMaxWidthPercent: 45 },
      persist: true,
    });
  });

  it("renders per-line text-hugging backdrop pills and keeps word selection free of layout-shifting font-weight changes", () => {
    const cue = tokenizeSubtitleCue(
      "If it's observed after it left the plane,\nbefore it hits its target...",
    );
    const { container } = render(
      <SubtitleOverlay
        cue={cue}
        fontSizePx={24}
        bottomPercent={9}
        offsetXPercent={0}
        maxWidthPercent={78}
        bgOpacityPercent={70}
        textColor="white"
        lookup={null}
        dragRange={null}
        isDragging={false}
        onTokenPointerDown={vi.fn()}
        onDragFocusToken={vi.fn()}
        onFinishDrag={vi.fn()}
        onUpdateLayout={vi.fn()}
      />,
    );

    const box = container.querySelector<HTMLElement>(".um-sub-box");
    const pill = container.querySelector<HTMLElement>(".um-sub-pill");
    if (!box || !pill) throw new Error("Expected subtitle box and backdrop pill");

    expect(box.style.background).toBe("");
    expect(pill.style.background).toContain("rgba(20, 20, 22, 0.7)");

    // CSS invariants:
    // 1. Per-line backdrop uses box-decoration-break: clone
    expect(OVERLAY_CSS).toContain("box-decoration-break: clone;");
    expect(OVERLAY_CSS).toContain("-webkit-box-decoration-break: clone;");
    // 2. Nav buttons are positioned inside .um-sub-box without changing layout width
    expect(OVERLAY_CSS).toContain(".um-nav-btn {\n  position: absolute;");
    // 3. Selecting words must NEVER alter font-weight (prevents line reflow / shrinking!)
    const selectedRuleMatch = OVERLAY_CSS.match(/\.um-word--selected\s*\{[^}]*\}/);
    expect(selectedRuleMatch).not.toBeNull();
    expect(selectedRuleMatch?.[0]).not.toContain("font-weight");
    expect(selectedRuleMatch?.[0]).not.toContain("font-size");
  });

  it("moves subtitle position vertically and horizontally when unfrozen and persists on release", () => {
    const cue = tokenizeSubtitleCue("Hold on.");
    const patches: Array<{ patch: SubtitleLayoutPatch; persist: boolean }> = [];

    const { container } = render(
      <SubtitleOverlay
        cue={cue}
        fontSizePx={24}
        bottomPercent={10}
        offsetXPercent={0}
        maxWidthPercent={78}
        bgOpacityPercent={70}
        positionFrozen={false}
        lookup={null}
        dragRange={null}
        isDragging={false}
        onTokenPointerDown={vi.fn()}
        onDragFocusToken={vi.fn()}
        onFinishDrag={vi.fn()}
        onUpdateLayout={(patch, persist) => patches.push({ patch, persist })}
      />,
    );

    const stage = container.querySelector(".um-sub-stage");
    const box = container.querySelector(".um-sub-box");
    if (!stage || !box) throw new Error("Expected elements missing");

    mockRect(stage, { width: 1000, height: 500, left: 0, top: 0 });

    // Drag empty padding of box upward by 50px (+10% bottom) and right by 100px (+10% X)
    fireEvent.pointerDown(box, { button: 0, clientX: 500, clientY: 400, pointerId: 2 });
    fireEvent.pointerMove(window, { clientX: 600, clientY: 350, pointerId: 2 });
    fireEvent.pointerUp(window, { clientX: 600, clientY: 350, pointerId: 2 });

    const finalPersisted = patches.find((entry) => entry.persist);
    expect(finalPersisted).toEqual({
      patch: { subtitleBottomPercent: 20, subtitleOffsetXPercent: 10 },
      persist: true,
    });
  });

  it("blocks drag-to-move when frozen by default while keeping edge resize enabled", () => {
    const cue = tokenizeSubtitleCue("Hold on.");
    const patches: Array<{ patch: SubtitleLayoutPatch; persist: boolean }> = [];

    const { container } = render(
      <SubtitleOverlay
        cue={cue}
        fontSizePx={24}
        bottomPercent={10}
        offsetXPercent={12}
        maxWidthPercent={50}
        bgOpacityPercent={70}
        lookup={null}
        dragRange={null}
        isDragging={false}
        onTokenPointerDown={vi.fn()}
        onDragFocusToken={vi.fn()}
        onFinishDrag={vi.fn()}
        onUpdateLayout={(patch, persist) => patches.push({ patch, persist })}
      />,
    );

    const stage = container.querySelector(".um-sub-stage");
    const box = container.querySelector(".um-sub-box");
    const rightHandle = container.querySelector('[data-resize-edge="right"]');
    if (!stage || !box || !rightHandle) throw new Error("Expected elements missing");

    mockRect(stage, { width: 1000, height: 500, left: 0, top: 0 });
    mockRect(box, { width: 500, height: 60, left: 250, top: 400 });

    // Default frozen state: dragging or double-clicking the box must NOT move it
    expect(box.classList.contains("um-sub-box--frozen")).toBe(true);
    fireEvent.pointerDown(box, { button: 0, clientX: 500, clientY: 400, pointerId: 7 });
    fireEvent.pointerMove(window, { clientX: 620, clientY: 320, pointerId: 7 });
    fireEvent.pointerUp(window, { clientX: 620, clientY: 320, pointerId: 7 });
    fireEvent.doubleClick(box);
    expect(patches).toHaveLength(0);

    // Resizing via right edge still works while frozen
    fireEvent.pointerDown(rightHandle, { button: 0, clientX: 750, pointerId: 8 });
    fireEvent.pointerMove(window, { clientX: 850, pointerId: 8 });
    fireEvent.pointerUp(window, { clientX: 850, pointerId: 8 });

    const finalPersisted = patches.find((entry) => entry.persist);
    expect(finalPersisted).toEqual({
      patch: { subtitleMaxWidthPercent: 70 },
      persist: true,
    });
  });

  it("mounts prev/next buttons inside .um-sub-box so hover stays active and rapid double-clicks do not reset X offset", () => {
    const cue = tokenizeSubtitleCue("Hello world");
    const onPreviousCue = vi.fn();
    const onNextCue = vi.fn();
    const onUpdateLayout = vi.fn();

    const { container, getByLabelText } = render(
      <SubtitleOverlay
        cue={cue}
        fontSizePx={24}
        bottomPercent={10}
        offsetXPercent={12}
        maxWidthPercent={78}
        bgOpacityPercent={70}
        lookup={null}
        dragRange={null}
        isDragging={false}
        onTokenPointerDown={vi.fn()}
        onDragFocusToken={vi.fn()}
        onFinishDrag={vi.fn()}
        onUpdateLayout={onUpdateLayout}
        onPreviousCue={onPreviousCue}
        onNextCue={onNextCue}
      />,
    );

    const box = container.querySelector(".um-sub-box");
    const prevBtn = getByLabelText("Previous phrase");
    const nextBtn = getByLabelText("Next phrase");
    if (!box) throw new Error("Expected .um-sub-box");

    // Both buttons live directly inside the frame so moving around inside the frame never hides them
    expect(box.contains(prevBtn)).toBe(true);
    expect(box.contains(nextBtn)).toBe(true);

    // Rapid multiple clicks + double-click must step cleanly without triggering box move or X reset
    fireEvent.pointerDown(prevBtn, { button: 0 });
    fireEvent.click(prevBtn);
    fireEvent.click(prevBtn);
    fireEvent.doubleClick(prevBtn);
    fireEvent.click(nextBtn);

    expect(onPreviousCue).toHaveBeenCalledTimes(2);
    expect(onNextCue).toHaveBeenCalledTimes(1);
    expect(onUpdateLayout).not.toHaveBeenCalled();
  });

  it("renders a hover-only translate full line button inside .um-sub-box beside Next and invokes onTranslateCue without moving the box", () => {
    const cue = tokenizeSubtitleCue("SHELDON: You know, I've been thinking\nabout time travel again.");
    const onTranslateCue = vi.fn();
    const onUpdateLayout = vi.fn();
    const firstToken = cue.wordTokens[0];
    const lastToken = cue.wordTokens[cue.wordTokens.length - 1];
    if (!firstToken || !lastToken) throw new Error("Expected tokenized words");
    const firstId = firstToken.id;
    const lastId = lastToken.id;

    const { container, getByLabelText, rerender } = render(
      <SubtitleOverlay
        cue={cue}
        fontSizePx={24}
        bottomPercent={10}
        offsetXPercent={12}
        maxWidthPercent={78}
        bgOpacityPercent={70}
        positionFrozen={false}
        lookup={null}
        dragRange={null}
        isDragging={false}
        onTokenPointerDown={vi.fn()}
        onDragFocusToken={vi.fn()}
        onFinishDrag={vi.fn()}
        onUpdateLayout={onUpdateLayout}
        onTranslateCue={onTranslateCue}
        onPreviousCue={vi.fn()}
        onNextCue={vi.fn()}
      />,
    );

    const box = container.querySelector<HTMLElement>(".um-sub-box");
    const translateBtn = getByLabelText("Translate full line");
    if (!box) throw new Error("Expected .um-sub-box");

    expect(box.contains(translateBtn)).toBe(true);
    expect(box.classList.contains("um-sub-box--with-translate")).toBe(true);
    expect(translateBtn.getAttribute("aria-pressed")).toBe("false");
    expect(OVERLAY_CSS).toContain(".um-translate-btn {\n  position: absolute;");
    expect(OVERLAY_CSS).toContain(".um-sub-box:hover .um-translate-btn");

    mockRect(box, { width: 640, height: 96, left: 200, top: 480 });

    fireEvent.pointerDown(translateBtn, { button: 0 });
    fireEvent.click(translateBtn);
    fireEvent.doubleClick(translateBtn);

    expect(onTranslateCue).toHaveBeenCalledTimes(1);
    expect(onTranslateCue).toHaveBeenCalledWith({
      left: 200,
      top: 480,
      width: 640,
      height: 96,
    });
    expect(onUpdateLayout).not.toHaveBeenCalled();

    // Active state reflects when the whole cue range is selected
    rerender(
      <SubtitleOverlay
        cue={cue}
        fontSizePx={24}
        bottomPercent={10}
        offsetXPercent={12}
        maxWidthPercent={78}
        bgOpacityPercent={70}
        positionFrozen={false}
        lookup={{
          term: cue.contextSentence,
          contextSentence: cue.contextSentence,
          surroundingContext: cue.contextSentence,
          translationContext: cue.contextSentence,
          startTokenId: firstId,
          endTokenId: lastId,
          anchor: { left: 200, top: 480, width: 640, height: 96 },
          mode: "full_line",
          translationStatus: "ready",
          translation: "перевод",
          translationError: null,
          lineTranslationStatus: "idle",
          lineTranslation: "",
          lineTranslationError: null,
          unmumbleStatus: "ready",
          unmumbleError: null,
        }}
        dragRange={null}
        isDragging={false}
        onTokenPointerDown={vi.fn()}
        onDragFocusToken={vi.fn()}
        onFinishDrag={vi.fn()}
        onUpdateLayout={onUpdateLayout}
        onTranslateCue={onTranslateCue}
        onPreviousCue={vi.fn()}
        onNextCue={vi.fn()}
      />,
    );

    expect(translateBtn.getAttribute("aria-pressed")).toBe("true");
    expect(translateBtn.classList.contains("um-translate-btn--active")).toBe(true);
    // Full-line mode keeps subtitle words clean without per-word selection blocks
    expect(container.querySelectorAll(".um-word--selected")).toHaveLength(0);
  });

  it("omits the translate full line button for non-word cues", () => {
    const cue = tokenizeSubtitleCue("♪ ♪");
    const { queryByLabelText } = render(
      <SubtitleOverlay
        cue={cue}
        fontSizePx={24}
        bottomPercent={10}
        offsetXPercent={0}
        maxWidthPercent={78}
        bgOpacityPercent={70}
        lookup={null}
        dragRange={null}
        isDragging={false}
        onTokenPointerDown={vi.fn()}
        onDragFocusToken={vi.fn()}
        onFinishDrag={vi.fn()}
        onUpdateLayout={vi.fn()}
        onTranslateCue={vi.fn()}
      />,
    );

    expect(queryByLabelText("Translate full line")).toBeNull();
  });

  it("positions the translate button in solo mode when onNextCue is not provided", () => {
    const cue = tokenizeSubtitleCue("Hello world.");
    const { container, getByLabelText } = render(
      <SubtitleOverlay
        cue={cue}
        fontSizePx={24}
        bottomPercent={10}
        offsetXPercent={0}
        maxWidthPercent={78}
        bgOpacityPercent={70}
        lookup={null}
        dragRange={null}
        isDragging={false}
        onTokenPointerDown={vi.fn()}
        onDragFocusToken={vi.fn()}
        onFinishDrag={vi.fn()}
        onUpdateLayout={vi.fn()}
        onTranslateCue={vi.fn()}
      />,
    );

    const box = container.querySelector(".um-sub-box");
    const translateBtn = getByLabelText("Translate full line");
    expect(box?.classList.contains("um-sub-box--with-translate")).toBe(false);
    expect(translateBtn.classList.contains("um-translate-btn--solo")).toBe(true);
  });
});
