import { describe, expect, it } from "vitest";
import {
  buildSentenceContext,
  buildSurroundingContext,
  extractSentenceFromText,
  sliceCueContextWindow,
} from "./context-window";

describe("context-window", () => {
  const cues = [
    { startTime: 1, endTime: 3, text: "Earlier scene far away." },
    { startTime: 20, endTime: 22, text: "I told him we should" },
    { startTime: 22.2, endTime: 24.5, text: "break it off right now." },
    { startTime: 25.0, endTime: 27.5, text: "He didn't take it well." },
    { startTime: 60, endTime: 63, text: "Much later scene." },
  ];

  it("combines previous, active, and next cues when gaps are within threshold", () => {
    const context = buildSurroundingContext(cues, 2, 2);
    expect(context).toBe(
      "I told him we should break it off right now. He didn't take it well.",
    );
  });

  it("omits distant cues from unrelated scenes", () => {
    const context = buildSurroundingContext(cues, 1, 1);
    expect(context).toBe("I told him we should break it off right now.");

    const lateContext = buildSurroundingContext(cues, 4, 4);
    expect(lateContext).toBe("Much later scene.");
  });

  it("falls back safely when total text exceeds maxChars", () => {
    const context = buildSurroundingContext(cues, 2, 2, 6, 48);
    expect(context).toBe("I told him we should break it off right now.");
  });
});

function requireWindow(
  cues: readonly { startTime: number; endTime: number; text: string }[],
  activeIndex: number,
) {
  const window = sliceCueContextWindow(cues, activeIndex, activeIndex);
  if (!window) throw new Error("Expected context window");
  return window;
}

describe("buildSentenceContext", () => {
  it("stitches a sentence split across adjacent cues without dragging neighboring sentences", () => {
    const cues = [
      { startTime: 1, endTime: 3, text: "Earlier scene." },
      { startTime: 20, endTime: 22, text: "I told him we should" },
      { startTime: 22.2, endTime: 24.5, text: "break it off right now." },
      { startTime: 25.0, endTime: 27.5, text: "He didn't take it well." },
    ];

    const fromSecondCue = buildSentenceContext(requireWindow(cues, 2), {
      selectedText: "break it off",
    });
    expect(fromSecondCue).toBe("I told him we should break it off right now.");

    const fromFirstCue = buildSentenceContext(requireWindow(cues, 1), {
      selectedText: "told",
    });
    expect(fromFirstCue).toBe("I told him we should break it off right now.");
  });

  it("isolates only the sentence containing the selected word when a cue has multiple sentences", () => {
    const cues = [
      { startTime: 5, endTime: 8, text: "Yeah, sure. Don't bother with it." },
    ];

    const result = buildSentenceContext(requireWindow(cues, 0), {
      selectedText: "bother",
    });
    expect(result).toBe("Don't bother with it.");
  });

  it("isolates a single speaker turn in dialogue cues and strips the leading dash", () => {
    const cues = [
      { startTime: 10, endTime: 12, text: "Previous narrator line" },
      {
        startTime: 12.2,
        endTime: 15,
        text: "- Did you hear that?\n- Yeah, it's eerie.",
      },
      { startTime: 15.2, endTime: 17, text: "- Let's get out of here." },
    ];

    const result = buildSentenceContext(requireWindow(cues, 1), {
      selectedText: "eerie",
    });
    expect(result).toBe("Yeah, it's eerie.");
  });

  it("handles abbreviations and multi-cue sentences spanning 3 cues", () => {
    const cues = [
      { startTime: 10, endTime: 12, text: "Dr. Smith said we shouldn't" },
      { startTime: 12.1, endTime: 14, text: "underestimate the risk" },
      {
        startTime: 14.2,
        endTime: 17,
        text: "when the storm hits. Let's leave.",
      },
    ];

    const result = buildSentenceContext(requireWindow(cues, 1), {
      selectedText: "underestimate",
    });
    expect(result).toBe(
      "Dr. Smith said we shouldn't underestimate the risk when the storm hits.",
    );
  });

  it("joins ellipsis continuations across cues cleanly", () => {
    const cues = [
      { startTime: 1, endTime: 3, text: "I thought..." },
      { startTime: 3.3, endTime: 5, text: "...maybe we should bail." },
    ];

    const result = buildSentenceContext(requireWindow(cues, 1), {
      selectedText: "bail",
    });
    expect(result).toBe("I thought... maybe we should bail.");
  });

  it("stitches adjacent cues for short fragments in unpunctuated auto-captions", () => {
    const cues = [
      { startTime: 10, endTime: 12, text: "and then we decided to" },
      { startTime: 12.1, endTime: 14, text: "scrap the whole plan" },
      { startTime: 14.2, endTime: 16, text: "because nobody agreed" },
    ];

    const result = buildSentenceContext(requireWindow(cues, 1), {
      selectedText: "scrap",
    });
    expect(result).toBe(
      "and then we decided to scrap the whole plan because nobody agreed",
    );
  });

  it("keeps already-long unpunctuated cues concise without pulling in neighbors", () => {
    const cues = [
      { startTime: 10, endTime: 12, text: "some earlier phrase before this" },
      {
        startTime: 12.1,
        endTime: 16,
        text: "we decided to scrap the whole plan because nobody really agreed with it",
      },
      { startTime: 16.2, endTime: 18, text: "and then everyone went home" },
    ];

    const result = buildSentenceContext(requireWindow(cues, 1), {
      selectedText: "scrap",
    });
    expect(result).toBe(
      "we decided to scrap the whole plan because nobody really agreed with it",
    );
  });

  it("trims overly long sentences around the selected term within maxChars", () => {
    const longSentence =
      "After spending nearly four hours arguing about every single tiny detail in the contract, the team finally decided to pull the plug on the whole proposal before the investor meeting started in the afternoon.";
    const result = extractSentenceFromText(longSentence, "pull the plug", 90);
    expect(result.length).toBeLessThanOrEqual(92);
    expect(result).toContain("pull the plug");
  });
});
