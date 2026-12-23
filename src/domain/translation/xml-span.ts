import type { TextHighlightRange } from "./segment-alignment";

const HIGHLIGHT_TAG = "um";
const OPEN_TAG = `<${HIGHLIGHT_TAG}>`;
const CLOSE_TAG = `</${HIGHLIGHT_TAG}>`;

const NAMED_XML_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function escapeXmlText(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function decodeXmlEntity(entity: string): string | null {
  if (entity.startsWith("#x") || entity.startsWith("#X")) {
    const code = Number.parseInt(entity.slice(2), 16);
    if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
      return String.fromCodePoint(code);
    }
    return null;
  }
  if (entity.startsWith("#")) {
    const code = Number.parseInt(entity.slice(1), 10);
    if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
      return String.fromCodePoint(code);
    }
    return null;
  }
  return NAMED_XML_ENTITIES[entity] ?? null;
}

export function normalizeHighlightRanges(
  text: string,
  ranges: readonly TextHighlightRange[] | null | undefined,
): TextHighlightRange[] {
  if (!ranges || ranges.length === 0 || !text) return [];

  const trimmed = ranges
    .map((range) => {
      let start = Math.max(0, Math.min(text.length, range.start));
      let end = Math.max(0, Math.min(text.length, range.end));
      while (start < end && /\s/.test(text[start] ?? "")) start += 1;
      while (end > start && /\s/.test(text[end - 1] ?? "")) end -= 1;
      return { start, end };
    })
    .filter((range) => range.end > range.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  if (trimmed.length === 0) return [];

  const merged: TextHighlightRange[] = [];
  for (const range of trimmed) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) {
      merged[merged.length - 1] = {
        start: last.start,
        end: Math.max(last.end, range.end),
      };
    } else {
      merged.push(range);
    }
  }

  // Avoid highlighting literally the entire non-whitespace string.
  const firstNonWs = text.search(/\S/);
  const trimmedEnd = text.trimEnd().length;
  if (
    merged.length === 1 &&
    firstNonWs >= 0 &&
    merged[0] &&
    merged[0].start <= firstNonWs &&
    merged[0].end >= trimmedEnd
  ) {
    return [];
  }

  return merged;
}

export function wrapSpanWithXmlTag(
  text: string,
  span: TextHighlightRange,
): string | null {
  if (span.start < 0 || span.end <= span.start || span.end > text.length) {
    return null;
  }
  const before = text.slice(0, span.start);
  const target = text.slice(span.start, span.end);
  const after = text.slice(span.end);
  if (!target.trim()) return null;

  return `${escapeXmlText(before)}${OPEN_TAG}${escapeXmlText(target)}${CLOSE_TAG}${escapeXmlText(after)}`;
}

export interface ParsedXmlHighlight {
  readonly text: string;
  readonly highlightRanges: readonly TextHighlightRange[];
  readonly hadTags: boolean;
}

/**
 * Strips `<um>...</um>` highlight tags produced by DeepL XML tag handling,
 * decodes XML entities in one pass, and records exact character ranges in the
 * decoded plain-text output.
 */
export function parseXmlHighlightedTranslation(raw: string): ParsedXmlHighlight {
  let out = "";
  const rawRanges: TextHighlightRange[] = [];
  let activeStart: number | null = null;
  let hadTags = false;
  let validTags = true;
  let i = 0;

  while (i < raw.length) {
    if (raw.startsWith(OPEN_TAG, i)) {
      hadTags = true;
      if (activeStart === null) {
        activeStart = out.length;
      } else {
        validTags = false;
      }
      i += OPEN_TAG.length;
      continue;
    }

    if (raw.startsWith(CLOSE_TAG, i)) {
      hadTags = true;
      if (activeStart !== null) {
        rawRanges.push({ start: activeStart, end: out.length });
        activeStart = null;
      } else {
        validTags = false;
      }
      i += CLOSE_TAG.length;
      continue;
    }

    // Handle self-closing empty <um/> if DeepL ever emits one
    if (raw.startsWith(`<${HIGHLIGHT_TAG}/>`, i)) {
      hadTags = true;
      i += `<${HIGHLIGHT_TAG}/>`.length;
      continue;
    }

    if (raw[i] === "&") {
      const semi = raw.indexOf(";", i + 1);
      if (semi !== -1 && semi - i <= 10) {
        const decoded = decodeXmlEntity(raw.slice(i + 1, semi));
        if (decoded !== null) {
          out += decoded;
          i = semi + 1;
          continue;
        }
      }
    }

    out += raw[i];
    i += 1;
  }

  if (activeStart !== null) {
    validTags = false;
  }

  const trimmedStartOffset = out.length - out.trimStart().length;
  const cleanText = out.trim();
  const adjustedRanges =
    hadTags && validTags
      ? rawRanges.map((range) => ({
          start: range.start - trimmedStartOffset,
          end: range.end - trimmedStartOffset,
        }))
      : [];

  return {
    text: cleanText,
    highlightRanges: normalizeHighlightRanges(cleanText, adjustedRanges),
    hadTags: hadTags && validTags,
  };
}
