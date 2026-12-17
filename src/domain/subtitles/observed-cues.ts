import type { ContextCueItem } from "./context-window";
import { collapseSubtitleContext, sanitizeSubtitleText } from "./sanitize";

const MAX_OBSERVED_CUES = 400;
const SAME_CUE_TIME_WINDOW_SECONDS = 12;

function normalizeKey(text: string): string {
  return collapseSubtitleContext(sanitizeSubtitleText(text)).toLowerCase();
}

export interface RecordedCueResult {
  readonly cues: ContextCueItem[];
  readonly index: number;
  readonly cue: ContextCueItem;
}

/**
 * Records a subtitle cue observed from a DOM-only video player (such as PlayerJS)
 * into a sorted timeline so repeat (`R`), previous/next phrase stepping, and
 * surrounding translation context work even when `video.textTracks` is empty.
 */
export function recordObservedDomCue(
  existing: readonly ContextCueItem[],
  text: string,
  currentTimeSeconds: number,
): RecordedCueResult {
  const safeTime = Number.isFinite(currentTimeSeconds) && currentTimeSeconds >= 0
    ? currentTimeSeconds
    : 0;
  const targetKey = normalizeKey(text);
  const nextCues = existing.slice();

  // Check if this cue is already recorded near the current timestamp (ongoing cue or replay)
  for (let i = nextCues.length - 1; i >= 0; i -= 1) {
    const item = nextCues[i];
    if (!item) continue;
    if (
      normalizeKey(item.text) === targetKey &&
      safeTime >= item.startTime - 1.5 &&
      safeTime <= Math.max(item.endTime, item.startTime) + SAME_CUE_TIME_WINDOW_SECONDS
    ) {
      const updated: ContextCueItem = {
        startTime: Math.min(item.startTime, safeTime),
        endTime: Math.max(item.endTime, safeTime + 0.5),
        text: item.text,
      };
      nextCues[i] = updated;
      return { cues: nextCues, index: i, cue: updated };
    }
  }

  const created: ContextCueItem = {
    startTime: safeTime,
    endTime: safeTime + 0.5,
    text,
  };

  // Keep timeline sorted by startTime
  let insertAt = nextCues.length;
  while (insertAt > 0) {
    const prev = nextCues[insertAt - 1];
    if (!prev || prev.startTime <= created.startTime) break;
    insertAt -= 1;
  }
  nextCues.splice(insertAt, 0, created);

  // Close out the immediately preceding cue's endTime if it was still open
  if (insertAt > 0) {
    const prev = nextCues[insertAt - 1];
    if (prev && prev.endTime > created.startTime) {
      nextCues[insertAt - 1] = {
        ...prev,
        endTime: Math.max(prev.startTime, created.startTime - 0.05),
      };
    }
  }

  // Cap memory growth on very long streams
  if (nextCues.length > MAX_OBSERVED_CUES) {
    const overflow = nextCues.length - MAX_OBSERVED_CUES;
    nextCues.splice(0, overflow);
    const adjustedIndex = Math.max(0, insertAt - overflow);
    return {
      cues: nextCues,
      index: adjustedIndex,
      cue: nextCues[adjustedIndex] ?? created,
    };
  }

  return { cues: nextCues, index: insertAt, cue: created };
}
