import { findExactVocabularyMatch } from "../domain/vocabulary/matching";
import type {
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
export const UNMUMBLE_LOGIN_URL = `${UNMUMBLE_ORIGIN}/login`;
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

interface RawPhraseRecord {
  readonly id?: unknown;
  readonly text?: unknown;
  readonly translation?: unknown;
  readonly status?: unknown;
}

interface ListPhrasesApiResponse {
  readonly phrases?: readonly RawPhraseRecord[];
}

interface CreatePhraseApiResponse {
  readonly id?: unknown;
  readonly translation?: unknown;
  readonly created?: unknown;
  readonly error?: unknown;
}

interface TranslateApiResponse {
  readonly translation?: unknown;
  readonly error?: unknown;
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
        `Could not check Unmumble account (HTTP ${response.status}).`,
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

  async findSavedPhrase(term: string): Promise<VocabularySearchMatch | null> {
    const response = await this.request(`${UNMUMBLE_ORIGIN}/api/phrases`, {
      method: "GET",
    });

    if (response.status === 401 || response.status === 403) {
      throw new UnmumbleClientError(
        "unauthorized",
        "Sign in with Google on unmumble.online to connect your vocabulary.",
      );
    }

    if (!response.ok) {
      throw new UnmumbleClientError(
        "upstream",
        `Could not read Unmumble vocabulary (HTTP ${response.status}).`,
      );
    }

    const payload = (await response.json().catch(() => null)) as ListPhrasesApiResponse | null;
    const rawList = Array.isArray(payload?.phrases) ? payload.phrases : [];

    const activeSaved: VocabularySearchMatch[] = [];
    for (const row of rawList) {
      if (
        typeof row.id === "string" &&
        typeof row.text === "string" &&
        typeof row.status === "string" &&
        row.status !== "pick"
      ) {
        activeSaved.push({
          phraseId: row.id,
          text: row.text,
          translation: typeof row.translation === "string" ? row.translation : "",
          category: row.status,
        });
      }
    }

    return findExactVocabularyMatch(term, activeSaved);
  }

  async savePhrase(input: SaveVocabularyInput): Promise<SaveVocabularyResult> {
    const text = input.text.trim().replace(/\s+/g, " ");
    const translation = input.translation.trim().replace(/\s+/g, " ");
    const context = input.context.trim().replace(/\s+/g, " ").slice(0, 1000);

    if (!text) {
      throw new UnmumbleClientError("validation", "Phrase text cannot be empty.");
    }

    const response = await this.request(`${UNMUMBLE_ORIGIN}/api/phrases`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text,
        ...(translation ? { translation } : {}),
        ...(context ? { context } : {}),
      }),
    });

    if (response.status === 401 || response.status === 403) {
      throw new UnmumbleClientError(
        "unauthorized",
        "Sign in with Google on unmumble.online to save words.",
      );
    }

    const payload = (await response.json().catch(() => null)) as CreatePhraseApiResponse | null;
    if (!response.ok) {
      const msg =
        typeof payload?.error === "string" && payload.error.trim().length > 0
          ? payload.error
          : `Could not save phrase to Unmumble (HTTP ${response.status}).`;
      throw new UnmumbleClientError("upstream", msg);
    }

    return {
      status: payload?.created === false ? "existing" : "added",
      phraseId: typeof payload?.id === "string" ? payload.id : "",
      translation:
        typeof payload?.translation === "string" ? payload.translation : translation,
    };
  }

  async translate(input: UnmumbleTranslateInput): Promise<string> {
    const text = input.text.trim().replace(/\s+/g, " ");
    const context = input.context.trim().replace(/\s+/g, " ").slice(0, 1000);

    if (!text) {
      throw new UnmumbleClientError("validation", "Select a word or phrase to translate.");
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
      throw new UnmumbleClientError(
        "unauthorized",
        "Sign in with Google on unmumble.online to translate subtitles.",
      );
    }

    if (response.status === 403) {
      throw new UnmumbleClientError(
        "upstream",
        typeof payload?.error === "string" && payload.error.trim().length > 0
          ? payload.error
          : "Translation request was blocked by unmumble.online.",
      );
    }

    if (response.status === 503) {
      throw new UnmumbleClientError(
        "not_configured",
        typeof payload?.error === "string" && payload.error.trim().length > 0
          ? payload.error
          : "Translation is not configured on unmumble.online yet.",
      );
    }

    if (!response.ok) {
      const msg =
        typeof payload?.error === "string" && payload.error.trim().length > 0
          ? payload.error
          : `Could not translate via Unmumble (HTTP ${response.status}).`;
      throw new UnmumbleClientError("upstream", msg);
    }

    const translated =
      typeof payload?.translation === "string" ? payload.translation.trim() : "";
    if (!translated) {
      throw new UnmumbleClientError("upstream", "Unmumble returned an empty translation.");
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
          ? "Unmumble request timed out. Try again."
          : "Could not connect to unmumble.online.",
      );
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
