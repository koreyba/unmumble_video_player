import {
  collapseSubtitleContext,
  reflowSubtitleLines,
  sanitizeSubtitleText,
} from "./sanitize";

export interface ContextCueItem {
  readonly startTime: number;
  readonly endTime: number;
  readonly text: string;
}

export interface CueContextWindow {
  readonly cues: readonly ContextCueItem[];
  readonly activeStartIndex: number;
  readonly activeEndIndex: number;
}

export interface BuildSentenceContextOptions {
  readonly selectedText?: string;
  readonly maxChars?: number;
  readonly unpunctuatedMaxChars?: number;
  readonly shortCueThreshold?: number;
  readonly maxSentenceGapSeconds?: number;
  readonly maxFallbackGapSeconds?: number;
  readonly maxNeighborSteps?: number;
}

const DEFAULT_MAX_GAP_SECONDS = 6;
const DEFAULT_MAX_CHARS = 420;
const DEFAULT_WINDOW_RADIUS = 3;

export const DEFAULT_SENTENCE_MAX_CHARS = 280;
export const DEFAULT_UNPUNCTUATED_MAX_CHARS = 180;
const DEFAULT_SHORT_CUE_THRESHOLD = 50;
const DEFAULT_SENTENCE_MAX_GAP_SECONDS = 4;
const DEFAULT_FALLBACK_MAX_GAP_SECONDS = 3;
const DEFAULT_MAX_NEIGHBOR_STEPS = 2;

const DIALOGUE_DASH_PREFIX = /^[-–—]\s*/;
const CLOSING_PUNCTUATION = new Set(['"', "'", ")", "]", "»", "”", "’"]);
const ABBREVIATIONS = new Set([
  "mr",
  "mrs",
  "ms",
  "miss",
  "dr",
  "prof",
  "sr",
  "jr",
  "st",
  "vs",
  "etc",
  "no",
  "fig",
  "inc",
  "ltd",
  "capt",
  "sgt",
  "lt",
  "gen",
  "col",
  "rev",
  "hon",
]);

interface DialogueTurn {
  readonly text: string;
  readonly startsWithDash: boolean;
}

