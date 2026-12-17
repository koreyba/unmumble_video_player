export const DYNAMIC_CONTENT_SCRIPT_ID = "unmumble-subtitles-dynamic";

export const ALL_SITES_ORIGINS: readonly string[] = ["https://*/*", "http://*/*"];

const BUILTIN_HOST_ORIGINS = new Set<string>([
  "https://unmumble.online/*",
  "https://api-free.deepl.com/*",
  "https://api.deepl.com/*",
]);

export interface ActiveSiteTarget {
  readonly originPattern: string;
  readonly hostname: string;
}

/**
 * Extracts a Chrome match pattern (`https://example.com/*`) from an http/https URL.
 * Returns null for restricted browser pages (`chrome://`, `about:`, `file://`, etc.).
 */
export function extractSiteOriginPattern(rawUrl: string | undefined): ActiveSiteTarget | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    if (!parsed.hostname) return null;
    return {
      originPattern: `${parsed.origin}/*`,
      hostname: parsed.hostname,
    };
  } catch {
    return null;
  }
}

/**
 * Filters a `chrome.permissions.getAll().origins` list down to user-granted website
 * match patterns, excluding the extension's fixed API host_permissions.
 */
export function filterGrantedSiteOrigins(origins: readonly string[] | undefined): string[] {
  if (!origins || origins.length === 0) return [];
  const unique = new Set<string>();
  for (const origin of origins) {
    if (!origin || BUILTIN_HOST_ORIGINS.has(origin)) continue;
    unique.add(origin);
  }
  return Array.from(unique);
}

export function hasAllSitesAccess(origins: readonly string[] | undefined): boolean {
  if (!origins) return false;
  return origins.includes("https://*/*") || origins.includes("<all_urls>");
}

/**
 * Synchronizes the extension's registered dynamic content script with whatever
 * website origins the user has explicitly granted via optional_host_permissions.
 */
export async function syncDynamicContentScripts(): Promise<string[]> {
  if (typeof chrome === "undefined" || !chrome.permissions || !chrome.scripting) {
    return [];
  }

  const allPerms = await chrome.permissions.getAll();
  const siteMatches = filterGrantedSiteOrigins(allPerms.origins);

  const existing = await chrome.scripting.getRegisteredContentScripts({
    ids: [DYNAMIC_CONTENT_SCRIPT_ID],
  });
  const isRegistered = existing.some((script) => script.id === DYNAMIC_CONTENT_SCRIPT_ID);

  if (siteMatches.length === 0) {
    if (isRegistered) {
      await chrome.scripting.unregisterContentScripts({
        ids: [DYNAMIC_CONTENT_SCRIPT_ID],
      });
    }
    return [];
  }

  const scriptDef: chrome.scripting.RegisteredContentScript = {
    id: DYNAMIC_CONTENT_SCRIPT_ID,
    matches: siteMatches,
    js: ["content.js"],
    allFrames: true,
    matchOriginAsFallback: true,
    runAt: "document_idle",
    persistAcrossSessions: true,
  };

  if (isRegistered) {
    await chrome.scripting.updateContentScripts([scriptDef]);
  } else {
    await chrome.scripting.registerContentScripts([scriptDef]);
  }

  return siteMatches;
}

/**
 * Injects the content script immediately into an already-open tab (and its accessible
 * frames) so the user does not have to reload the video after granting access.
 */
export async function injectSubtitlesIntoTab(tabId: number): Promise<void> {
  if (typeof chrome === "undefined" || !chrome.scripting) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ["content.js"],
    });
  } catch {
    // Ignore tabs or frames where script injection is disallowed by Chrome
  }
}
