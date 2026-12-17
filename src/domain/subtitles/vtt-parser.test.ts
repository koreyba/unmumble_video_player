import { describe, expect, it } from "vitest";
import { findActiveCueAtTime, parseSubtitleFile } from "./vtt-parser";

describe("vtt-parser", () => {
  it("parses WebVTT cues with headers and alignment settings", () => {
    const sample = `WEBVTT

00:01.500 --> 00:04.250 align:center
Money, and give you
all the revenue?

NOTE ignored comment

00:05.000 --> 00:08.000
Let's make a deal.`;

    const cues = parseSubtitleFile(sample);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toEqual({
      startTime: 1.5,
      endTime: 4.25,
      text: "Money, and give you\nall the revenue?",
    });
    expect(findActiveCueAtTime(cues, 2.0)?.text).toContain("revenue?");
    expect(findActiveCueAtTime(cues, 4.5)).toBeNull();
  });

  it("parses standard SRT cues with comma milliseconds and numeric indices", () => {
    const sample = `1\r\n00:00:10,200 --> 00:00:12,800\r\nNever give up.\r\n\r\n2\r\n00:00:13,000 --> 00:00:15,000\r\nHold on!`;
    const cues = parseSubtitleFile(sample);
    expect(cues).toHaveLength(2);
    expect(cues[0]?.startTime).toBeCloseTo(10.2, 3);
    expect(cues[1]?.text).toBe("Hold on!");
  });
});
