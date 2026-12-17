import { describe, expect, it } from "vitest";
import { LruTranslationCache } from "./cache";
import {
  DEEPL_FREE_HOST,
  DEEPL_PRO_HOST,
  buildTranslationCacheKey,
  normalizeTranslationContext,
  resolveDeepLBaseUrl,
} from "./deepl-routing";
import { findExactVocabularyMatch } from "../vocabulary/matching";

describe("translation & vocabulary domain", () => {
  it("routes :fx keys to DeepL Free and others to DeepL Pro", () => {
    expect(resolveDeepLBaseUrl("abc-123:fx")).toBe(DEEPL_FREE_HOST);
    expect(resolveDeepLBaseUrl("abc-123-pro")).toBe(DEEPL_PRO_HOST);
  });

  it("omits duplicate context when selection equals full line", () => {
    expect(normalizeTranslationContext("Give up", "give up")).toBe("");
    expect(normalizeTranslationContext("bark", "The dog's bark woke us.")).toBe(
      "The dog's bark woke us.",
    );
  });

  it("evicts least recently used entries in LruTranslationCache", () => {
    const cache = new LruTranslationCache(2);
    const k1 = buildTranslationCacheKey("bark", "dog bark", "RU");
    const k2 = buildTranslationCacheKey("run", "run out", "RU");
    const k3 = buildTranslationCacheKey("set", "set up", "RU");

    cache.set(k1, "лай");
    cache.set(k2, "бежать");
    expect(cache.get(k1)).toBe("лай");
    cache.set(k3, "установить");

    expect(cache.get(k1)).toBe("лай");
    expect(cache.get(k2)).toBeUndefined();
    expect(cache.get(k3)).toBe("установить");
  });

  it("matches existing Unmumble vocabulary case-insensitively", () => {
    const match = findExactVocabularyMatch("Give   Up", [
      { phraseId: "p1", text: "give up", translation: "сдаваться", category: "to_learn" },
    ]);
    expect(match?.phraseId).toBe("p1");
  });
});
