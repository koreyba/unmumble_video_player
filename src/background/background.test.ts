import { describe, expect, it, vi } from "vitest";
import { DEFAULT_PREFERENCES, type PlayerPreferences } from "../domain/settings/preferences";
import { DeepLClient, type DeepLClientError } from "./deepl-client";
import { routeExtensionMessage } from "./message-router";
import type { ExtensionStoragePort } from "./storage";
import { UnmumbleClient, type UnmumbleClientError } from "./unmumble-client";

class InMemoryStorage implements ExtensionStoragePort {
  preferences: PlayerPreferences = DEFAULT_PREFERENCES;
  deepLKey: string | null = null;

  async getPreferences(): Promise<PlayerPreferences> {
    return this.preferences;
  }

  async savePreferences(partial: Partial<PlayerPreferences>): Promise<PlayerPreferences> {
    this.preferences = { ...this.preferences, ...partial };
    return this.preferences;
  }

  async getDeepLKey(): Promise<string | null> {
    return this.deepLKey;
  }

  async setDeepLKey(apiKey: string): Promise<void> {
    this.deepLKey = apiKey.trim() || null;
  }

  async deleteDeepLKey(): Promise<void> {
    this.deepLKey = null;
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("DeepLClient", () => {
  it("routes :fx keys to Free host and sends sentence context when distinct", async () => {
    const mockFetch = vi.fn(async () =>
      jsonResponse({ translations: [{ text: "лай" }] }),
    );
    const client = new DeepLClient(mockFetch);

    const translated = await client.translate({
      apiKey: "test-key:fx",
      text: "bark",
      context: "The dog's bark woke us.",
      targetLanguage: "RU",
    });

    expect(translated).toBe("лай");
    expect(mockFetch).toHaveBeenCalledWith(
      "https://api-free.deepl.com/v2/translate",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "DeepL-Auth-Key test-key:fx",
        }),
        body: JSON.stringify({
          text: ["bark"],
          source_lang: "EN",
          target_lang: "RU",
          model_type: "prefer_quality_optimized",
          context: "The dog's bark woke us.",
        }),
      }),
    );
  });

  it("maps HTTP 403 to unauthorized error", async () => {
    const mockFetch = vi.fn(async () => jsonResponse({ message: "Forbidden" }, 403));
    const client = new DeepLClient(mockFetch);

    await expect(
      client.translate({
        apiKey: "bad-key",
        text: "hello",
        context: "",
        targetLanguage: "RU",
      }),
    ).rejects.toMatchObject({ code: "unauthorized" } satisfies Partial<DeepLClientError>);
  });

  it("uses DeepL XML tag handling to return exact highlight ranges for stitched sentences", async () => {
    const mockFetch = vi.fn(async () =>
      jsonResponse({
        translations: [
          { text: "Я сказал ему, что нам нужно <um>свалить прямо сейчас.</um>" },
        ],
      }),
    );
    const client = new DeepLClient(mockFetch);

    const result = await client.translateWithHighlight({
      apiKey: "test-key:fx",
      text: "I told him we should bail right now.",
      context: "I told him we should bail right now. He didn't listen.",
      targetLanguage: "RU",
      highlightSpan: { start: 21, end: 36 },
    });

    expect(result).toEqual({
      translation: "Я сказал ему, что нам нужно свалить прямо сейчас.",
      highlightRanges: [{ start: 28, end: 49 }],
    });
    expect(mockFetch).toHaveBeenCalledWith(
      "https://api-free.deepl.com/v2/translate",
      expect.objectContaining({
        body: JSON.stringify({
          text: ["I told him we should <um>bail right now.</um>"],
          source_lang: "EN",
          target_lang: "RU",
          model_type: "prefer_quality_optimized",
          tag_handling: "xml",
          tag_handling_version: "v2",
          outline_detection: false,
          non_splitting_tags: ["um"],
          context: "I told him we should bail right now. He didn't listen.",
        }),
      }),
    );
  });
});

