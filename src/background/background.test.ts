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

  it("finds saved phrases ignoring catalog pick items and saves new phrases with context", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/phrases") && init?.method === "GET") {
        return jsonResponse({
          phrases: [
            { id: "p-pick", text: "give up", translation: "сдаваться", status: "pick" },
            { id: "p-saved", text: "revenue", translation: "выручка", status: "to_learn" },
          ],
        });
      }
      if (url.endsWith("/api/phrases") && init?.method === "POST") {
        return jsonResponse(
          { id: "p-new", translation: "сдаваться", created: true },
          201,
        );
      }
      return jsonResponse({}, 404);
    });

    const client = new UnmumbleClient(mockFetch);
    expect(await client.findSavedPhrase("give up")).toBeNull();
    expect((await client.findSavedPhrase("Revenue"))?.phraseId).toBe("p-saved");

    const saved = await client.savePhrase({
      text: "give up",
      translation: "сдаваться",
      context: "Never give up on it.",
    });
    expect(saved).toEqual({
      status: "added",
      phraseId: "p-new",
      translation: "сдаваться",
    });
  });

  it("throws unauthorized when saving without session", async () => {
    const client = new UnmumbleClient(async () => jsonResponse({ error: "Unauthorized" }, 401));
    await expect(
      client.savePhrase({ text: "test", translation: "тест", context: "" }),
    ).rejects.toMatchObject({ code: "unauthorized" } satisfies Partial<UnmumbleClientError>);
  });
});

describe("routeExtensionMessage", () => {
  it("returns not_configured when DeepL key is missing", async () => {
    const storage = new InMemoryStorage();
    const res = await routeExtensionMessage(
      { type: "TRANSLATE_TEXT", text: "revenue", context: "all the revenue?" },
      {
        storage,
        deepl: new DeepLClient(vi.fn()),
        unmumble: new UnmumbleClient(vi.fn()),
        openLoginTab: vi.fn(async () => {}),
      },
    );

    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "not_configured" }),
    });
  });

  it("reads DeepL key from storage and translates via DeepLClient", async () => {
    const storage = new InMemoryStorage();
    await storage.setDeepLKey("my-free-key:fx");
    const mockFetch = vi.fn(async () =>
      jsonResponse({ translations: [{ text: "выручка" }] }),
    );

    const res = await routeExtensionMessage(
      { type: "TRANSLATE_TEXT", text: "revenue", context: "all the revenue?" },
      {
        storage,
        deepl: new DeepLClient(mockFetch),
        unmumble: new UnmumbleClient(vi.fn()),
        openLoginTab: vi.fn(async () => {}),
      },
    );

    expect(res).toEqual({ ok: true, data: { translation: "выручка" } });
  });
});
