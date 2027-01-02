import { describe, expect, it } from "vitest";
import { pageTextChunks, vocabularyLimit } from "./page-text";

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
    expect(vocabularyLimit("x".repeat(240), "y".repeat(1000))).toBeNull();
    expect(vocabularyLimit("x".repeat(241), "y")).toEqual({ field: "phrase", limit: 240 });
    expect(vocabularyLimit("x", "y".repeat(1001))).toEqual({ field: "translation", limit: 1000 });
  });
});
