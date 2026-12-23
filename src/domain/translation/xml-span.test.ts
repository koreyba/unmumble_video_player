import { describe, expect, it } from "vitest";
import {
  normalizeHighlightRanges,
  parseXmlHighlightedTranslation,
  wrapSpanWithXmlTag,
} from "./xml-span";

describe("xml-span", () => {
  it("wraps only the target span and escapes XML special characters", () => {
    const text = "Tom & Jerry <left> right now.";
    const start = text.indexOf("<left>");
    const wrapped = wrapSpanWithXmlTag(text, { start, end: text.length });
    expect(wrapped).toBe("Tom &amp; Jerry <um>&lt;left&gt; right now.</um>");
  });

  it("parses single and reordered multi-span <um> tags and decodes XML entities accurately", () => {
    const parsed = parseXmlHighlightedTranslation(
      "  <um>Мы</um> &amp; друзья завтра <um>уйдём!</um>  ",
    );
    expect(parsed.hadTags).toBe(true);
    expect(parsed.text).toBe("Мы & друзья завтра уйдём!");
    expect(
      parsed.highlightRanges.map((r) => parsed.text.slice(r.start, r.end)),
    ).toEqual(["Мы", "уйдём!"]);
  });

  it("trims whitespace inside <um> tags and drops highlights covering the entire translation", () => {
    const padded = parseXmlHighlightedTranslation(
      "Я сказал ему <um> свалить прямо сейчас. </um>",
    );
    expect(padded.highlightRanges.map((r) => padded.text.slice(r.start, r.end))).toEqual([
      "свалить прямо сейчас.",
    ]);

    const full = parseXmlHighlightedTranslation("<um>Привет, как дела?</um>");
    expect(full.hadTags).toBe(true);
    expect(full.highlightRanges).toEqual([]);
  });

  it("ignores malformed or missing tags and strips stray tags safely", () => {
    const missing = parseXmlHighlightedTranslation("Привет, мир!");
    expect(missing.hadTags).toBe(false);
    expect(missing.highlightRanges).toEqual([]);

    const malformed = parseXmlHighlightedTranslation("Привет <um>мир");
    expect(malformed.hadTags).toBe(false);
    expect(malformed.text).toBe("Привет мир");
    expect(malformed.highlightRanges).toEqual([]);
  });

  it("merges overlapping or adjacent ranges via normalizeHighlightRanges", () => {
    const text = "abcdefg";
    expect(
      normalizeHighlightRanges(text, [
        { start: 2, end: 4 },
        { start: 4, end: 6 },
      ]),
    ).toEqual([{ start: 2, end: 6 }]);
  });
});
