import type { TargetLanguageCode } from "../domain/settings/preferences";
import {
  normalizeTranslationContext,
  resolveDeepLBaseUrl,
} from "../domain/translation/deepl-routing";
import type { TextHighlightRange } from "../domain/translation/segment-alignment";
import {
  parseXmlHighlightedTranslation,
  wrapSpanWithXmlTag,
} from "../domain/translation/xml-span";
import type { ExtensionErrorCode } from "../shared/messages";

const DEEPL_TIMEOUT_MS = 8_000;

export class DeepLClientError extends Error {
  constructor(
    readonly code: ExtensionErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "DeepLClientError";
  }
}

export type FetchLike = typeof fetch;

interface DeepLApiPayload {
  readonly translations?: ReadonlyArray<{ readonly text?: unknown }>;
  readonly message?: unknown;
}

export interface TranslateWithKeyParams {
  readonly apiKey: string;
  readonly text: string;
  readonly context: string;
  readonly targetLanguage: TargetLanguageCode;
  readonly highlightSpan?: TextHighlightRange;
}

export interface DeepLTranslationResult {
  readonly translation: string;
  readonly highlightRanges?: readonly TextHighlightRange[];
}

export class DeepLClient {
  private readonly fetchImpl: FetchLike;

  constructor(fetchImpl: FetchLike = globalThis.fetch.bind(globalThis)) {
    this.fetchImpl = fetchImpl;
  }

  async translate(params: TranslateWithKeyParams): Promise<string> {
    const result = await this.translateWithHighlight({
      ...params,
      highlightSpan: undefined,
    });
    return result.translation;
  }

  async translateWithHighlight(
    params: TranslateWithKeyParams,
  ): Promise<DeepLTranslationResult> {
    const apiKey = params.apiKey.trim();
    if (!apiKey) {
      throw new DeepLClientError(
        "not_configured",
        "Add your DeepL API key in the Unmumble extension popup.",
      );
    }

    const cleanText = params.text.trim().replace(/\s+/g, " ");
    if (!cleanText) {
      throw new DeepLClientError("validation", "Select a word or phrase to translate.");
    }

    const xmlText = params.highlightSpan
      ? wrapSpanWithXmlTag(cleanText, params.highlightSpan)
      : null;
    const cleanContext = normalizeTranslationContext(cleanText, params.context);
    const url = `${resolveDeepLBaseUrl(apiKey)}/v2/translate`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), DEEPL_TIMEOUT_MS);

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: "POST",
        headers: {
          Authorization: `DeepL-Auth-Key ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text: [xmlText ?? cleanText],
          source_lang: "EN",
          target_lang: params.targetLanguage,
          model_type: "prefer_quality_optimized",
          ...(xmlText
            ? {
                tag_handling: "xml",
                tag_handling_version: "v2",
                outline_detection: false,
                non_splitting_tags: ["um"],
              }
            : {}),
          ...(cleanContext ? { context: cleanContext } : {}),
        }),
        signal: controller.signal,
      });
    } catch (error) {
      const timedOut = error instanceof DOMException && error.name === "AbortError";
      throw new DeepLClientError(
        "network",
        timedOut ? "DeepL request timed out. Try again." : "Could not reach DeepL.",
      );
    } finally {
      clearTimeout(timeoutId);
    }

    const payload = (await response.json().catch(() => null)) as DeepLApiPayload | null;

    if (response.status === 403 || response.status === 401) {
      throw new DeepLClientError(
        "unauthorized",
        "DeepL rejected your API key. Check it in the extension popup.",
      );
    }

    if (response.status === 456) {
      throw new DeepLClientError(
        "upstream",
        "DeepL monthly character quota exceeded.",
      );
    }

    if (!response.ok) {
      const apiMessage =
        typeof payload?.message === "string" && payload.message.trim().length > 0
          ? payload.message
          : `DeepL returned HTTP ${response.status}.`;
      throw new DeepLClientError("upstream", apiMessage);
    }

    const firstText = payload?.translations?.[0]?.text;
    if (typeof firstText !== "string" || firstText.trim().length === 0) {
      throw new DeepLClientError("upstream", "DeepL returned an empty translation.");
    }

    if (xmlText) {
      const parsed = parseXmlHighlightedTranslation(firstText);
      if (!parsed.text) {
        throw new DeepLClientError("upstream", "DeepL returned an empty translation.");
      }
      return parsed.hadTags
        ? { translation: parsed.text, highlightRanges: parsed.highlightRanges }
        : { translation: parsed.text };
    }

    return { translation: firstText.trim() };
  }
}
