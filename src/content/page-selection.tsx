import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { ChromeExtensionStorage, STORAGE_KEYS } from "../background/storage";
import { parsePreferences, type PlayerPreferences } from "../domain/settings/preferences";
import type { PageSelectionRequest } from "../shared/messages";
import { collectFrameHosts, isAnyHostDisabled } from "../shared/site-access";
import { LookupPopover } from "./components/LookupPopover";
import { createPageLookupMount } from "./shadow-mount";
import { useLookup, type LookupInput, type SelectionAnchor } from "./use-lookup";

function PageLookup({ input, language, onClose, signal }: {
  input: LookupInput;
  language: PlayerPreferences["targetLanguage"];
  onClose: () => void;
  signal: AbortSignal;
}) {
  const { beginLookup, lookup, popoverActions } = useLookup(language, true);
  useEffect(() => {
    if (!signal.aborted) beginLookup(input);
  }, [beginLookup, input, signal]);
  return lookup && <LookupPopover lookup={lookup} onClose={onClose} {...popoverActions} />;
}

function selectionAnchor(): SelectionAnchor {
  const field = document.activeElement;
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    return field.getBoundingClientRect();
  }
  const selection = window.getSelection();
  if (selection?.rangeCount && !selection.isCollapsed) {
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    if (rect.height || rect.width) return rect;
  }
  // Some pages collapse the selection while the native menu is open.
  return { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 0, height: 0 };
}

function mountLookup(input: LookupInput, preferences: PlayerPreferences, session: AbortController) {
  const surface = createPageLookupMount();
  const root = createRoot(surface.mountPoint);
  const close = () => session.abort();
  const { signal } = session;
  const capture = { signal, capture: true };
  const dismissOutside = (event: Event) => {
    if (!event.composedPath().includes(surface.hostElement)) close();
  };
  window.addEventListener("pointerdown", dismissOutside, capture);
  window.addEventListener("scroll", dismissOutside, capture);
  window.addEventListener("resize", close, { signal });
  document.addEventListener("fullscreenchange", close, { signal });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  }, capture);
  signal.addEventListener("abort", () => {
    root.unmount();
    surface.destroy();
  }, { once: true });
  root.render(<PageLookup input={input} language={preferences.targetLanguage} onClose={close} signal={signal} />);
}

async function openSelection(request: PageSelectionRequest, session: AbortController) {
  const hosts = [...collectFrameHosts(window, document), request.pageHost];
  const enabled = (prefs: PlayerPreferences) =>
    prefs.enabled && !isAnyHostDisabled(prefs.disabledHosts, hosts);

  // Observe settings only for the lifetime of this command, including the initial read.
  const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== "local") return;
    const change = changes[STORAGE_KEYS.PREFERENCES];
    if (changes[STORAGE_KEYS.DEEPL_API_KEY]) session.abort();
    if (!change) return;
    const next = parsePreferences(change.newValue);
    // Never mix languages across chunks of one selection.
    if (!enabled(next) || next.targetLanguage !== parsePreferences(change.oldValue).targetLanguage) {
      session.abort();
    }
  };
  chrome.storage.onChanged.addListener(onChange);
  session.signal.addEventListener("abort", () => {
    chrome.storage.onChanged.removeListener(onChange);
  }, { once: true });
  window.addEventListener("pagehide", () => session.abort(), { signal: session.signal });

  const prefs = await new ChromeExtensionStorage().getPreferences();
  if (session.signal.aborted) return;
  if (!enabled(prefs) || location.href !== request.documentUrl) {
    session.abort();
    return;
  }

  // Chrome's snapshot is authoritative. Never read adjacent page text for context.
  mountLookup({
    mode: "page",
    term: request.text.normalize("NFC").trim().replace(/\s+/g, " "),
    anchor: selectionAnchor(),
    contextSentence: "",
    surroundingContext: "",
    translationContext: "",
  }, prefs, session);
}

export function listenForPageSelections(): void {
  let active: AbortController | undefined;
  chrome.runtime.onMessage.addListener((message: PageSelectionRequest, sender) => {
    if (sender.id !== chrome.runtime.id || message?.type !== "TRANSLATE_PAGE_SELECTION") return;
    if (location.href !== message.documentUrl || typeof message.text !== "string" || !message.text.trim()) return;
    if (document.activeElement instanceof HTMLInputElement && document.activeElement.type === "password") return;

    active?.abort();
    const session = new AbortController();
    active = session;
    session.signal.addEventListener("abort", () => { active = undefined; }, { once: true });
    void openSelection(message, session).catch(() => session.abort());
  });
}
