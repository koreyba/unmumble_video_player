import { TRANSLATION_LIMIT } from "../domain/translation/page-text";
import { t } from "../shared/i18n";
import type {
  UndoSaveInput,
  SaveVocabularyInput,
  SaveVocabularyResult,
  UnmumbleTranslateInput,
  UnmumbleUser,
  VocabularyProvider,
  VocabularySearchMatch,
} from "../ports/vocabulary-provider";
import type { ExtensionErrorCode } from "../shared/messages";
import type { FetchLike } from "./deepl-client";

export const UNMUMBLE_ORIGIN = "https://unmumble.online";
export const UNMUMBLE_LOGIN_URL = `${UNMUMBLE_ORIGIN}/`;
const REQUEST_TIMEOUT_MS = 10_000;

export class UnmumbleClientError extends Error {
  constructor(
    readonly code: ExtensionErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "UnmumbleClientError";
  }
}

interface MeApiResponse {
  readonly user?: {
    readonly id?: unknown;
    readonly email?: unknown;
    readonly name?: unknown;
  };
}

function phrasePair(term: string, translation: string) {
  const cleanText = term.trim().replace(/\s+/g, " ");
  const cleanTranslation = translation.trim().replace(/\s+/g, " ");
  if (!cleanText || !cleanTranslation) {
    throw new UnmumbleClientError("validation", t("enterPhrase"));
  }
  return { text: cleanText, translation: cleanTranslation };
}

interface CreatePhraseApiResponse {
  readonly id?: unknown;
  readonly translation?: unknown;
  readonly created?: unknown;
  readonly updated_at?: unknown;
}

interface TranslateApiResponse {
  readonly translation?: unknown;
}

export class UnmumbleClient implements VocabularyProvider {
  private readonly fetchImpl: FetchLike;

  constructor(fetchImpl: FetchLike = globalThis.fetch.bind(globalThis)) {
    this.fetchImpl = fetchImpl;
  }

  async getCurrentUser(): Promise<UnmumbleUser | null> {
    const response = await this.request(`${UNMUMBLE_ORIGIN}/api/me`, {
      method: "GET",
    });

    if (response.status === 401 || response.status === 403) {
      return null;
    }

    if (!response.ok) {
      throw new UnmumbleClientError(
        "upstream",
        t("accountError", response.status),
      );
    }

    const payload = (await response.json().catch(() => null)) as MeApiResponse | null;
    const user = payload?.user;
    if (!user || typeof user.id !== "string" || typeof user.email !== "string") {
      return null;
    }

    return {
      id: user.id,
      email: user.email,
      name: typeof user.name === "string" ? user.name : user.email,
    };
  }

