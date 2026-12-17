/**
 * Normalizes a hostname for per-site enable/disable checks (`www.youtube.com` -> `youtube.com`).
 */
export function normalizeSiteHost(rawHost: string | undefined): string | null {
  if (!rawHost) return null;
  const trimmed = rawHost.trim().toLowerCase().replace(/^www\./, "");
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Extracts a normalized hostname from an http/https URL.
 * Returns null for restricted browser pages (`chrome://`, `about:`, `file://`, etc.).
 */
export function extractNormalizedHost(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return normalizeSiteHost(parsed.hostname);
  } catch {
    return null;
  }
}

/**
 * Resolves the normalized hostnames associated with the current frame (its own host
 * plus its embedding parent host via `document.referrer` when running inside an iframe).
 */
export function collectFrameHosts(
  win: Pick<Window, "location" | "top">,
  doc: Pick<Document, "referrer">,
): string[] {
  const hosts = new Set<string>();
  const own = normalizeSiteHost(win.location?.hostname);
  if (own) hosts.add(own);

  if (win.top !== win && doc.referrer) {
    const parentHost = extractNormalizedHost(doc.referrer);
    if (parentHost) hosts.add(parentHost);
  }

  return Array.from(hosts);
}

/**
 * Returns true if any of the provided normalized hostnames is in the user's disabled list.
 */
export function isAnyHostDisabled(
  disabledHosts: readonly string[],
  candidateHosts: readonly string[],
): boolean {
  if (disabledHosts.length === 0 || candidateHosts.length === 0) return false;
  const set = new Set(disabledHosts);
  return candidateHosts.some((host) => set.has(host));
}

/**
 * Toggles a normalized hostname in or out of the disabled hosts list.
 */
export function toggleDisabledHost(
  disabledHosts: readonly string[],
  rawHost: string,
): string[] {
  const host = normalizeSiteHost(rawHost);
  if (!host) return [...disabledHosts];

  const exists = disabledHosts.includes(host);
  if (exists) {
    return disabledHosts.filter((item) => item !== host);
  }
  return [...disabledHosts, host];
}
