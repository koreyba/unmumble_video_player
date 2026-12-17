import { collapseSubtitleContext, sanitizeSubtitleText } from "./sanitize";

export interface ContextCueItem {
  readonly startTime: number;
  readonly endTime: number;
  readonly text: string;
}

const DEFAULT_MAX_GAP_SECONDS = 6;
const DEFAULT_MAX_CHARS = 420;

function cleanCueLine(raw: string): string {
  return collapseSubtitleContext(sanitizeSubtitleText(raw));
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