interface TextSpan {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

function cleanCueLine(raw: string): string {
  return collapseSubtitleContext(sanitizeSubtitleText(raw));
}

function normalizeForMatch(value: string): string {
  return value.normalize("NFC").replaceAll("’", "'").toLowerCase();
}

function isWordChar(ch: string | undefined): boolean {
  return Boolean(ch && /[\p{L}\p{N}]/u.test(ch));
}

function findTermMatchRange(
  haystack: string,
  needle: string | undefined,
): readonly [number, number] | null {
  const cleanNeedle = needle?.trim().replace(/\s+/g, " ");
  if (!cleanNeedle) return null;

  const normHaystack = normalizeForMatch(haystack);
  const normNeedle = normalizeForMatch(cleanNeedle);
  if (!normNeedle) return null;

  let searchFrom = 0;
  let fallbackIndex = -1;

  while (searchFrom <= normHaystack.length - normNeedle.length) {
    const idx = normHaystack.indexOf(normNeedle, searchFrom);
    if (idx === -1) break;
    if (fallbackIndex === -1) fallbackIndex = idx;

    const before = idx > 0 ? normHaystack[idx - 1] : undefined;
    const after = normHaystack[idx + normNeedle.length];
    if (!isWordChar(before) && !isWordChar(after)) {
      return [idx, idx + normNeedle.length];
    }
    searchFrom = idx + 1;
  }

  return fallbackIndex >= 0
    ? [fallbackIndex, fallbackIndex + normNeedle.length]
    : null;
}

function splitDialogueTurns(rawText: string): readonly DialogueTurn[] {
  const reflowed = reflowSubtitleLines(sanitizeSubtitleText(rawText));
  if (!reflowed) return [];

  const turns: DialogueTurn[] = [];
  for (const line of reflowed.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const startsWithDash = DIALOGUE_DASH_PREFIX.test(trimmed);
    const text = trimmed.replace(DIALOGUE_DASH_PREFIX, "").trim();
    if (text) {
      turns.push({ text, startsWithDash });
    }
  }
  return turns;
}

function isAbbreviationBeforeDot(text: string, dotIndex: number): boolean {
  let start = dotIndex - 1;
  while (start >= 0 && /[A-Za-z]/.test(text[start] ?? "")) {
    start -= 1;
  }
  const word = text.slice(start + 1, dotIndex).toLowerCase();
  if (!word) return false;
  if (ABBREVIATIONS.has(word)) return true;

  // Single-letter middle/first initial (e.g. "J. K. Rowling"), unless preceded by
  // nothing else and uppercase "I." at the end of a sentence.
  if (word.length === 1 && word !== "i") {
    const charBefore = start >= 0 ? text[start] : undefined;
    if (!charBefore || /\s|\(/.test(charBefore)) {
      const nextWordStart = text.slice(dotIndex + 1).match(/^\s+([A-Z])/);
      if (nextWordStart) return true;
    }
  }
  return false;
}

function findHardSentenceEndIndices(text: string): number[] {
  const boundaries: number[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (ch === "!" || ch === "?") {
      let end = i + 1;
      while (end < text.length && (text[end] === "!" || text[end] === "?")) {
        end += 1;
      }
      while (end < text.length && CLOSING_PUNCTUATION.has(text[end] ?? "")) {
        end += 1;
      }
      if (end === text.length || /\s/.test(text[end] ?? "")) {
        boundaries.push(end);
      }
      i = end;
      continue;
    }

    if (ch === ".") {
      const prev = i > 0 ? text[i - 1] : undefined;
      const next = text[i + 1];

      // Skip ellipsis ("..", "...") and decimal numbers ("3.5")
      if (prev === "." || next === ".") {
        i += 1;
        continue;
      }
      if (prev && next && /\d/.test(prev) && /\d/.test(next)) {
        i += 1;
        continue;
      }

      let end = i + 1;
      while (end < text.length && CLOSING_PUNCTUATION.has(text[end] ?? "")) {
        end += 1;
      }

      const followedByBreak = end === text.length || /\s/.test(text[end] ?? "");
      if (followedByBreak && !isAbbreviationBeforeDot(text, i)) {
        boundaries.push(end);
      }
      i = end;
      continue;
    }

    i += 1;
  }

  return boundaries;
}

function endsWithHardSentenceTerminator(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const ends = findHardSentenceEndIndices(trimmed);
  return ends.length > 0 && ends[ends.length - 1] === trimmed.length;
}

function splitIntoSentenceSpans(text: string): readonly TextSpan[] {
  const boundaries = findHardSentenceEndIndices(text);
  if (boundaries.length === 0) {
    const trimmed = text.trim();
    return trimmed ? [{ start: 0, end: text.length, text: trimmed }] : [];
  }

  const spans: TextSpan[] = [];
  let cursor = 0;

  for (const end of boundaries) {
    let start = cursor;
    while (start < end && /\s/.test(text[start] ?? "")) {
      start += 1;
    }
    const piece = text.slice(start, end).trim();
    if (piece) {
      spans.push({ start, end, text: piece });
    }
    cursor = end;
  }

  if (cursor < text.length) {
    let start = cursor;
    while (start < text.length && /\s/.test(text[start] ?? "")) {
      start += 1;
    }
    const tail = text.slice(start).trim();
    if (tail) {
      spans.push({ start, end: text.length, text: tail });
    }
  }

  return spans;
}

function joinCueFragments(left: string, right: string): string {
  const cleanLeft = left.trim();
  const cleanRight = right.trim();
  if (!cleanLeft) return cleanRight;
  if (!cleanRight) return cleanLeft;

  const leftEndsEllipsis = /(?:\.{2,}|…)$/.test(cleanLeft);
  const rightStartsEllipsis = /^(?:\.{2,}|…)\s*/.test(cleanRight);
  if (leftEndsEllipsis && rightStartsEllipsis) {
    const strippedRight = cleanRight.replace(/^(?:\.{2,}|…)\s*/, "");
    return strippedRight ? `${cleanLeft} ${strippedRight}` : cleanLeft;
  }

  return `${cleanLeft} ${cleanRight}`;
}

function trimAroundSelectedText(
  text: string,
  selectedText: string | undefined,
  maxChars: number,
): string {
  const cleaned = text.trim().replace(/\s+/g, " ");
  if (cleaned.length <= maxChars) return cleaned;

  const match = findTermMatchRange(cleaned, selectedText);
  const targetStart = match ? match[0] : 0;
  const targetEnd = match ? match[1] : Math.min(cleaned.length, maxChars);

  let windowStart = 0;
  let windowEnd = maxChars;

  if (targetEnd > maxChars - 12) {
    const targetMid = Math.floor((targetStart + targetEnd) / 2);
    windowStart = Math.max(0, targetMid - Math.floor(maxChars / 2));
    windowEnd = Math.min(cleaned.length, windowStart + maxChars);
    if (windowEnd - windowStart < maxChars) {
      windowStart = Math.max(0, windowEnd - maxChars);
    }
  }

  const trimmedLeft = windowStart > 0;
  const trimmedRight = windowEnd < cleaned.length;

  let sliceStart = windowStart;
  let sliceEnd = windowEnd;

  if (trimmedLeft) {
    const nextSpace = cleaned.indexOf(" ", sliceStart);
    if (nextSpace !== -1 && nextSpace < targetStart) {
      sliceStart = nextSpace + 1;
    }
  }

  if (trimmedRight) {
    const budgetEnd = Math.min(cleaned.length, sliceStart + maxChars - (trimmedLeft ? 2 : 1));
    const lastSpace = cleaned.lastIndexOf(" ", budgetEnd);
    if (lastSpace > targetEnd) {
      sliceEnd = lastSpace;
    } else {
      sliceEnd = Math.max(targetEnd, budgetEnd);
    }
  }

  const core = cleaned.slice(sliceStart, sliceEnd).trim();
  const prefix = trimmedLeft ? "…" : "";
  const suffix = trimmedRight ? "…" : "";
  return `${prefix}${core}${suffix}`;
}

function extractTrailingSentenceFragment(turnText: string): {
  readonly fragment: string;
  readonly hasPriorSentenceBreak: boolean;
} {
  const boundaries = findHardSentenceEndIndices(turnText);
  if (boundaries.length === 0) {
    return { fragment: turnText.trim(), hasPriorSentenceBreak: false };
  }
  const lastEnd = boundaries[boundaries.length - 1] ?? 0;
  return {
    fragment: turnText.slice(lastEnd).trim(),
    hasPriorSentenceBreak: true,
  };
}

function extractLeadingSentenceFragment(turnText: string): {
  readonly fragment: string;
  readonly completedSentence: boolean;
} {
  const boundaries = findHardSentenceEndIndices(turnText);
  if (boundaries.length === 0) {
    return { fragment: turnText.trim(), completedSentence: false };
  }
  const firstEnd = boundaries[0] ?? turnText.length;
  return {
    fragment: turnText.slice(0, firstEnd).trim(),
    completedSentence: true,
  };
}

function hasPunctuationInWindow(
  cues: readonly ContextCueItem[],
  activeStartIndex: number,
  activeEndIndex: number,
  radius: number,
): boolean {
  const from = Math.max(0, activeStartIndex - radius);
  const to = Math.min(cues.length - 1, activeEndIndex + radius);

  for (let i = from; i <= to; i += 1) {
    const cleaned = cleanCueLine(cues[i]?.text ?? "");
    if (cleaned && findHardSentenceEndIndices(cleaned).length > 0) {
      return true;
    }
  }
  return false;
}

export function sliceCueContextWindow(
  allCues: readonly ContextCueItem[],
  activeStartIndex: number,
  activeEndIndex: number,
  radius = DEFAULT_WINDOW_RADIUS,
): CueContextWindow | null {
  if (
    allCues.length === 0 ||
    activeStartIndex < 0 ||
    activeEndIndex < activeStartIndex ||
    activeEndIndex >= allCues.length
  ) {
    return null;
  }

  const sliceStart = Math.max(0, activeStartIndex - radius);
  const sliceEnd = Math.min(allCues.length - 1, activeEndIndex + radius);
  return {
    cues: allCues.slice(sliceStart, sliceEnd + 1),
    activeStartIndex: activeStartIndex - sliceStart,
    activeEndIndex: activeEndIndex - sliceStart,
  };
}

export function extractSentenceFromText(
  rawText: string,
  selectedText?: string,
  maxChars = DEFAULT_SENTENCE_MAX_CHARS,
): string {
  const turns = splitDialogueTurns(rawText);
  if (turns.length === 0) return "";

  const firstTurn = turns[0];
  if (!firstTurn) return "";

  let chosenTurn = firstTurn;
  if (turns.length > 1) {
    const matchedTurn = turns.find((turn) => findTermMatchRange(turn.text, selectedText));
    chosenTurn = matchedTurn ?? {
      text: turns.map((turn) => turn.text).join(" "),
      startsWithDash: firstTurn.startsWithDash,
    };
  }

  const spans = splitIntoSentenceSpans(chosenTurn.text);
  if (spans.length <= 1) {
    return trimAroundSelectedText(chosenTurn.text, selectedText, maxChars);
  }

  const match = findTermMatchRange(chosenTurn.text, selectedText);
  if (!match) {
    return trimAroundSelectedText(chosenTurn.text, selectedText, maxChars);
  }

  const [matchStart, matchEnd] = match;
  const covering = spans.filter((span) => span.end > matchStart && span.start < matchEnd);
  const combined =
    covering.length > 0
      ? covering.map((span) => span.text).join(" ")
      : chosenTurn.text;
  return trimAroundSelectedText(combined, selectedText, maxChars);
}

/**
 * Builds a clean, flashcard-ready context sentence for saving to Unmumble.
 *
 * Mode 1 (punctuated subtitles): isolates the exact sentence containing `selectedText`
 * and stitches up to `maxNeighborSteps` adjacent cues left/right when the sentence
 * spans cue boundaries, while respecting speaker changes (`- `) and abbreviations.
 *
 * Mode 2 (unpunctuated auto-captions): keeps the active cue if it is already long
 * enough, or stitches adjacent cue(s) when the active cue is a short fragment.
 */
export function buildSentenceContext(
  window: CueContextWindow,
  options?: BuildSentenceContextOptions,
): string {
  const { cues, activeStartIndex, activeEndIndex } = window;
  if (
    cues.length === 0 ||
    activeStartIndex < 0 ||
    activeEndIndex < activeStartIndex ||
    activeEndIndex >= cues.length
  ) {
    return "";
  }

  const selectedText = options?.selectedText;
  const maxChars = options?.maxChars ?? DEFAULT_SENTENCE_MAX_CHARS;
  const unpunctuatedMaxChars =
    options?.unpunctuatedMaxChars ?? DEFAULT_UNPUNCTUATED_MAX_CHARS;
  const shortCueThreshold =
    options?.shortCueThreshold ?? DEFAULT_SHORT_CUE_THRESHOLD;
  const maxSentenceGapSeconds =
    options?.maxSentenceGapSeconds ?? DEFAULT_SENTENCE_MAX_GAP_SECONDS;
  const maxFallbackGapSeconds =
    options?.maxFallbackGapSeconds ?? DEFAULT_FALLBACK_MAX_GAP_SECONDS;
  const maxNeighborSteps =
    options?.maxNeighborSteps ?? DEFAULT_MAX_NEIGHBOR_STEPS;

  const activeRawTexts: string[] = [];
  const activeCollapsedParts: string[] = [];
  for (let i = activeStartIndex; i <= activeEndIndex; i += 1) {
    const raw = cues[i]?.text ?? "";
    const cleaned = cleanCueLine(raw);
    if (cleaned && activeCollapsedParts[activeCollapsedParts.length - 1] !== cleaned) {
      activeCollapsedParts.push(cleaned);
      activeRawTexts.push(raw);
    }
  }

  const activeCombined = activeCollapsedParts.join(" ");
  if (!activeCombined) return "";

  const firstActive = cues[activeStartIndex];
  const lastActive = cues[activeEndIndex];
  if (!firstActive || !lastActive) {
    return trimAroundSelectedText(activeCombined, selectedText, maxChars);
  }

  // Mode 2: Unpunctuated subtitles (e.g. YouTube auto-generated captions)
  if (!hasPunctuationInWindow(cues, activeStartIndex, activeEndIndex, maxNeighborSteps)) {
    if (activeCombined.length >= shortCueThreshold) {
      return trimAroundSelectedText(activeCombined, selectedText, unpunctuatedMaxChars);
    }

    let result = activeCombined;
    const prevCue = activeStartIndex > 0 ? cues[activeStartIndex - 1] : undefined;
    if (prevCue && firstActive.startTime - prevCue.endTime <= maxFallbackGapSeconds) {
      const prevText = cleanCueLine(prevCue.text);
      if (prevText && prevText !== activeCollapsedParts[0]) {
        const candidate = joinCueFragments(prevText, result);
        if (candidate.length <= unpunctuatedMaxChars) {
          result = candidate;
        }
      }
    }

    const nextCue =
      activeEndIndex + 1 < cues.length ? cues[activeEndIndex + 1] : undefined;
    if (
      nextCue &&
      nextCue.startTime - lastActive.endTime <= maxFallbackGapSeconds &&
      result.length < shortCueThreshold * 2
    ) {
      const nextText = cleanCueLine(nextCue.text);
      if (nextText && nextText !== activeCollapsedParts[activeCollapsedParts.length - 1]) {
        const candidate = joinCueFragments(result, nextText);
        if (candidate.length <= unpunctuatedMaxChars) {
          result = candidate;
        }
      }
    }

    return trimAroundSelectedText(result, selectedText, unpunctuatedMaxChars);
  }

  // Mode 1: Punctuated subtitles (sentence-aware extraction + stitching)
  const activeTurns = splitDialogueTurns(activeRawTexts.join("\n"));
  if (activeTurns.length === 0) {
    return trimAroundSelectedText(activeCombined, selectedText, maxChars);
  }

  const firstTurn = activeTurns[0];
  if (!firstTurn) {
    return trimAroundSelectedText(activeCombined, selectedText, maxChars);
  }

  let chosenTurnIndex = 0;
  let chosenTurn: DialogueTurn = firstTurn;
  let matchedAcrossTurns = false;

  if (activeTurns.length > 1) {
    const matchedIndex = activeTurns.findIndex((turn) =>
      Boolean(findTermMatchRange(turn.text, selectedText)),
    );
    const matchedTurn = matchedIndex >= 0 ? activeTurns[matchedIndex] : undefined;
    if (matchedTurn) {
      chosenTurnIndex = matchedIndex;
      chosenTurn = matchedTurn;
    } else {
      matchedAcrossTurns = true;
      chosenTurn = {
        text: activeTurns.map((turn) => turn.text).join(" "),
        startsWithDash: firstTurn.startsWithDash,
      };
    }
  }

  const hasEarlierTurnInActive = !matchedAcrossTurns && chosenTurnIndex > 0;
  const hasLaterTurnInActive =
    !matchedAcrossTurns && chosenTurnIndex < activeTurns.length - 1;

  const spans = splitIntoSentenceSpans(chosenTurn.text);
  let startSpanIndex = 0;
  let endSpanIndex = Math.max(0, spans.length - 1);

  if (spans.length > 1) {
    const match = findTermMatchRange(chosenTurn.text, selectedText);
    if (match) {
      const [matchStart, matchEnd] = match;
      let firstHit = -1;
      let lastHit = -1;
      for (let i = 0; i < spans.length; i += 1) {
        const span = spans[i];
        if (!span) continue;
        if (span.end > matchStart && span.start < matchEnd) {
          if (firstHit === -1) firstHit = i;
          lastHit = i;
        }
      }
      if (firstHit !== -1) {
        startSpanIndex = firstHit;
        endSpanIndex = lastHit;
      }
    }
  }

  let result =
    spans.length > 0
      ? spans
          .slice(startSpanIndex, endSpanIndex + 1)
          .map((span) => span.text)
          .join(" ")
      : chosenTurn.text;

  const canStitchLeft =
    startSpanIndex === 0 && !chosenTurn.startsWithDash && !hasEarlierTurnInActive;
  const canStitchRight =
    endSpanIndex === Math.max(0, spans.length - 1) && !hasLaterTurnInActive;

  // Stitch left across preceding cues when our sentence began earlier
  if (canStitchLeft) {
    let anchorStartTime = firstActive.startTime;
    for (let step = 1; step <= maxNeighborSteps; step += 1) {
      const idx = activeStartIndex - step;
      if (idx < 0) break;
      const prevCue = cues[idx];
      if (!prevCue || anchorStartTime - prevCue.endTime > maxSentenceGapSeconds) {
        break;
      }

      const prevTurns = splitDialogueTurns(prevCue.text);
      const prevLastTurn = prevTurns[prevTurns.length - 1];
      if (!prevLastTurn) break;

      if (endsWithHardSentenceTerminator(prevLastTurn.text)) {
        break;
      }

      const { fragment, hasPriorSentenceBreak } = extractTrailingSentenceFragment(
        prevLastTurn.text,
      );
      if (!fragment) break;

      const candidate = joinCueFragments(fragment, result);
      if (candidate.length > maxChars) break;
      result = candidate;
      anchorStartTime = prevCue.startTime;

      if (hasPriorSentenceBreak || prevLastTurn.startsWithDash || prevTurns.length > 1) {
        break;
      }
    }
  }

  // Stitch right across following cues when our sentence is not yet finished
  if (canStitchRight && !endsWithHardSentenceTerminator(result)) {
    let anchorEndTime = lastActive.endTime;
    for (let step = 1; step <= maxNeighborSteps; step += 1) {
      const idx = activeEndIndex + step;
      if (idx >= cues.length) break;
      const nextCue = cues[idx];
      if (!nextCue || nextCue.startTime - anchorEndTime > maxSentenceGapSeconds) {
        break;
      }

      const nextTurns = splitDialogueTurns(nextCue.text);
      const nextFirstTurn = nextTurns[0];
      if (!nextFirstTurn || nextFirstTurn.startsWithDash) {
        break;
      }

      const { fragment, completedSentence } = extractLeadingSentenceFragment(
        nextFirstTurn.text,
      );
      if (!fragment) break;

      const candidate = joinCueFragments(result, fragment);
      if (candidate.length > maxChars) break;
      result = candidate;
      anchorEndTime = nextCue.endTime;

      if (completedSentence || nextTurns.length > 1) {
        break;
      }
    }
  }

  return trimAroundSelectedText(result, selectedText, maxChars);
}

export function buildSurroundingContext(
  allCues: readonly ContextCueItem[],
  activeStartIndex: number,
  activeEndIndex: number,
  maxGapSeconds = DEFAULT_MAX_GAP_SECONDS,
  maxChars = DEFAULT_MAX_CHARS,
): string {
  if (
    allCues.length === 0 ||
    activeStartIndex < 0 ||
    activeEndIndex < activeStartIndex ||
    activeEndIndex >= allCues.length
  ) {
    return "";
  }

  const activeTexts: string[] = [];
  for (let i = activeStartIndex; i <= activeEndIndex; i += 1) {
    const cleaned = cleanCueLine(allCues[i]?.text ?? "");
    if (cleaned && activeTexts[activeTexts.length - 1] !== cleaned) {
      activeTexts.push(cleaned);
    }
  }

  const activeCombined = activeTexts.join(" ");
  if (!activeCombined) return "";

  const firstActive = allCues[activeStartIndex];
  const lastActive = allCues[activeEndIndex];
  if (!firstActive || !lastActive) return activeCombined;

  const parts: string[] = [];

  // Include 1 preceding cue if chronologically adjacent
  const prevCue = activeStartIndex > 0 ? allCues[activeStartIndex - 1] : undefined;
  if (prevCue && firstActive.startTime - prevCue.endTime <= maxGapSeconds) {
    const prevText = cleanCueLine(prevCue.text);
    if (prevText && prevText !== activeTexts[0]) {
      parts.push(prevText);
    }
  }

  parts.push(activeCombined);

  // Include 1 following cue if chronologically adjacent
  const nextCue =
    activeEndIndex + 1 < allCues.length ? allCues[activeEndIndex + 1] : undefined;
  if (nextCue && nextCue.startTime - lastActive.endTime <= maxGapSeconds) {
    const nextText = cleanCueLine(nextCue.text);
    if (nextText && nextText !== activeTexts[activeTexts.length - 1]) {
      parts.push(nextText);
    }
  }

  const combined = parts.join(" ");
  if (combined.length <= maxChars) {
    return combined;
  }

  // Fallback: prefer previous + active, or active alone if still too long
  if (parts.length === 3) {
    const prevAndActive = `${parts[0]} ${parts[1]}`;
    if (prevAndActive.length <= maxChars) return prevAndActive;
  }
  return activeCombined.slice(0, maxChars);
}