describe("UnmumbleClient", () => {
  it("detects signed-in Google account from /api/me and returns null on 401", async () => {
    const signedInClient = new UnmumbleClient(async () =>
      jsonResponse({ user: { id: "u1", email: "user@gmail.com", name: "Denys" } }),
    );
    expect(await signedInClient.getCurrentUser()).toEqual({
      id: "u1",
      email: "user@gmail.com",
      name: "Denys",
    });

    const signedOutClient = new UnmumbleClient(async () => jsonResponse({ error: "Auth" }, 401));
    expect(await signedOutClient.getCurrentUser()).toBeNull();
  });

  it.each(["saved", "partial", "none"])("looks up the translation on the server (%s)", async (match) => {
    const mockFetch = vi.fn(async () => jsonResponse({ match }));
    const client = new UnmumbleClient(mockFetch);
    expect(await client.findSavedPhrase("  run ", " руководить,   управлять ")).toBe(match);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(
      "https://unmumble.online/api/phrases/lookup",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "run", translation: "руководить, управлять" }),
      }),
    );
  });

  it("rejects empty translations without sending a lookup or a save", async () => {
    const mockFetch = vi.fn();
    const client = new UnmumbleClient(mockFetch);
    await expect(client.findSavedPhrase("run", " ")).rejects.toMatchObject({ code: "validation" });
    await expect(client.savePhrase({ text: "run", translation: " ", context: "" }))
      .rejects.toMatchObject({ code: "validation" });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it.each([401, 403, 429, 500])("does not treat a lookup error (%i) as a new translation", async (status) => {
    const client = new UnmumbleClient(async () => jsonResponse({}, status));
    await expect(client.findSavedPhrase("run", "бегать")).rejects.toMatchObject({
      code: [401, 403].includes(status) ? "unauthorized" : "upstream",
    });
  });

  it("does not interpret malformed responses as a match or a successful save", async () => {
    const client = new UnmumbleClient(async () => jsonResponse({ match: true }));
    await expect(client.findSavedPhrase("run", "бегать")).rejects.toMatchObject({ code: "upstream" });
    await expect(client.savePhrase({ text: "run", translation: "бегать", context: "" }))
      .rejects.toMatchObject({ code: "upstream" });
  });

  it.each([200, 201])("accepts a confirmed save (%i) with a sentence", async (status) => {
    const mockFetch = vi.fn(async () =>
      jsonResponse({ id: "p-new", translation: "сдаваться", created: status === 201 }, status),
    );
    const client = new UnmumbleClient(mockFetch);
    const input = {
      text: "give up",
      translation: "сдаваться",
      context: "Never give up on it.",
    };
    expect(await client.savePhrase(input)).toEqual({
      status: status === 201 ? "added" : "existing",
      phraseId: "p-new",
      translation: "сдаваться",
    });
    expect(mockFetch).toHaveBeenCalledWith(
      "https://unmumble.online/api/phrases",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify(input),
      }),
    );
  });

  it("throws unauthorized when saving without session", async () => {
    const client = new UnmumbleClient(async () => jsonResponse({ error: "Unauthorized" }, 401));
    await expect(
      client.savePhrase({ text: "test", translation: "тест", context: "" }),
    ).rejects.toMatchObject({ code: "unauthorized" } satisfies Partial<UnmumbleClientError>);
  });

  it("reports the localized translation failure with its HTTP status", async () => {
    const client = new UnmumbleClient(async () => jsonResponse({ error: "Internal failure" }, 502));
    const getMessage = vi.fn((_key: string, value: string) => `Помилка перекладу (HTTP ${value}).`);
    vi.stubGlobal("chrome", { i18n: { getMessage } });
    try {
      await expect(client.translate({ text: "hello", context: "", targetLanguage: "RU" }))
        .rejects.toMatchObject({ code: "upstream", message: "Помилка перекладу (HTTP 502)." });
      expect(getMessage).toHaveBeenCalledWith("translateError", "502");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("translates via /api/translate with context and targetLang", async () => {
    const mockFetch = vi.fn(async () => jsonResponse({ translation: "выручка" }));
    const client = new UnmumbleClient(mockFetch);

    const translated = await client.translate({
      text: "revenue",
      context: "All the revenue goes here.",
      targetLanguage: "RU",
    });

    expect(translated).toBe("выручка");
    expect(mockFetch).toHaveBeenCalledWith(
      "https://unmumble.online/api/translate",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify({
          text: "revenue",
          context: "All the revenue goes here.",
          targetLang: "RU",
        }),
      }),
    );
  });
});

