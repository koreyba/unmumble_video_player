import { describe, expect, it } from "vitest";
import {
  findNextCueTarget,
  findNextCueTime,
  findPreviousCueTarget,
  findPreviousCueTime,
  findRepeatCueTime,
} from "./cue-navigation";

describe("cue-navigation", () => {
  const cues = [
    { startTime: 2.0, endTime: 4.5, text: "First line." },
    { startTime: 6.0, endTime: 8.5, text: "Second line." },
    { startTime: 12.0, endTime: 15.0, text: "Third line." },
  ];

  it("repeats the active cue or the most recently spoken cue in a gap", () => {
    expect(findRepeatCueTime(cues, 7.2)).toBeCloseTo(5.96, 2);
    expect(findRepeatCueTime(cues, 10.0)).toBeCloseTo(5.96, 2);
    expect(findRepeatCueTime([], 5)).toBeNull();
  });

  it("steps to the previous cue when inside a cue, and replays recent cue when in a gap", () => {
    // Inside cue 2 (12..15) -> jumps to cue 1 (6.0)
    expect(findPreviousCueTime(cues, 13.0)).toBeCloseTo(5.96, 2);
    // Rapid second Left right after jumping to cue 1 (5.96) -> jumps to cue 0 (2.0)
    expect(findPreviousCueTime(cues, 5.96)).toBeCloseTo(1.96, 2);
    // In a silence gap after cue 1 ended (10.0) -> replays cue 1 (6.0)
    expect(findPreviousCueTime(cues, 10.0)).toBeCloseTo(5.96, 2);
  });

  it("jumps cleanly to the next subtitle cue", () => {
    expect(findNextCueTime(cues, 3.0)).toBeCloseTo(5.96, 2);
    expect(findNextCueTime(cues, 6.0)).toBeCloseTo(11.96, 2);
    expect(findNextCueTime(cues, 13.0)).toBeNull();
  });

  it("supports rapid consecutive stepping using activeStepIndex even before video.currentTime catches up", () => {
    // Start at cue 2 -> first click steps to index 1
    const step1 = findPreviousCueTarget(cues, 13.0, null);
    expect(step1?.index).toBe(1);
    expect(step1?.cue.text).toBe("Second line.");

    // Second click arrives while video.currentTime is still 13.0 -> steps to index 0
    const step2 = findPreviousCueTarget(cues, 13.0, step1?.index);
    expect(step2?.index).toBe(0);
    expect(step2?.cue.text).toBe("First line.");

    // Forward click steps immediately back to index 1
    const stepForward = findNextCueTarget(cues, 13.0, step2?.index);
    expect(stepForward?.index).toBe(1);
    expect(stepForward?.cue.text).toBe("Second line.");
  });
});
