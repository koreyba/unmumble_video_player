import {
  collapseSubtitleContext,
  reflowSubtitleLines,
  sanitizeSubtitleText,
} from "./sanitize";

export interface SubtitleToken {
  readonly id: number;
  readonly lineIndex: number;
  readonly raw: string;
  readonly normalized: string;
  readonly isWord: boolean;
}

export interface TokenizedSubtitleLine {
  readonly lineIndex: number;
  readonly tokens: readonly SubtitleToken[];
}

export interface TokenizedSubtitleCue {
  readonly rawText: string;
  readonly contextSentence: string;
  readonly lines: readonly TokenizedSubtitleLine[];
  readonly wordTokens: readonly SubtitleToken[];
}

// Matches words including internal apostrophes/curly apostrophes and internal hyphens,
// or non-word runs (whitespace/punctuation) as separate tokens so original spacing is preserved.
const WORD_OR_SEPARATOR_PATTERN =
  /([\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*)|([^\p{L}\p{N}]+)/gu;

const EDGE_PUNCTUATION_PATTERN = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

export function normalizeLookupTerm(raw: string): string {
  return raw
    .normalize("NFC")
    .replaceAll("’", "'")
    .replace(/\s+/g, " ")
    .trim()
    .replace(EDGE_PUNCTUATION_PATTERN, "")
    .trim();
}

export function tokenizeSubtitleCue(rawText: string): TokenizedSubtitleCue {
  const sanitized = sanitizeSubtitleText(rawText);
  const contextSentence = collapseSubtitleContext(sanitized);

  if (!sanitized) {
    return { rawText, contextSentence: "", lines: [], wordTokens: [] };
  }

  const flowed = reflowSubtitleLines(sanitized);
  const lines: TokenizedSubtitleLine[] = [];
  const wordTokens: SubtitleToken[] = [];
  let nextId = 0;

  const rawLines = flowed.split("\n");
  for (let lineIndex = 0; lineIndex < rawLines.length; lineIndex += 1) {
    const lineText = rawLines[lineIndex] ?? "";
    const tokens: SubtitleToken[] = [];

    for (const match of lineText.matchAll(WORD_OR_SEPARATOR_PATTERN)) {
      const wordMatch = match[1];
      const separatorMatch = match[2];

      if (wordMatch !== undefined) {
        const token: SubtitleToken = {
          id: nextId,
          lineIndex,
          raw: wordMatch,
          normalized: normalizeLookupTerm(wordMatch),
          isWord: true,
        };
        nextId += 1;
        tokens.push(token);
        wordTokens.push(token);
      } else if (separatorMatch !== undefined) {
        const token: SubtitleToken = {
          id: nextId,
          lineIndex,
          raw: separatorMatch,
          normalized: "",
          isWord: false,
        };
        nextId += 1;
        tokens.push(token);
      }
    }

    lines.push({ lineIndex, tokens });
  }

  return { rawText, contextSentence, lines, wordTokens };
}

export function extractPhraseFromTokenRange(
  cue: TokenizedSubtitleCue,
  anchorTokenId: number,
  focusTokenId: number,
): string {
  const startId = Math.min(anchorTokenId, focusTokenId);
  const endId = Math.max(anchorTokenId, focusTokenId);

  const pieces: string[] = [];
  let previousLineIndex: number | null = null;

  for (const line of cue.lines) {
    for (const token of line.tokens) {
      if (token.id < startId || token.id > endId) continue;
      if (previousLineIndex !== null && token.lineIndex !== previousLineIndex) {
        pieces.push(" ");
      }
      pieces.push(token.raw);
      previousLineIndex = token.lineIndex;
    }
  }

  return normalizeLookupTerm(pieces.join(""));
}