describe("Undo save", () => {
  const input = {
    phraseId: "p/1?", accountId: "u", updatedAt: "2026-12-26T14:00:00Z",
    text: "Run", translation: "бегать",
  };
  const card = {
    id: input.phraseId, updated_at: input.updatedAt, status: "to_learn",
    text: "run", translation: input.translation,
  };
  const snapshot = { user: { id: input.accountId }, phrases: [card] };

  it("only treats an explicit creation as a new save", async () => {
    const client = new UnmumbleClient(async () => jsonResponse({ id: "p", updated_at: "t" }));
    const saved = await client.savePhrase({ text: "run", translation: "бегать", context: "" });
    expect(saved).toMatchObject({ status: "existing", updatedAt: "t" });
  });

  it("checks and removes the newly saved ID without fetching the vocabulary", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse(snapshot))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    const result = await routeExtensionMessage({ type: "UNMUMBLE_UNDO_SAVE", input }, {
      storage: new InMemoryStorage(), deepl: new DeepLClient(vi.fn()),
      unmumble: new UnmumbleClient(fetch), openLoginTab: vi.fn(),
    });
    expect(result).toEqual({ ok: true, data: { done: true } });
    const url = "https://unmumble.online/api/phrases?id=p%2F1%3F";
    expect(fetch.mock.calls).toEqual([
      [url, expect.objectContaining({ method: "GET", credentials: "include", cache: "no-store" })],
      [url, expect.objectContaining({ method: "DELETE", credentials: "include" })],
    ]);
  });

  it.each([{ phraseId: " " }, { updatedAt: "" }, { accountId: "" }])(
    "does not send an incomplete undo (%j)", async (change) => {
      const fetch = vi.fn();
      await expect(new UnmumbleClient(fetch).undoSave({ ...input, ...change }))
        .rejects.toMatchObject({ code: "validation" });
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it.each([
    { user: { id: "another" } }, { phrases: [] }, { phrases: [card, card] },
    ...[{ id: "other" }, { updated_at: "changed" }, { status: "learning_now" },
      { text: "walk" }, { translation: "бегать, управлять" },
    ].map(change => ({ phrases: [{ ...card, ...change }] })),
  ])("leaves a changed card or session alone (%j)", async (change) => {
    const fetch = vi.fn(async () => jsonResponse({ ...snapshot, ...change }));
    await expect(new UnmumbleClient(fetch).undoSave(input)).rejects.toMatchObject({ code: "validation" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([200, 401, 500])("requires explicit removal confirmation (HTTP %i)", async status => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse(snapshot))
      .mockResolvedValueOnce(jsonResponse({}, status));
    await expect(new UnmumbleClient(fetch).undoSave(input)).rejects.toMatchObject({
      code: status === 401 ? "unauthorized" : "upstream",
    });
  });
});

describe("routeExtensionMessage", () => {
  it("passes the translation to the vocabulary lookup", async () => {
    const fetch = vi.fn(async () => jsonResponse({ match: "partial" }));
    const res = await routeExtensionMessage(
      { type: "UNMUMBLE_LOOKUP_PHRASE", term: "run", translation: "управлять, заведовать" },
      {
        storage: new InMemoryStorage(),
        deepl: new DeepLClient(vi.fn()),
        unmumble: new UnmumbleClient(fetch),
        openLoginTab: vi.fn(),
      },
    );
    expect(res).toEqual({ ok: true, data: { match: "partial" } });
    expect(fetch).toHaveBeenCalledWith(
      "https://unmumble.online/api/phrases/lookup",
      expect.objectContaining({
        body: JSON.stringify({ text: "run", translation: "управлять, заведовать" }),
      }),
    );
  });

  it("requires Unmumble sign-in before translating even if a custom DeepL key is saved", async () => {
    const storage = new InMemoryStorage();
    await storage.setDeepLKey("my-free-key:fx");
    const signedOutUnmumble = new UnmumbleClient(async () => jsonResponse({ error: "Auth" }, 401));

    const res = await routeExtensionMessage(
      { type: "TRANSLATE_TEXT", text: "revenue", context: "all the revenue?" },
      {
        storage,
        deepl: new DeepLClient(vi.fn()),
        unmumble: signedOutUnmumble,
        openLoginTab: vi.fn(async () => {}),
      },
    );

    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "unauthorized" }),
    });
  });

  it("uses Unmumble server translation by default when signed in and no custom DeepL key is set", async () => {
    const storage = new InMemoryStorage();
    const unmumbleFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/me")) {
        return jsonResponse({ user: { id: "u1", email: "user@gmail.com", name: "Denys" } });
      }
      if (url.endsWith("/api/translate")) {
        return jsonResponse({ translation: "выручка" });
      }
      return jsonResponse({}, 404);
    });
    const deeplFetch = vi.fn();

    const res = await routeExtensionMessage(
      { type: "TRANSLATE_TEXT", text: "revenue", context: "all the revenue?" },
      {
        storage,
        deepl: new DeepLClient(deeplFetch),
        unmumble: new UnmumbleClient(unmumbleFetch),
        openLoginTab: vi.fn(async () => {}),
      },
    );

    expect(res).toEqual({ ok: true, data: { translation: "выручка", accountId: "u1" } });
    expect(deeplFetch).not.toHaveBeenCalled();
  });

  it("distinguishes an invalid DeepL key from an expired Unmumble login", async () => {
    const storage = new InMemoryStorage();
    await storage.setDeepLKey("bad-key:fx");
    const res = await routeExtensionMessage(
      { type: "TRANSLATE_TEXT", text: "run", context: "I run every day." },
      {
        storage,
        deepl: new DeepLClient(async () => jsonResponse({}, 403)),
        unmumble: new UnmumbleClient(async () =>
          jsonResponse({ user: { id: "u1", email: "u@example.com" } }),
        ),
        openLoginTab: vi.fn(),
      },
    );
    expect(res).toEqual({ ok: false, error: expect.objectContaining({ code: "not_configured" }) });
  });

  it("uses custom DeepL key override via DeepLClient when signed in and a custom key is set", async () => {
    const storage = new InMemoryStorage();
    await storage.setDeepLKey("my-free-key:fx");
    const unmumbleFetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/api/me")) {
        return jsonResponse({ user: { id: "u1", email: "user@gmail.com", name: "Denys" } });
      }
      return jsonResponse({}, 404);
    });
    const deeplFetch = vi.fn(async () =>
      jsonResponse({ translations: [{ text: "выручка" }] }),
    );

    const res = await routeExtensionMessage(
      { type: "TRANSLATE_TEXT", text: "revenue", context: "all the revenue?" },
      {
        storage,
        deepl: new DeepLClient(deeplFetch),
        unmumble: new UnmumbleClient(unmumbleFetch),
        openLoginTab: vi.fn(async () => {}),
      },
    );

    expect(res).toEqual({ ok: true, data: { translation: "выручка", accountId: "u1" } });
    expect(deeplFetch).toHaveBeenCalledTimes(1);
  });
});
