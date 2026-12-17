import { describe, expect, it } from "vitest";
import { buildSurroundingContext } from "./context-window";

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
