import { collapseSubtitleContext, sanitizeSubtitleText } from "../subtitles/sanitize";

export interface TextHighlightRange {
  readonly start: number;
  readonly end: number;
}

export interface OnScreenSegmentResult {
  readonly hasAddedContext: boolean;
  readonly prefix: string;
  readonly segment: string;
  readonly suffix: string;
  readonly span: TextHighlightRange;
  readonly startRatio: number;
  readonly endRatio: number;
}

export interface PartitionTranslations {
  readonly prefixTranslation?: string | null;
  readonly activeTranslation?: string | null;
  readonly suffixTranslation?: string | null;
}

interface IndexedToken {
  readonly start: number;
  readonly end: number;
  readonly norm: string;
}

const WORD_TOKEN_PATTERN = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const TRAILING_EDGE_PUNCTUATION = /^[.!?…"”’»)\]]+/;
const TERMINAL_PUNCTUATION_END = /[.!?…][)"”’»\]]*$/;
const LEADING_OPEN_PUNCTUATION = /[«"“([]$/;
const CLAUSE_BOUNDARY_PUNCTUATION = /[,;:—–.!?…]/;

const FUNCTION_WORDS = new Set([
  // Russian
  "в", "во", "с", "со", "к", "ко", "у", "о", "об", "обо", "и", "а", "но", "не",
  "ни", "же", "бы", "б", "ли", "ль", "на", "по", "за", "из", "изо", "от", "ото",
  "до", "то", "да", "ну", "я", "ты", "он", "она", "оно", "мы", "вы", "они",
  "что", "чтоб", "чтобы", "как", "где", "это", "тот", "эта", "этот", "эти",
  "для", "при", "про", "без", "под", "над", "или", "либо", "уже", "еще",
  // English
  "a", "an", "the", "of", "to", "in", "on", "at", "by", "for", "with", "and",
  "or", "but", "if", "so", "as", "is", "are", "was", "were", "be", "i", "you",
  "he", "she", "it", "we", "they", "that", "this", "not", "no",
]);

const PREPOSITION_VARIANTS: Readonly<Record<string, string>> = {
  во: "в",
  со: "с",
  ко: "к",
  об: "о",
  обо: "о",
  изо: "из",
  ото: "от",
  подо: "под",
  надо: "над",
  передо: "перед",
};

function normalizeToken(raw: string): string {
  return raw
    .normalize("NFC")
    .replaceAll("’", "'")
    .toLowerCase()
    .replaceAll("ё", "е");
}

function canonicalToken(norm: string): string {
  return PREPOSITION_VARIANTS[norm] ?? norm;
}

function tokenWeight(norm: string): number {
  if (FUNCTION_WORDS.has(norm) || FUNCTION_WORDS.has(canonicalToken(norm))) {
    return 0.55;
  }
  if (norm.length >= 7) return 1.85;
  if (norm.length >= 4) return 1.35;
  return 0.9;
}

function normalizeForSubstring(raw: string): string {
  return raw
    .normalize("NFC")
    .replaceAll("’", "'")
    .toLowerCase()
    .replaceAll("ё", "е");
}

function tokenizeIndexed(text: string): readonly IndexedToken[] {
  const tokens: IndexedToken[] = [];
  for (const match of text.matchAll(WORD_TOKEN_PATTERN)) {
    const raw = match[0];
    const start = match.index;
    if (start === undefined || !raw) continue;
    tokens.push({
      start,
      end: start + raw.length,
      norm: normalizeToken(raw),
    });
  }
  return tokens;
}

function isSpacelessScript(text: string): boolean {
  return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(text);
}

function commonPrefixLength(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  let i = 0;
  while (i < limit && a[i] === b[i]) {
    i += 1;
  }
  return i;
}

function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const ca = canonicalToken(a);
  const cb = canonicalToken(b);
  if (ca === cb) return 0.95;

  const maxLen = Math.max(a.length, b.length);
  const minLen = Math.min(a.length, b.length);
  const prefixLen = commonPrefixLength(a, b);

  if (prefixLen >= 5) {
    return Math.max(0.7, prefixLen / maxLen);
  }
  if (prefixLen >= 4 && prefixLen / maxLen >= 0.55) {
    return prefixLen / maxLen;
  }
  if (prefixLen >= 3 && maxLen <= 5 && prefixLen / maxLen >= 0.6) {
    return prefixLen / maxLen;
  }
  if (minLen >= 4 && (a.endsWith(b) || b.endsWith(a))) {
    return 0.72;
  }
  return 0;
}

function expandSpanBoundaries(
  text: string,
  rawStart: number,
  rawEnd: number,
  options: {
    readonly isAtStartToken: boolean;
    readonly isAtEndToken: boolean;
    readonly sourceEndsWithTerminal: boolean;
    readonly sourceStartsWithOpenPunct: boolean;
  },
): TextHighlightRange {
  let start = rawStart;
  let end = rawEnd;

  if (options.isAtStartToken && options.sourceStartsWithOpenPunct && start > 0) {
    while (start > 0 && LEADING_OPEN_PUNCTUATION.test(text[start - 1] ?? "")) {
      start -= 1;
    }
  }

  const trailingSlice = text.slice(end);
  const trailingMatch = trailingSlice.match(TRAILING_EDGE_PUNCTUATION);
  if (trailingMatch && (options.isAtEndToken || options.sourceEndsWithTerminal)) {
    end += trailingMatch[0].length;
  }

  return { start, end };
}

function trimEdgeClausePunctuation(raw: string): string {
  return raw
    .replace(/^[\s,;:.—–-]+/, "")
    .replace(/[\s,;—–-]+$/, "")
    .trim();
}

/**
 * Determines whether `contextSentence` pulled in extra text beyond the active
 * on-screen cue and splits `contextSentence` into `prefix`, `segment`, and `suffix`
 * with exact character offsets (`span`) so callers can either pass XML highlight
 * tags directly to DeepL or align piece translations against the full sentence.
 */
export function resolveOnScreenSegment(
  contextSentence: string,
  activeCueText: string,
): OnScreenSegmentResult {
  const cleanContext = contextSentence.trim().replace(/\s+/g, " ");
  const fullResult: OnScreenSegmentResult = {
    hasAddedContext: false,
    prefix: "",
    segment: cleanContext,
    suffix: "",
    span: { start: 0, end: cleanContext.length },
    startRatio: 0,
    endRatio: 1,
  };

  if (!cleanContext) return fullResult;

  const cleanActive = collapseSubtitleContext(sanitizeSubtitleText(activeCueText));
  if (!cleanActive) return fullResult;

  const contextTokens = tokenizeIndexed(cleanContext);
  const activeTokens = tokenizeIndexed(cleanActive);
  if (contextTokens.length === 0 || activeTokens.length === 0) {
    return fullResult;
  }

  let bestLen = 0;
  let bestContextStart = -1;
  let bestContextEnd = -1;

  for (let i = 0; i < contextTokens.length; i += 1) {
    for (let j = 0; j < activeTokens.length; j += 1) {
      let len = 0;
      while (
        i + len < contextTokens.length &&
        j + len < activeTokens.length &&
        contextTokens[i + len]?.norm === activeTokens[j + len]?.norm
      ) {
        len += 1;
      }
      if (len > bestLen) {
        bestLen = len;
        bestContextStart = i;
        bestContextEnd = i + len - 1;
      }
    }
  }

  if (bestLen === 0 || bestContextStart === -1 || bestContextEnd === -1) {
    return fullResult;
  }

  // Every token in `contextSentence` came from the active on-screen cue: no context was added.
  if (bestContextStart === 0 && bestContextEnd === contextTokens.length - 1) {
    return fullResult;
  }

  const startToken = contextTokens[bestContextStart];
  const endToken = contextTokens[bestContextEnd];
  if (!startToken || !endToken) return fullResult;

  const span = expandSpanBoundaries(cleanContext, startToken.start, endToken.end, {
    isAtStartToken: bestContextStart === 0,
    isAtEndToken: bestContextEnd === contextTokens.length - 1,
    sourceEndsWithTerminal: TERMINAL_PUNCTUATION_END.test(cleanActive),
    sourceStartsWithOpenPunct: /^[«"“([]/.test(cleanActive),
  });

  const segment = cleanContext.slice(span.start, span.end).trim();
  if (!segment) return fullResult;

  const prefix = trimEdgeClausePunctuation(cleanContext.slice(0, span.start));
  const suffix = trimEdgeClausePunctuation(cleanContext.slice(span.end));

  return {
    hasAddedContext: true,
    prefix,
    segment,
    suffix,
    span,
    startRatio: span.start / cleanContext.length,
    endRatio: span.end / cleanContext.length,
  };
}

function findSubstringFallback(
  fullTranslation: string,
  segmentTranslation: string,
  hintMid: number,
): TextHighlightRange | null {
  const normFull = normalizeForSubstring(fullTranslation);
  const normSeg = normalizeForSubstring(segmentTranslation.trim());
  if (!normSeg) return null;

  let bestStart = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  let searchFrom = 0;

  while (searchFrom <= normFull.length - normSeg.length) {
    const idx = normFull.indexOf(normSeg, searchFrom);
    if (idx === -1) break;
    const mid = (idx + normSeg.length / 2) / Math.max(1, normFull.length);
    const distance = Math.abs(mid - hintMid);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestStart = idx;
    }
    searchFrom = idx + 1;
  }

  if (bestStart === -1) return null;
  const end = bestStart + normSeg.length;
  if (bestStart === 0 && end >= fullTranslation.trimEnd().length) return null;
  return { start: bestStart, end };
}

interface SliceMatchScore {
  readonly score: number;
  readonly matchedRefCount: number;
  readonly matchedWeight: number;
  readonly totalRefWeight: number;
}

/**
 * Reorder-tolerant weighted bag-of-words similarity between a candidate slice
 * of `fullTokens` and a reference translation's token list.
 */
function scoreTokenSlice(
  fullSlice: readonly IndexedToken[],
  refTokens: readonly IndexedToken[],
): SliceMatchScore {
  if (refTokens.length === 0) {
    return { score: 0, matchedRefCount: 0, matchedWeight: 0, totalRefWeight: 0 };
  }

  let totalRefWeight = 0;
  for (const tok of refTokens) {
    totalRefWeight += tokenWeight(tok.norm);
  }

  if (fullSlice.length === 0) {
    return {
      score: -0.6 * totalRefWeight,
      matchedRefCount: 0,
      matchedWeight: 0,
      totalRefWeight,
    };
  }

  interface CandidatePair {
    readonly fIdx: number;
    readonly rIdx: number;
    readonly sim: number;
    readonly weighted: number;
  }

  const pairs: CandidatePair[] = [];
  for (let rIdx = 0; rIdx < refTokens.length; rIdx += 1) {
    const rTok = refTokens[rIdx];
    if (!rTok) continue;
    const weight = tokenWeight(rTok.norm);
    for (let fIdx = 0; fIdx < fullSlice.length; fIdx += 1) {
      const fTok = fullSlice[fIdx];
      if (!fTok) continue;
      const sim = tokenSimilarity(rTok.norm, fTok.norm);
      if (sim >= 0.65) {
        pairs.push({ fIdx, rIdx, sim, weighted: sim * weight });
      }
    }
  }

  pairs.sort((a, b) => {
    if (b.weighted !== a.weighted) return b.weighted - a.weighted;
    if (b.sim !== a.sim) return b.sim - a.sim;
    // Prefer matching positions with similar relative index when scores tie.
    const aRel = Math.abs(
      a.rIdx / refTokens.length - a.fIdx / fullSlice.length,
    );
    const bRel = Math.abs(
      b.rIdx / refTokens.length - b.fIdx / fullSlice.length,
    );
    return aRel - bRel;
  });

  const usedFull = new Set<number>();
  const usedRef = new Set<number>();
  const chosen: CandidatePair[] = [];
  let matchedWeight = 0;

  for (const pair of pairs) {
    if (usedFull.has(pair.fIdx) || usedRef.has(pair.rIdx)) continue;
    usedFull.add(pair.fIdx);
    usedRef.add(pair.rIdx);
    chosen.push(pair);
    matchedWeight += pair.weighted;
  }

  let unmatchedFullWeight = 0;
  for (let fIdx = 0; fIdx < fullSlice.length; fIdx += 1) {
    if (usedFull.has(fIdx)) continue;
    const fTok = fullSlice[fIdx];
    if (fTok) unmatchedFullWeight += tokenWeight(fTok.norm);
  }

  let unmatchedRefWeight = 0;
  for (let rIdx = 0; rIdx < refTokens.length; rIdx += 1) {
    if (usedRef.has(rIdx)) continue;
    const rTok = refTokens[rIdx];
    if (rTok) unmatchedRefWeight += tokenWeight(rTok.norm);
  }

  // Gentle bonus for preserving relative order among matched tokens.
  let orderBonus = 0;
  if (chosen.length >= 2) {
    const byRef = chosen.slice().sort((a, b) => a.rIdx - b.rIdx);
    for (let i = 1; i < byRef.length; i += 1) {
      const prev = byRef[i - 1];
      const curr = byRef[i];
      if (prev && curr && curr.fIdx > prev.fIdx) {
        orderBonus += 0.16;
      }
    }
  }

  // Treat matched amounts of unmatched full + ref tokens on the same side as a
  // likely synonym substitution so an unmatched word from a neighbor never bleeds
  // into a side that already matched cleanly.
  const pairedSubWeight = Math.min(unmatchedFullWeight, unmatchedRefWeight);
  const excessFullWeight = unmatchedFullWeight - pairedSubWeight;
  const excessRefWeight = unmatchedRefWeight - pairedSubWeight;

  return {
    score:
      matchedWeight * 2.2 -
      pairedSubWeight * 0.55 -
      excessFullWeight * 0.85 -
      excessRefWeight * 0.65 +
      orderBonus,
    matchedRefCount: chosen.length,
    matchedWeight,
    totalRefWeight,
  };
}

function boundaryBonus(
  fullTranslation: string,
  fullTokens: readonly IndexedToken[],
  splitIndex: number,
): number {
  const leftTok = fullTokens[splitIndex - 1];
  const rightTok = fullTokens[splitIndex];
  if (!leftTok || !rightTok) return 0;
  const between = fullTranslation.slice(leftTok.end, rightTok.start);
  return CLAUSE_BOUNDARY_PUNCTUATION.test(between) ? 0.9 : 0;
}

function buildTokenSpanRange(
  fullTranslation: string,
  fullTokens: readonly IndexedToken[],
  startIdx: number,
  endIdx: number,
  sourceText: string,
): TextHighlightRange | null {
  if (startIdx < 0 || endIdx < startIdx || endIdx >= fullTokens.length) return null;
  if (startIdx === 0 && endIdx === fullTokens.length - 1) return null;

  const startToken = fullTokens[startIdx];
  const endToken = fullTokens[endIdx];
  if (!startToken || !endToken) return null;

  const trimmedSource = sourceText.trim();
  return expandSpanBoundaries(fullTranslation, startToken.start, endToken.end, {
    isAtStartToken: startIdx === 0,
    isAtEndToken: endIdx === fullTokens.length - 1,
    sourceEndsWithTerminal: TERMINAL_PUNCTUATION_END.test(trimmedSource),
    sourceStartsWithOpenPunct: /^[«"“([]/.test(trimmedSource),
  });
}

function findSinglePieceRange(
  fullTranslation: string,
  segmentTranslation: string,
  positionHint?: { readonly startRatio: number; readonly endRatio: number },
): TextHighlightRange | null {
  if (!fullTranslation.trim() || !segmentTranslation.trim()) return null;

  const hintMid = positionHint
    ? (positionHint.startRatio + positionHint.endRatio) / 2
    : 0.5;

  const fullTokens = tokenizeIndexed(fullTranslation);
  const segTokens = tokenizeIndexed(segmentTranslation);
  if (
    fullTokens.length === 0 ||
    segTokens.length === 0 ||
    isSpacelessScript(fullTranslation)
  ) {
    return findSubstringFallback(fullTranslation, segmentTranslation, hintMid);
  }

  // Tier 1: exact normalized token sequence match (closest to expected position).
  let bestExactStart = -1;
  let bestExactDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i <= fullTokens.length - segTokens.length; i += 1) {
    let allMatch = true;
    for (let k = 0; k < segTokens.length; k += 1) {
      if (fullTokens[i + k]?.norm !== segTokens[k]?.norm) {
        allMatch = false;
        break;
      }
    }
    if (!allMatch) continue;
    const mid = (i + segTokens.length / 2) / fullTokens.length;
    const dist = Math.abs(mid - hintMid);
    if (dist < bestExactDist) {
      bestExactDist = dist;
      bestExactStart = i;
    }
  }

  if (bestExactStart !== -1) {
    return buildTokenSpanRange(
      fullTranslation,
      fullTokens,
      bestExactStart,
      bestExactStart + segTokens.length - 1,
      segmentTranslation,
    );
  }

  // Tier 2: reorder-tolerant weighted slice scan across plausible window lengths.
  const minWindow = Math.max(1, segTokens.length - 2);
  const maxWindow = Math.min(fullTokens.length - 1, segTokens.length + 2);
  let bestScore = Number.NEGATIVE_INFINITY;
  let bestMatch: SliceMatchScore | null = null;
  let bestStart = -1;
  let bestEnd = -1;
  let bestDist = Number.POSITIVE_INFINITY;

  for (let start = 0; start < fullTokens.length; start += 1) {
    for (let len = minWindow; len <= maxWindow; len += 1) {
      const end = start + len - 1;
      if (end >= fullTokens.length) break;
      const result = scoreTokenSlice(fullTokens.slice(start, end + 1), segTokens);
      const mid = (start + end + 1) / (2 * fullTokens.length);
      const dist = Math.abs(mid - hintMid);
      if (
        result.score > bestScore + 0.1 ||
        (Math.abs(result.score - bestScore) <= 0.1 && dist < bestDist)
      ) {
        bestScore = result.score;
        bestMatch = result;
        bestStart = start;
        bestEnd = end;
        bestDist = dist;
      }
    }
  }

  if (!bestMatch || bestScore <= 0 || bestStart === -1 || bestEnd === -1) {
    return null;
  }

  const weightCoverage = bestMatch.matchedWeight / Math.max(0.01, bestMatch.totalRefWeight);
  if (segTokens.length === 1) {
    if (bestMatch.matchedRefCount !== 1 || weightCoverage < 0.75) return null;
  } else if (weightCoverage < 0.55) {
    return null;
  }

  return buildTokenSpanRange(
    fullTranslation,
    fullTokens,
    bestStart,
    bestEnd,
    segmentTranslation,
  );
}

/**
 * Finds the exact on-screen span inside `fullTranslation` by jointly partitioning
 * the full translation across the stitched `prefix`, `active`, and `suffix` pieces.
 *
 * Joint partitioning solves the three hardest failure modes of standalone matching:
 * 1. Reordered words inside a clause (weighted bag-of-words scoring).
 * 2. Synonyms / differing verb aspects in one piece (neighbor pieces pin the split).
 * 3. Globally swapped clauses (tests swapped 2-part order with clause-boundary bonus).
 */
export function findTranslatedHighlightRange(
  fullTranslation: string,
  segmentTranslationOrParts: string | PartitionTranslations,
  positionHint?: { readonly startRatio: number; readonly endRatio: number },
): TextHighlightRange | null {
  if (typeof segmentTranslationOrParts === "string") {
    return findSinglePieceRange(fullTranslation, segmentTranslationOrParts, positionHint);
  }

  const activeText = segmentTranslationOrParts.activeTranslation?.trim() ?? "";
  const prefixText = segmentTranslationOrParts.prefixTranslation?.trim() ?? "";
  const suffixText = segmentTranslationOrParts.suffixTranslation?.trim() ?? "";

  if (!fullTranslation.trim()) return null;

  const fullTokens = tokenizeIndexed(fullTranslation);
  const hasPrefix = prefixText.length > 0;
  const hasActive = activeText.length > 0;
  const hasSuffix = suffixText.length > 0;

  if (fullTokens.length < 2 || isSpacelessScript(fullTranslation)) {
    return hasActive
      ? findSinglePieceRange(fullTranslation, activeText, positionHint)
      : null;
  }

  const prefixTokens = hasPrefix ? tokenizeIndexed(prefixText) : [];
  const activeTokens = hasActive ? tokenizeIndexed(activeText) : [];
  const suffixTokens = hasSuffix ? tokenizeIndexed(suffixText) : [];

  // 3-part joint partition: [prefix | active | suffix]
  if (prefixTokens.length > 0 && activeTokens.length > 0 && suffixTokens.length > 0) {
    if (fullTokens.length >= 3) {
      let bestScore = Number.NEGATIVE_INFINITY;
      let bestK1 = -1;
      let bestK2 = -1;
      let bestWeightRatio = 0;

      for (let k1 = 1; k1 < fullTokens.length - 1; k1 += 1) {
        const pScore = scoreTokenSlice(fullTokens.slice(0, k1), prefixTokens);
        const b1 = boundaryBonus(fullTranslation, fullTokens, k1);

        for (let k2 = k1 + 1; k2 < fullTokens.length; k2 += 1) {
          const aScore = scoreTokenSlice(fullTokens.slice(k1, k2), activeTokens);
          const sScore = scoreTokenSlice(fullTokens.slice(k2), suffixTokens);
          const b2 = boundaryBonus(fullTranslation, fullTokens, k2);
          const total = pScore.score + aScore.score + sScore.score + b1 + b2;

          if (total > bestScore) {
            bestScore = total;
            bestK1 = k1;
            bestK2 = k2;
            const totalMatched =
              pScore.matchedWeight + aScore.matchedWeight + sScore.matchedWeight;
            const totalRef =
              pScore.totalRefWeight + aScore.totalRefWeight + sScore.totalRefWeight;
            bestWeightRatio = totalMatched / Math.max(0.01, totalRef);
          }
        }
      }

      if (bestK1 !== -1 && bestK2 !== -1 && bestWeightRatio >= 0.45 && bestScore > 0) {
        return buildTokenSpanRange(
          fullTranslation,
          fullTokens,
          bestK1,
          bestK2 - 1,
          activeText,
        );
      }
    }
  }

  // 2-part joint partition: [prefix | active] or [active | suffix] (also tries clause swap)
  if (prefixTokens.length > 0 && activeTokens.length > 0 && suffixTokens.length === 0) {
    return solveTwoPartPartition(
      fullTranslation,
      fullTokens,
      prefixTokens,
      activeTokens,
      "right",
      activeText,
    );
  }

  if (prefixTokens.length === 0 && activeTokens.length > 0 && suffixTokens.length > 0) {
    return solveTwoPartPartition(
      fullTranslation,
      fullTokens,
      activeTokens,
      suffixTokens,
      "left",
      activeText,
    );
  }

  // If active translation failed in a 3-part split, still pin the gap between prefix and suffix.
  if (prefixTokens.length > 0 && suffixTokens.length > 0 && activeTokens.length === 0 && fullTokens.length >= 3) {
    let bestScore = Number.NEGATIVE_INFINITY;
    let bestK1 = -1;
    let bestK2 = -1;
    let bestWeightRatio = 0;

    for (let k1 = 1; k1 < fullTokens.length - 1; k1 += 1) {
      const pScore = scoreTokenSlice(fullTokens.slice(0, k1), prefixTokens);
      const b1 = boundaryBonus(fullTranslation, fullTokens, k1);
      for (let k2 = k1 + 1; k2 < fullTokens.length; k2 += 1) {
        const sScore = scoreTokenSlice(fullTokens.slice(k2), suffixTokens);
        const b2 = boundaryBonus(fullTranslation, fullTokens, k2);
        const total = pScore.score + sScore.score + b1 + b2;
        if (total > bestScore) {
          bestScore = total;
          bestK1 = k1;
          bestK2 = k2;
          bestWeightRatio =
            (pScore.matchedWeight + sScore.matchedWeight) /
            Math.max(0.01, pScore.totalRefWeight + sScore.totalRefWeight);
        }
      }
    }

    if (bestK1 !== -1 && bestK2 !== -1 && bestWeightRatio >= 0.55 && bestScore > 0) {
      return buildTokenSpanRange(fullTranslation, fullTokens, bestK1, bestK2 - 1, "");
    }
  }

  // If active translation failed, we can still pin a 2-part split using just the neighbor half.
  if (prefixTokens.length > 0 && suffixTokens.length === 0) {
    const pRange = findSinglePieceRange(fullTranslation, prefixText, {
      startRatio: 0,
      endRatio: positionHint?.startRatio ?? 0.5,
    });
    if (pRange && pRange.start === 0 && pRange.end < fullTranslation.trimEnd().length) {
      let start = pRange.end;
      while (start < fullTranslation.length && /[\s,;—–:-]/.test(fullTranslation[start] ?? "")) {
        start += 1;
      }
      const end = fullTranslation.trimEnd().length;
      if (end > start) return { start, end };
    }
  }

  if (suffixTokens.length > 0 && prefixTokens.length === 0) {
    const sRange = findSinglePieceRange(fullTranslation, suffixText, {
      startRatio: positionHint?.endRatio ?? 0.5,
      endRatio: 1,
    });
    if (sRange && sRange.start > 0) {
      let end = sRange.start;
      while (end > 0 && /[\s,;—–:-]/.test(fullTranslation[end - 1] ?? "")) {
        end -= 1;
      }
      if (end > 0) return { start: 0, end };
    }
  }

  return hasActive
    ? findSinglePieceRange(fullTranslation, activeText, positionHint)
    : null;
}

function solveTwoPartPartition(
  fullTranslation: string,
  fullTokens: readonly IndexedToken[],
  leftRef: readonly IndexedToken[],
  rightRef: readonly IndexedToken[],
  targetSide: "left" | "right",
  activeSourceText: string,
): TextHighlightRange | null {
  const N = fullTokens.length;
  if (N < 2) return null;

  let bestScore = Number.NEGATIVE_INFINITY;
  let bestK = -1;
  let bestSwapped = false;
  let bestWeightRatio = 0;

  const evaluateOrder = (
    first: readonly IndexedToken[],
    second: readonly IndexedToken[],
    swapped: boolean,
  ) => {
    const swapPenalty = swapped ? -1.0 : 0;
    for (let k = 1; k < N; k += 1) {
      const s1 = scoreTokenSlice(fullTokens.slice(0, k), first);
      const s2 = scoreTokenSlice(fullTokens.slice(k), second);
      const bonus = boundaryBonus(fullTranslation, fullTokens, k);
      const total = s1.score + s2.score + bonus + swapPenalty;

      if (total > bestScore) {
        bestScore = total;
        bestK = k;
        bestSwapped = swapped;
        bestWeightRatio =
          (s1.matchedWeight + s2.matchedWeight) /
          Math.max(0.01, s1.totalRefWeight + s2.totalRefWeight);
      }
    }
  };

  evaluateOrder(leftRef, rightRef, false);
  evaluateOrder(rightRef, leftRef, true);

  if (bestK === -1 || bestScore <= 0 || bestWeightRatio < 0.45) {
    return null;
  }

  const pickLeft = bestSwapped ? targetSide === "right" : targetSide === "left";
  return pickLeft
    ? buildTokenSpanRange(fullTranslation, fullTokens, 0, bestK - 1, activeSourceText)
    : buildTokenSpanRange(fullTranslation, fullTokens, bestK, N - 1, activeSourceText);
}
