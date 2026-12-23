import { describe, expect, it } from "vitest";
import {
  findTranslatedHighlightRange,
  resolveOnScreenSegment,
} from "./segment-alignment";

describe("resolveOnScreenSegment", () => {
  it("reports no added context when the full sentence matches the on-screen cue", () => {
    const result = resolveOnScreenSegment(
      "You know, I've been thinking about time travel again.",
      "You know, I've been thinking\nabout time travel again.",
    );
    expect(result.hasAddedContext).toBe(false);
    expect(result.segment).toBe("You know, I've been thinking about time travel again.");
  });

  it("ignores dialogue dashes when comparing a dialogue cue with its context sentence", () => {
    const result = resolveOnScreenSegment(
      "Did you hear that? Yeah, it's eerie.",
      "- Did you hear that?\n- Yeah, it's eerie.",
    );
    expect(result.hasAddedContext).toBe(false);
  });

  it("reports no added context when contextSentence is a sub-sentence strictly inside the cue", () => {
    const result = resolveOnScreenSegment(
      "Don't bother with it.",
      "Yeah, sure. Don't bother with it.",
    );
    expect(result.hasAddedContext).toBe(false);
  });

  it("extracts the trailing on-screen fragment when preceding context was stitched", () => {
    const result = resolveOnScreenSegment(
      "I told him we should bail right now.",
      "bail right now.",
    );
    expect(result.hasAddedContext).toBe(true);
    expect(result.segment).toBe("bail right now.");
    expect(result.startRatio).toBeGreaterThan(0.4);
    expect(result.endRatio).toBe(1);
  });

  it("extracts the leading on-screen fragment when following context was stitched", () => {
    const result = resolveOnScreenSegment(
      "I told him we should bail right now.",
      "I told him we should",
    );
    expect(result.hasAddedContext).toBe(true);
    expect(result.segment).toBe("I told him we should");
    expect(result.startRatio).toBe(0);
    expect(result.endRatio).toBeLessThan(0.7);
  });

  it("extracts the middle on-screen fragment when both prefix and suffix were stitched", () => {
    const result = resolveOnScreenSegment(
      "Dr. Smith said we shouldn't underestimate the risk when the storm hits.",
      "underestimate the risk",
    );
    expect(result.hasAddedContext).toBe(true);
    expect(result.segment).toBe("underestimate the risk");
    expect(result.startRatio).toBeGreaterThan(0.2);
    expect(result.endRatio).toBeLessThan(0.8);
  });

  it("handles overlap when a multi-sentence cue also pulled in a neighbor cue", () => {
    const result = resolveOnScreenSegment(
      "I told him we should bail right now.",
      "bail right now. He didn't listen.",
    );
    expect(result.hasAddedContext).toBe(true);
    expect(result.segment).toBe("bail right now.");
  });
});

function sliceHighlight(
  full: string,
  segment: string,
  positionHint?: { readonly startRatio: number; readonly endRatio: number },
): string | null {
  const range = findTranslatedHighlightRange(full, segment, positionHint);
  return range ? full.slice(range.start, range.end) : null;
}

