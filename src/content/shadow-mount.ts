import { t } from "../shared/i18n";
import { OVERLAY_CSS } from "./overlay-styles";
import { resolvePlayerRoot } from "./player-caption-dom";

const HOST_ATTR = "data-unmumble-overlay-host";

const BUBBLE_BLOCKED_EVENTS: readonly string[] = [
  "mousedown",
  "mousemove",
  "mouseup",
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
  "click",
  "dblclick",
  "auxclick",
  "contextmenu",
  "touchstart",
  "touchmove",
  "touchend",
  "wheel",
  "dragstart",
  "selectstart",
  "keydown",
  "keyup",
  "keypress",
];

// Events blocked in window capture phase when originating on the subtitle bar or corner bar,
// so host players (like player-venom) cannot initiate drag-to-seek or click-to-pause.
const CAPTURE_BLOCKED_ON_SUBTITLES: readonly string[] = [
  "mousedown",
  "mousemove",
  "mouseup",
  "touchstart",
  "touchmove",
  "touchend",
  "dragstart",
];

export interface ShadowMountHandle {
  readonly hostElement: HTMLDivElement;
  readonly shadowRoot: ShadowRoot;
  readonly mountPoint: HTMLDivElement;
  readonly syncParent: () => void;
  readonly destroy: () => void;
}

export function resolveOverlayContainer(video: HTMLVideoElement): HTMLElement {
  const doc = video.ownerDocument;
  const fsElement = doc.fullscreenElement;
  const playerRoot = resolvePlayerRoot(video);

  if (fsElement instanceof HTMLElement && fsElement !== video && fsElement.contains(video)) {
    // On YouTube, `fullscreenElement` is `<ytd-watch-flexy>` / `<ytd-app>` (the entire
    // scrollable watch page including comments). Keep mounting inside `playerRoot` when
    // it is already inside `fullscreenElement` so `inset: 0` matches the video frame.
    if (playerRoot && fsElement.contains(playerRoot)) {
      return playerRoot;
    }
    return fsElement;
  }

  if (playerRoot) {
    return playerRoot;
  }

  const parent = video.parentElement;
  if (parent) {
    return parent;
  }

  return doc.body;
}

function ensurePositioned(container: HTMLElement): void {
  const computed = container.ownerDocument.defaultView?.getComputedStyle(container);
  if (computed && computed.position === "static") {
    container.style.position = "relative";
  }
}

function isInsideSubtitleSurface(event: Event): boolean {
  const path = event.composedPath();
  for (const node of path) {
    if (
      node instanceof HTMLElement &&
      (node.classList.contains("um-sub-row") ||
        node.classList.contains("um-sub-box") ||
        node.classList.contains("um-corner-bar"))
    ) {
      return true;
    }
  }
  return false;
}

const PAGE_HOST_ATTR = "data-unmumble-page-lookup";

export function isPageLookupTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.hasAttribute(PAGE_HOST_ATTR);
}

function createShadowSurface(doc: Document, mode: ShadowRootMode) {
  const hostElement = doc.createElement("div");
  const shadowRoot = hostElement.attachShadow({ mode });

  const styleEl = doc.createElement("style");
  styleEl.textContent = OVERLAY_CSS;
  shadowRoot.appendChild(styleEl);

  const mountPoint = doc.createElement("div");
  mountPoint.lang = t("uiLanguage");
  mountPoint.className = "unmumble-root";
  shadowRoot.appendChild(mountPoint);

  // Stop all interactive events at the Shadow DOM host boundary so the player underneath
  // never receives clicks, drags, scrolls, or typing from our subtitles or popover.
  const stopAtHost = (event: Event) => {
    event.stopPropagation();
  };
  for (const type of BUBBLE_BLOCKED_EVENTS) {
    hostElement.addEventListener(type, stopAtHost);
  }

  const destroy = () => {
    for (const type of BUBBLE_BLOCKED_EVENTS) {
      hostElement.removeEventListener(type, stopAtHost);
    }
    hostElement.remove();
  };
  return { hostElement, shadowRoot, mountPoint, destroy };
}

export function createPageLookupMount() {
  const surface = createShadowSurface(document, "closed");
  const host = surface.hostElement;
  host.setAttribute(PAGE_HOST_ATTR, "");
  host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647";
  (document.fullscreenElement ?? document.documentElement).appendChild(host);
  return surface;
}

export function createShadowOverlayMount(video: HTMLVideoElement): ShadowMountHandle {
  const doc = video.ownerDocument;
  const win = doc.defaultView ?? window;

  const surface = createShadowSurface(doc, "open");
  const { hostElement } = surface;
  hostElement.setAttribute(HOST_ATTR, "true");
  hostElement.style.position = "absolute";
  hostElement.style.inset = "0";
  hostElement.style.pointerEvents = "none";
  hostElement.style.zIndex = "2147483640";
  hostElement.style.overflow = "visible";

  // Also intercept legacy mouse/touch drag events in window capture phase before host player
  // capture listeners can trigger horizontal drag-to-seek when selecting subtitle phrases.
  const stopCaptureOnSubtitles = (event: Event) => {
    if (isInsideSubtitleSurface(event)) {
      event.stopImmediatePropagation();
      if (event.type === "mousedown" || event.type === "dragstart") {
        event.preventDefault();
      }
    }
  };
  for (const type of CAPTURE_BLOCKED_ON_SUBTITLES) {
    win.addEventListener(type, stopCaptureOnSubtitles, true);
  }

  const syncParent = () => {
    const target = resolveOverlayContainer(video);
    ensurePositioned(target);
    if (hostElement.parentElement !== target) {
      target.appendChild(hostElement);
    }
  };

  syncParent();
  doc.addEventListener("fullscreenchange", syncParent);

  const destroy = () => {
    doc.removeEventListener("fullscreenchange", syncParent);
    for (const type of CAPTURE_BLOCKED_ON_SUBTITLES) {
      win.removeEventListener(type, stopCaptureOnSubtitles, true);
    }
    surface.destroy();
  };

  return { ...surface, syncParent, destroy };
}
