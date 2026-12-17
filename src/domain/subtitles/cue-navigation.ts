import type { ContextCueItem } from "./context-window";

const PRE_ROLL_SECONDS = 0.04;
const REPEAT_THRESHOLD_SECONDS = 0.85;

export interface CueNavigationTarget {
  readonly index: number;
  readonly seekTime: number;
  readonly cue: ContextCueItem;
}

function toTargetTime(startTime: number): number {
  return Math.max(0, startTime - PRE_ROLL_SECONDS);
}

function makeTarget(cues: readonly ContextCueItem[], index: number): CueNavigationTarget | null {
  const cue = cues[index];
  if (!cue) return null;
  return { index, seekTime: toTargetTime(cue.startTime), cue };
}

/**
 * Returns the target cue to repeat the active cue, or the most recently
 * finished cue if playback is currently in a silent gap.
 */
export function findRepeatCueTarget(
  cues: readonly ContextCueItem[],
  currentTimeSeconds: number,
): CueNavigationTarget | null {
  if (cues.length === 0 || !Number.isFinite(currentTimeSeconds)) return null;

  let lastEndedIndex = -1;
  for (let i = 0; i < cues.length; i += 1) {
    const cue = cues[i];
    if (!cue) continue;
    if (currentTimeSeconds >= cue.startTime - 0.1 && currentTimeSeconds <= cue.endTime) {
      return makeTarget(cues, i);
    }
    if (cue.startTime <= currentTimeSeconds) {
      lastEndedIndex = i;
    }
  }

  if (lastEndedIndex >= 0) {
    return makeTarget(cues, lastEndedIndex);
  }

  return makeTarget(cues, 0);
}

export function findRepeatCueTime(
  cues: readonly ContextCueItem[],
  currentTimeSeconds: number,
): number | null {
  return findRepeatCueTarget(cues, currentTimeSeconds)?.seekTime ?? null;
}

/**
 * Returns the target cue for the previous subtitle phrase.
 * - When an active rapid-step cursor index is provided, steps directly to `cursorIndex - 1`.
 * - Inside a cue: jumps to the previous cue (i - 1) so rapid Left presses step backward cleanly.
 * - In a silent gap after a cue ended (more than 0.85s after its start): jumps back to that
 *   just-finished cue first, then a second Left steps to the one before it.
 */
export function findPreviousCueTarget(
  cues: readonly ContextCueItem[],
  currentTimeSeconds: number,
  activeStepIndex?: number | null,
): CueNavigationTarget | null {
  if (cues.length === 0 || !Number.isFinite(currentTimeSeconds)) return null;

  if (
    activeStepIndex !== null &&
    activeStepIndex !== undefined &&
    activeStepIndex >= 0 &&
    activeStepIndex < cues.length
  ) {
    return makeTarget(cues, Math.max(0, activeStepIndex - 1));
  }

  let activeIndex = -1;
  let lastStartedIndex = -1;

  for (let i = 0; i < cues.length; i += 1) {
    const cue = cues[i];
    if (!cue) continue;
    if (currentTimeSeconds >= cue.startTime - 0.1 && currentTimeSeconds <= cue.endTime) {
      activeIndex = i;
    }
    if (cue.startTime <= currentTimeSeconds + 0.05) {
      lastStartedIndex = i;
    }
  }

  if (activeIndex >= 0) {
    return makeTarget(cues, Math.max(0, activeIndex - 1));
  }

  if (lastStartedIndex >= 0) {
    const recent = cues[lastStartedIndex];
    if (recent && currentTimeSeconds - recent.startTime <= REPEAT_THRESHOLD_SECONDS) {
      return makeTarget(cues, Math.max(0, lastStartedIndex - 1));
    }
    return makeTarget(cues, lastStartedIndex);
  }

  return makeTarget(cues, 0);
}

export function findPreviousCueTime(
  cues: readonly ContextCueItem[],
  currentTimeSeconds: number,
): number | null {
  return findPreviousCueTarget(cues, currentTimeSeconds)?.seekTime ?? null;
}

/**
 * Returns the target cue for the next subtitle phrase after currentTimeSeconds.
 */
export function findNextCueTarget(
  cues: readonly ContextCueItem[],
  currentTimeSeconds: number,
  activeStepIndex?: number | null,
): CueNavigationTarget | null {
  if (cues.length === 0 || !Number.isFinite(currentTimeSeconds)) return null;

  if (
    activeStepIndex !== null &&
    activeStepIndex !== undefined &&
    activeStepIndex >= 0 &&
    activeStepIndex < cues.length
  ) {
    const nextIndex = activeStepIndex + 1;
    return nextIndex < cues.length ? makeTarget(cues, nextIndex) : null;
  }

  for (let i = 0; i < cues.length; i += 1) {
    const cue = cues[i];
    if (cue && cue.startTime > currentTimeSeconds + 0.15) {
      return makeTarget(cues, i);
    }
  }

  return null;
}

export function findNextCueTime(
  cues: readonly ContextCueItem[],
  currentTimeSeconds: number,
): number | null {
  return findNextCueTarget(cues, currentTimeSeconds)?.seekTime ?? null;
}
