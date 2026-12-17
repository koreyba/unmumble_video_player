import { describe, expect, it } from "vitest";
import { reflowSubtitleLines, sanitizeSubtitleText } from "./sanitize";
import {
  extractPhraseFromTokenRange,
  normalizeLookupTerm,
  tokenizeSubtitleCue,
} from "./tokenize";

describe("subtitles sanitize and tokenize", () => {
  it("strips ASS override tags, HTML italics, and converts \\N to newlines", () => {
    const raw = "{\\an8\\i1}<i>Never</i> give up\\Non {\\b1}it.{\\b0}";
    expect(sanitizeSubtitleText(raw)).toBe("Never give up\non it.");
  });

  it("reflows soft multi-line cues into continuous text while preserving speaker dialogues", () => {
    expect(
      reflowSubtitleLines("If a photon is directed through a plane\nwith two slits in it"),
    ).toBe("If a photon is directed through a plane with two slits in it");

    expect(reflowSubtitleLines("- Wait a second.\n- No, listen.")).toBe(
      "- Wait a second.\n- No, listen.",
    );
  });

  it("preserves contractions and hyphenated words while separating punctuation", () => {
    const cue = tokenizeSubtitleCue("I don't, really, want a well-known excuse!");
    const words = cue.wordTokens.map((t) => t.normalized);
    expect(words).toEqual(["I", "don't", "really", "want", "a", "well-known", "excuse"]);
    expect(cue.contextSentence).toBe("I don't, really, want a well-known excuse!");
  });

  it("extracts contiguous multi-word phrases across tokens and across line breaks", () => {
    const cue = tokenizeSubtitleCue("We should look\nforward to it.");
    const lookToken = cue.wordTokens.find((t) => t.normalized === "look");
    const toToken = cue.wordTokens.find((t) => t.normalized === "to");
    if (!lookToken || !toToken) {
      throw new Error("Expected tokens were not found");
    }

    expect(extractPhraseFromTokenRange(cue, lookToken.id, toToken.id)).toBe("look forward to");
    expect(extractPhraseFromTokenRange(cue, toToken.id, lookToken.id)).toBe("look forward to");
  });

  it("normalizes curly apostrophes and strips edge punctuation", () => {
    expect(normalizeLookupTerm("“don’t,”")).toBe("don't");
  });
});
