const ASS_OVERRIDE_PATTERN = /\{[^}]*\}/g;
const HTML_TAG_PATTERN = /<\/?[a-zA-Z][^>]*>/g;
const ASS_NEWLINE_PATTERN = /\\N|\\n/g;
const ASS_HARD_SPACE_PATTERN = /\\h/g;
const DIALOGUE_DASH_PATTERN = /^[-–—]\s*/;

export function sanitizeSubtitleText(raw: string): string {
  const withoutTags = raw
    .replace(ASS_NEWLINE_PATTERN, "\n")
    .replace(ASS_HARD_SPACE_PATTERN, " ")
    .replace(ASS_OVERRIDE_PATTERN, "")
    .replace(HTML_TAG_PATTERN, "")
    .replace(/\r\n?/g, "\n");

  const lines = withoutTags
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter((line) => line.length > 0);

  return lines.join("\n");
}

/**
 * Unwraps soft TV-style subtitle line breaks into continuous flowing text so resizing
 * the subtitle box smoothly reflows between 1 wide line and 2–3 narrow lines, while
 * keeping intentional line breaks between different speakers in dialogue ("- Hi\n- Hey").
 */
export function reflowSubtitleLines(sanitizedText: string): string {
  if (!sanitizedText) return "";
  const lines = sanitizedText
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length <= 1) return lines[0] ?? "";

  const result: string[] = [];
  for (const line of lines) {
    if (result.length === 0) {
      result.push(line);
      continue;
    }
    if (DIALOGUE_DASH_PATTERN.test(line)) {
      result.push(line);
    } else {
      result[result.length - 1] = `${result[result.length - 1]} ${line}`;
    }
  }

  return result.join("\n");
}

export function collapseSubtitleContext(sanitizedText: string): string {
  return sanitizedText
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join(" ");
}
