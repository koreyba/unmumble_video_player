import { collapseSubtitleContext, sanitizeSubtitleText } from "../domain/subtitles/sanitize";

export const CAPTION_SUPPRESSED_ATTR = "data-unmumble-suppressed-caption";
const OVERLAY_HOST_SELECTOR = "[data-unmumble-overlay-host]";
const PLAYER_ROOT_SELECTOR = '.html5-video-player, .plyr, .video-js, [id^="oframe"]';

const DOM_CAPTION_SELECTORS: readonly string[] = [
  ".ytp-caption-window-container .caption-visual-line",
  ".ytp-caption-window-container .captions-text",
  'pjsdiv[id$="_subtitle"]',
  '[id^="pjs_"][id$="_subtitle"]',
  ".plyr__captions .plyr__caption",
  ".plyr__caption",
  ".allplay__caption",
  ".vjs-text-track-cue",
];

const IGNORED_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "TEMPLATE",
  "VIDEO",
  "AUDIO",
  "SOURCE",
  "TRACK",
  "BUTTON",
  "INPUT",
  "SELECT",
  "OPTION",
  "TEXTAREA",
  "SVG",
  "PATH",
  "CANVAS",
  "IFRAME",
]);

const UNSAFE_DESCENDANT_SELECTOR =
  "video, audio, button, input, select, textarea, [data-unmumble-overlay-host]";

export interface DiscoveredCaptionMatch {
  readonly element: HTMLElement;
  readonly candidateIndex: number;
  readonly text: string;
}

function findOutermostPjsRoot(video: HTMLVideoElement): HTMLElement | null {
  let current = video.closest<HTMLElement>("pjsdiv");
  if (!current) return null;
  while (current.parentElement && current.parentElement.tagName === "PJSDIV") {
    current = current.parentElement;
  }
  return current.parentElement && current.parentElement !== video.ownerDocument.body
    ? current.parentElement
    : current;
}

/**
 * Resolves the outer player wrapper (e.g. `.plyr`, `.video-js`, or PlayerJS
 * `#oframe*` / outermost `<pjsdiv>`) when present so overlays mount above
 * player wrappers that create their own stacking/overflow contexts.
 */
export function resolvePlayerRoot(video: HTMLVideoElement): HTMLElement | null {
  return video.closest<HTMLElement>(PLAYER_ROOT_SELECTOR) ?? findOutermostPjsRoot(video);
}

/**
 * Resolves the DOM subtree that contains both the video and any custom-rendered
 * player caption elements (works for Plyr, Video.js, and arbitrary iframe players).
 */
export function resolveCaptionSearchRoot(video: HTMLVideoElement): HTMLElement | null {
  const knownRoot = resolvePlayerRoot(video);
  if (knownRoot) return knownRoot;

  const doc = video.ownerDocument;
  const parent = video.parentElement;
  if (!parent) return doc.body;
  if (parent === doc.body) return doc.body;

  const grandParent = parent.parentElement;
  if (grandParent && grandParent !== doc.documentElement) {
    return grandParent;
  }

  return parent;
}

/**
 * A player can keep its tracks loaded and its last caption in the DOM after CC
 * is turned off. null means there is no switch we can read for this video.
 */
export function areHostCaptionsEnabled(video: HTMLVideoElement): boolean | null {
  const root = video.closest(".plyr, .allplay, .html5-video-player");
  if (!root) return null;
  const pressed = root.querySelector(
    '[data-plyr="captions"], [data-allplay="captions"], .ytp-subtitles-button',
  )?.getAttribute("aria-pressed");
  if (pressed === "true" || pressed === "false") return pressed === "true";
  if (root.matches(".html5-video-player")) return null;
  if (root.matches(".plyr--captions-active, .allplay--captions-active")) return true;
  if (root.matches(".plyr--captions-enabled, .allplay--captions-enabled")) return false;
  // Some Plyr forks populate captions directly without toggling the class.
  return readDomCaptionText(video).length > 0;
}

export function readElementLinesWithBreaks(element: HTMLElement): string {
  // Our own suppression uses visibility and opacity. Ignore only captions
  // removed from layout by the player itself.
  if (element.closest("[hidden], .vjs-hidden")) return "";
  const parts: string[] = [];

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.textContent) {
        parts.push(node.textContent.replace(/\s+/g, " "));
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if (el.tagName === "BR") {
      parts.push("\n");
      return;
    }
    if (IGNORED_TAGS.has(el.tagName) || el.hidden || el.style?.display === "none") return;

    const isBlockSeparator =
      parts.length > 0 &&
      (el.tagName === "DIV" || el.tagName === "P" || el.tagName === "LI");
    if (isBlockSeparator && !parts[parts.length - 1]?.endsWith("\n")) {
      parts.push("\n");
    }

    for (const child of el.childNodes) {
      walk(child);
    }
  };

  walk(element);
  return parts
    .join("")
    .split("\n")
    .map((line) => line.replace(/[ \t]{2,}/g, " ").trim())
    .filter((line) => line.length > 0)
    .join("\n");
}