  async findSavedPhrase(term: string, translation: string): Promise<VocabularySearchMatch> {
    const response = await this.request(`${UNMUMBLE_ORIGIN}/api/phrases/lookup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(phrasePair(term, translation)),
    });

    if (response.status === 401 || response.status === 403) {
      throw new UnmumbleClientError(
        "unauthorized",
        t("signInForVocabulary"),
      );
    }

    if (!response.ok) {
      throw new UnmumbleClientError(
        "upstream",
        t("vocabularyError", response.status),
      );
    }

    const payload = (await response.json().catch(() => null)) as { match?: unknown } | null;
    const match = payload?.match;
    if (match !== "saved" && match !== "partial" && match !== "none") {
      throw new UnmumbleClientError("upstream", t("verifyTranslationError"));
    }
    return match;
  }

  async savePhrase(input: SaveVocabularyInput): Promise<SaveVocabularyResult> {
    const pair = phrasePair(input.text, input.translation);
    const context = input.context.trim().replace(/\s+/g, " ").slice(0, 1000);

    const response = await this.request(`${UNMUMBLE_ORIGIN}/api/phrases`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...pair,
        ...(context ? { context } : {}),
      }),
    });

    if (response.status === 401 || response.status === 403) {
      throw new UnmumbleClientError(
        "unauthorized",
        t("signInToSave"),
      );
    }

    const payload = (await response.json().catch(() => null)) as CreatePhraseApiResponse | null;
    if (!response.ok) {
      throw new UnmumbleClientError(
        "upstream",
        response.status === 409 ? t("cardChanged") : t("saveError", response.status),
      );
    }

    if (typeof payload?.id !== "string" || !payload.id.trim()) {
      throw new UnmumbleClientError("upstream", t("saveUnconfirmed"));
    }
    return {
      status: payload.created === true ? "added" : "existing",
      updatedAt: typeof payload.updated_at === "string" ? payload.updated_at : undefined,
      phraseId: payload.id,
      translation:
        typeof payload.translation === "string" ? payload.translation : pair.translation,
    };
  }

  async undoSave(input: UndoSaveInput): Promise<void> {
    const { phraseId, accountId, updatedAt } = input;
    if (!phraseId?.trim() || !accountId?.trim() || !updatedAt?.trim()) {
      throw new UnmumbleClientError("validation", t("verifyCardError"));
    }

    // Catalog IDs can be shared across accounts. Only undo this exact save.
    const url = `${UNMUMBLE_ORIGIN}/api/phrases?id=${encodeURIComponent(phraseId)}`;
    const data = await this.removalRequest(url, { method: "GET", cache: "no-store" });
    const owner = data.user as { id?: unknown } | undefined;
    const card = Array.isArray(data.phrases) && data.phrases.length === 1 ? data.phrases[0] : null;
    const pair = phrasePair(input.text, input.translation);
    if (
      owner?.id !== accountId || card?.id !== phraseId || card.updated_at !== updatedAt ||
      card.status !== "to_learn" || typeof card.text !== "string" ||
      card.text.toLowerCase() !== pair.text.normalize("NFC").toLowerCase() ||
      card.translation !== pair.translation
    ) {
      throw new UnmumbleClientError("validation", t("cardChanged"));
    }

    const deleted = await this.removalRequest(url, { method: "DELETE" });
    if (deleted.ok !== true) {
      throw new UnmumbleClientError("upstream", t("removeUnconfirmed"));
    }
  }

  private async removalRequest(url: string, init: RequestInit): Promise<Record<string, unknown>> {
    const response = await this.request(url, init);
    if (response.status === 401 || response.status === 403) {
      throw new UnmumbleClientError("unauthorized", t("signInToRemove"));
    }
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok || !data || typeof data !== "object") {
      throw new UnmumbleClientError("upstream", t("removeError"));
    }
    return data as Record<string, unknown>;
  }

  async translate(input: UnmumbleTranslateInput): Promise<string> {
    const text = input.text.trim().replace(/\s+/g, " ");
    const context = input.context.trim().replace(/\s+/g, " ").slice(0, 1000);

    if (!text) {
      throw new UnmumbleClientError("validation", t("selectText"));
    }

    const response = await this.request(`${UNMUMBLE_ORIGIN}/api/translate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text,
        ...(context && context.toLowerCase() !== text.toLowerCase() ? { context } : {}),
        ...(input.targetLanguage ? { targetLang: input.targetLanguage } : {}),
      }),
    });

    const payload = (await response.json().catch(() => null)) as TranslateApiResponse | null;

    if (response.status === 401) {
      throw new UnmumbleClientError("unauthorized", t("signInToTranslate"));
    }
    if (response.status === 403) {
      throw new UnmumbleClientError("upstream", t("translationBlocked"));
    }
    if (response.status === 503) {
      throw new UnmumbleClientError("not_configured", t("translationUnavailable"));
    }
    if (response.status === 400 && text.length > TRANSLATION_LIMIT) {
      throw new UnmumbleClientError("validation", t("translationLimit", TRANSLATION_LIMIT));
    }
    if (!response.ok) {
      throw new UnmumbleClientError("upstream", t("translateError", response.status));
    }

    const translated =
      typeof payload?.translation === "string" ? payload.translation.trim() : "";
    if (!translated) {
      throw new UnmumbleClientError("upstream", t("unmumbleEmpty"));
    }

    return translated;
  }

  private async request(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      return await this.fetchImpl(url, {
        ...init,
        credentials: "include",
        signal: controller.signal,
      });
    } catch (error) {
      const timedOut = error instanceof DOMException && error.name === "AbortError";
      throw new UnmumbleClientError(
        "network",
        timedOut
          ? t("unmumbleTimeout")
          : t("unmumbleUnavailable"),
      );
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
