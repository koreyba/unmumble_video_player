import type { VocabularySearchMatch } from "../../ports/vocabulary-provider";

export function normalizeVocabularyKey(phrase: string): string {
  return phrase.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

export function findExactVocabularyMatch(
  term: string,
  candidates: readonly VocabularySearchMatch[],
): VocabularySearchMatch | null {
  const target = normalizeVocabularyKey(term);
  if (!target) return null;

  for (const candidate of candidates) {
    if (normalizeVocabularyKey(candidate.text) === target) {
      return candidate;
    }
  }
  return null;
}