/**
 * Reads currently rendered subtitle text from known custom-DOM caption containers
 * (such as Plyr's `.plyr__caption` or Video.js `.vjs-text-track-cue`).
 */
export function readDomCaptionText(video: HTMLVideoElement): string {
  const searchRoot = resolvePlayerRoot(video) ?? resolveCaptionSearchRoot(video);
  if (!searchRoot) return "";

  for (const selector of DOM_CAPTION_SELECTORS) {
    const nodes = searchRoot.querySelectorAll<HTMLElement>(selector);
    if (nodes.length === 0) continue;

    const lines: string[] = [];
    for (const node of nodes) {
      if (node.closest(OVERLAY_HOST_SELECTOR)) continue;
      const text = readElementLinesWithBreaks(node);
      if (text) {
        lines.push(text);
      }
    }
    if (lines.length > 0) {
      return lines.join("\n");
    }
  }

  return "";
}

/**
 * Normalizes caption text for fuzzy comparison between a hidden TextTrack cue
 * and a player's rendered DOM caption (used to pick the active language track
 * when multiple tracks are kept in `mode = "hidden"`).
 */
export function normalizeCaptionComparisonKey(rawText: string): string {
  return collapseSubtitleContext(sanitizeSubtitleText(rawText)).toLowerCase();
}

function isSafeCaptionContainer(element: HTMLElement, doc: Document): boolean {
  if (element === doc.body || element === doc.documentElement) return false;
  if (IGNORED_TAGS.has(element.tagName)) return false;
  if (element.closest(OVERLAY_HOST_SELECTOR)) return false;
  if (element.querySelector(UNSAFE_DESCENDANT_SELECTOR)) return false;
  return true;
}

function matchCandidateKey(
  elementKey: string,
  candidateKeys: readonly string[],
): { index: number; exact: boolean } | null {
  if (!elementKey) return null;

  for (let i = 0; i < candidateKeys.length; i += 1) {
    const key = candidateKeys[i];
    if (key && elementKey === key) {
      return { index: i, exact: true };
    }
  }

  for (let i = 0; i < candidateKeys.length; i += 1) {
    const key = candidateKeys[i];
    if (!key || key.length < 4 || elementKey.length < 4) continue;
    const lenDiff = Math.abs(elementKey.length - key.length);
    if (lenDiff <= 12 && (elementKey.includes(key) || key.includes(elementKey))) {
      return { index: i, exact: false };
    }
  }

  return null;
}

/**
 * Dynamically locates the host player's rendered subtitle DOM container by matching
 * rendered text against active hidden TextTrack cues.
 *
 * This works for any custom video player regardless of CSS class names:
 * 1) Identifies which hidden language track is actually displayed to the user.
 * 2) Returns the highest safe caption wrapper element so we can suppress duplicate
 *    native captions without affecting the video element or player controls.
 */
export function findMatchingCaptionElement(
  video: HTMLVideoElement,
  candidateKeys: readonly string[],
): DiscoveredCaptionMatch | null {
  if (candidateKeys.length === 0) return null;
  const searchRoot = resolveCaptionSearchRoot(video);
  if (!searchRoot) return null;

  const doc = video.ownerDocument;
  const elements = searchRoot.querySelectorAll<HTMLElement>("*");

  let bestExact: { el: HTMLElement; index: number; text: string; key: string } | null = null;
  let bestFuzzy: { el: HTMLElement; index: number; text: string; key: string } | null = null;

  for (const el of elements) {
    if (!isSafeCaptionContainer(el, doc)) continue;
    const rawText = readElementLinesWithBreaks(el);
    if (!rawText || rawText.length > 600) continue;

    const elKey = normalizeCaptionComparisonKey(rawText);
    const matched = matchCandidateKey(elKey, candidateKeys);
    if (!matched) continue;

    if (matched.exact) {
      bestExact = { el, index: matched.index, text: rawText, key: elKey };
      break;
    }
    if (!bestFuzzy) {
      bestFuzzy = { el, index: matched.index, text: rawText, key: elKey };
    }
  }

  const chosen = bestExact ?? bestFuzzy;
  if (!chosen) return null;

  // Climb to the outermost safe wrapper that contains only the caption text,
  // so suppressing it also hides its background box/padding without hiding controls.
  let container = chosen.el;
  while (container.parentElement && isSafeCaptionContainer(container.parentElement, doc)) {
    const parentText = readElementLinesWithBreaks(container.parentElement);
    const parentKey = normalizeCaptionComparisonKey(parentText);
    if (parentKey !== chosen.key) break;
    container = container.parentElement;
  }

  return {
    element: container,
    candidateIndex: chosen.index,
    text: chosen.text,
  };
}

export function isMutationOutsideOverlay(records: readonly MutationRecord[]): boolean {
  for (const record of records) {
    const target = record.target;
    const element =
      target instanceof HTMLElement ? target : target.parentElement;
    if (!element || !element.closest(OVERLAY_HOST_SELECTOR)) {
      return true;
    }
  }
  return false;
}
