import type { TargetLanguageCode } from "../settings/preferences";

export const DEEPL_FREE_HOST = "https://api-free.deepl.com";
export const DEEPL_PRO_HOST = "https://api.deepl.com";

export function resolveDeepLBaseUrl(apiKey: string): string {
  return apiKey.trim().endsWith(":fx") ? DEEPL_FREE_HOST : DEEPL_PRO_HOST;
}

export function normalizeTranslationContext(text: string, context: string): string {
  const cleanText = text.trim().replace(/\s+/g, " ");
  const cleanContext = context.trim().replace(/\s+/g, " ");
  if (!cleanContext || cleanContext.toLowerCase() === cleanText.toLowerCase()) {
    return "";
  }
  return cleanContext;
}

export function buildTranslationCacheKey(
  text: string,
  context: string,
  targetLanguage: TargetLanguageCode,
): string {
  const cleanText = text.trim().replace(/\s+/g, " ").toLowerCase();
  const cleanContext = normalizeTranslationContext(text, context).toLowerCase();
  return `${targetLanguage}::${cleanText}::${cleanContext}`;
}