describe("findTranslatedHighlightRange", () => {
  it("highlights an exact trailing Russian fragment including sentence-ending punctuation", () => {
    const full = "Я сказал ему, что нам нужно свалить прямо сейчас.";
    expect(
      sliceHighlight(full, "свалить прямо сейчас.", {
        startRatio: 0.57,
        endRatio: 1,
      }),
    ).toBe("свалить прямо сейчас.");
  });

  it("highlights a middle fragment case-insensitively and ignores ё/е differences", () => {
    const full = "Доктор Смит сказал, что нам не стоит недооценивать риск, когда разразится буря.";
    expect(
      sliceHighlight(full, "недооценивать риск", {
        startRatio: 0.35,
        endRatio: 0.7,
      }),
    ).toBe("недооценивать риск");
  });

  it("tolerates Russian inflection changes and inserted particles via DP alignment", () => {
    const full = "Если бы ты не рассказал мне об этой безумной сделке вчера.";
    expect(
      sliceHighlight(full, "эта безумная сделка вчера.", {
        startRatio: 0.5,
        endRatio: 1,
      }),
    ).toBe("безумной сделке вчера.");
  });

  it("uses position hint to disambiguate repeated phrases", () => {
    const full = "Если хочешь пойти туда, ты можешь пойти туда сейчас.";
    const range = findTranslatedHighlightRange(full, "пойти туда", {
      startRatio: 0.7,
      endRatio: 0.9,
    });
    expect(range).not.toBeNull();
    expect(range?.start ?? 0).toBeGreaterThan(25);
    expect(range ? full.slice(range.start, range.end) : null).toBe("пойти туда");
  });

  it("handles spaceless scripts via substring fallback", () => {
    const full = "雨が止んだら出発します。";
    expect(
      sliceHighlight(full, "出発します", {
        startRatio: 0.5,
        endRatio: 1,
      }),
    ).toBe("出発します");
  });

  it("returns null when the translation diverges or covers the entire string", () => {
    expect(
      findTranslatedHighlightRange(
        "Я передумал и ушёл домой.",
        "совершенно другой текст",
      ),
    ).toBeNull();
    expect(
      findTranslatedHighlightRange(
        "Привет, как дела?",
        "Привет, как дела?",
      ),
    ).toBeNull();
  });

  it("treats ё and е identically", () => {
    const full = "Он всё ещё ждёт твоего ответа.";
    expect(
      sliceHighlight(full, "все еще ждет", {
        startRatio: 0.1,
        endRatio: 0.5,
      }),
    ).toBe("всё ещё ждёт");
  });

  it("highlights correctly when Russian word order changes inside the active clause", () => {
    const full = "Зачем ты вообще сюда сегодня пришёл?";
    const range = findTranslatedHighlightRange(full, {
      prefixTranslation: "Зачем ты вообще",
      activeTranslation: "пришёл сюда сегодня?",
    });
    expect(range ? full.slice(range.start, range.end) : null).toBe(
      "сюда сегодня пришёл?",
    );
  });

  it("pins boundaries from the neighbor piece when the active verb is translated differently", () => {
    const full = "Я не позволю тебе это сделать.";
    const range = findTranslatedHighlightRange(full, {
      activeTranslation: "Я не собираюсь",
      suffixTranslation: "позволить тебе сделать это.",
    });
    expect(range ? full.slice(range.start, range.end) : null).toBe("Я не");
  });

  it("matches Russian preposition variants (о/об) and inflection in 2-part partition", () => {
    const full = "Если бы ты не рассказал мне об этой безумной сделке вчера.";
    const range = findTranslatedHighlightRange(full, {
      prefixTranslation: "Если бы ты не рассказал мне о",
      activeTranslation: "той безумной сделке вчера.",
    });
    expect(range ? full.slice(range.start, range.end) : null).toBe(
      "этой безумной сделке вчера.",
    );
  });

  it("detects globally swapped clauses using clause-boundary bonus", () => {
    const full = "Мы уйдём, когда кончится дождь.";
    const range = findTranslatedHighlightRange(full, {
      activeTranslation: "Когда кончится дождь,",
      suffixTranslation: "мы уйдём.",
    });
    expect(range ? full.slice(range.start, range.end) : null).toBe(
      "когда кончится дождь.",
    );
  });

  it("solves 3-part partitions accurately and handles missing active translation", () => {
    const full =
      "Доктор Смит сказал, что нам не стоит недооценивать риск, когда разразится буря.";
    const range = findTranslatedHighlightRange(full, {
      prefixTranslation: "Доктор Смит сказал, что нам не стоит",
      activeTranslation: "недооценивать риск",
      suffixTranslation: "когда разразится буря.",
    });
    expect(range ? full.slice(range.start, range.end) : null).toBe(
      "недооценивать риск",
    );

    const withoutActive = findTranslatedHighlightRange(full, {
      prefixTranslation: "Доктор Смит сказал, что нам не стоит",
      activeTranslation: null,
      suffixTranslation: "когда разразится буря.",
    });
    expect(withoutActive ? full.slice(withoutActive.start, withoutActive.end) : null).toBe(
      "недооценивать риск",
    );
  });
});
