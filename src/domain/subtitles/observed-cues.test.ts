import { describe, expect, it } from "vitest";
import { recordObservedDomCue } from "./observed-cues";

describe("recordObservedDomCue", () => {
  it("records distinct phrases in chronological order and deduplicates ongoing samples", () => {
    const r1 = recordObservedDomCue([], "Twenty-six across is MCM.", 10.0);
    expect(r1.cues).toHaveLength(1);
    expect(r1.cue.startTime).toBe(10.0);

    // Same phrase still on screen 1.2s later -> updates endTime without duplicating
    const r2 = recordObservedDomCue(r1.cues, "Twenty-six across is MCM.", 11.2);
    expect(r2.cues).toHaveLength(1);
    expect(r2.cue.startTime).toBe(10.0);
    expect(r2.cue.endTime).toBeCloseTo(11.7, 2);

    // Next phrase appears at 13.0s
    const r3 = recordObservedDomCue(r2.cues, "Next line please.", 13.0);
    expect(r3.cues).toHaveLength(2);
    expect(r3.index).toBe(1);
    expect(r3.cues[1]?.startTime).toBe(13.0);

    // Replaying earlier phrase at 10.1s reuses existing entry instead of duplicating
    const r4 = recordObservedDomCue(r3.cues, "Twenty-six across is MCM.", 10.1);
    expect(r4.cues).toHaveLength(2);
    expect(r4.index).toBe(0);
    expect(r4.cue.startTime).toBe(10.0);
  });
});
