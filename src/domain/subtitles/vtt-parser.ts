export interface TimedSubtitleCue {
  readonly startTime: number;
  readonly endTime: number;
  readonly text: string;
}

const TIMESTAMP_PATTERN =
  /^(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})$/;

function parseCueTimestamp(raw: string): number | null {
  const match = TIMESTAMP_PATTERN.exec(raw.trim());
  if (!match) return null;

  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = Number(match[4]);

  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    !Number.isFinite(millis)
  ) {
    return null;
  }

  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

export function parseSubtitleFile(raw: string): TimedSubtitleCue[] {
  const normalized = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const blocks = normalized.split(/\n{2,}/);
  const cues: TimedSubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    if (lines.length === 0) continue;
    const firstLine = lines[0] ?? "";
    if (
      firstLine.startsWith("WEBVTT") ||
      firstLine.startsWith("NOTE") ||
      firstLine.startsWith("STYLE")
    ) {
      continue;
    }

    const timingIndex = lines.findIndex((line) => line.includes("-->"));
    if (timingIndex < 0) continue;

    const timingLine = lines[timingIndex] ?? "";
    const [rawStart, rawEndPart] = timingLine.split("-->");
    if (!rawStart || !rawEndPart) continue;

    // WebVTT cues may include alignment settings after the end timestamp
    const rawEnd = rawEndPart.trim().split(/\s+/)[0] ?? "";
    const startTime = parseCueTimestamp(rawStart);
    const endTime = parseCueTimestamp(rawEnd);
    if (startTime === null || endTime === null || endTime < startTime) continue;

    const text = lines.slice(timingIndex + 1).join("\n").trim();
    if (!text) continue;

    cues.push({ startTime, endTime, text });
  }

  cues.sort((a, b) => a.startTime - b.startTime);
  return cues;
}

export function findActiveCueAtTime(
  cues: readonly TimedSubtitleCue[],
  currentTimeSeconds: number,
): TimedSubtitleCue | null {
  if (cues.length === 0 || !Number.isFinite(currentTimeSeconds)) return null;

  for (let i = cues.length - 1; i >= 0; i -= 1) {
    const cue = cues[i];
    if (
      cue &&
      currentTimeSeconds >= cue.startTime &&
      currentTimeSeconds <= cue.endTime
    ) {
      return cue;
    }
  }
  return null;
}
