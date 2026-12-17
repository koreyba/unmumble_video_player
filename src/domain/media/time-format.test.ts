import { describe, expect, it } from "vitest";
import { clampNumber, computeProgressRatio, formatTimestamp } from "./time-format";

describe("time-format", () => {
  it("formats seconds under one hour as m:ss", () => {
    expect(formatTimestamp(0)).toBe("0:00");
    expect(formatTimestamp(5.9)).toBe("0:05");
    expect(formatTimestamp(65)).toBe("1:05");
    expect(formatTimestamp(3599)).toBe("59:59");
  });

  it("formats durations of one hour or more as h:mm:ss", () => {
    expect(formatTimestamp(3600)).toBe("1:00:00");
    expect(formatTimestamp(3661)).toBe("1:01:01");
  });

  it("handles negative or non-finite values safely", () => {
    expect(formatTimestamp(-10)).toBe("0:00");
    expect(formatTimestamp(Number.NaN)).toBe("0:00");
    expect(clampNumber(Number.POSITIVE_INFINITY, 0, 100)).toBe(0);
    expect(computeProgressRatio(50, 0)).toBe(0);
    expect(computeProgressRatio(150, 100)).toBe(1);
  });
});
