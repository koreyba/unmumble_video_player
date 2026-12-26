import { describe, expect, it } from "vitest";
import { pageTextChunks, vocabularyLimitMessage } from "./page-text";

describe("page text API limits", () => {
  it("uses whole sentences or words within the translation limit", () => {
    const phrase = "a".repeat(500);
    expect([...pageTextChunks(phrase)]).toEqual([phrase]);
    expect([...pageTextChunks(phrase + " word")]).toEqual([phrase, "word"]);
    expect([...pageTextChunks("First! Second. " + phrase)]).toEqual(["First! Second.", phrase]);
  });

  it("keeps surrogate pairs intact when splitting long words", () => {
    const text = "a".repeat(499) + "📖" + "b".repeat(600);
    const chunks = [...pageTextChunks(text)];
    expect(chunks.join("")).toBe(text);
    expect(chunks[1]?.startsWith("📖")).toBe(true);
    expect(chunks.every((chunk) => chunk.length <= 500)).toBe(true);
  });

  it("allows checks and saves only when both sides fit a practice card", () => {
    expect(vocabularyLimitMessage("x".repeat(240), "y".repeat(1000))).toBeNull();
    expect(vocabularyLimitMessage("x".repeat(241), "y")).toContain("240");
    expect(vocabularyLimitMessage("x", "y".repeat(1001))).toContain("1000");
  });
});
