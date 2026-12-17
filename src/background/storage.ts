import {
  DEFAULT_PREFERENCES,
  parsePreferences,
  type PlayerPreferences,
} from "../domain/settings/preferences";

export const STORAGE_KEYS = {
  PREFERENCES: "unmumble_ext_preferences_v1",
  DEEPL_API_KEY: "unmumble_ext_deepl_key_v1",
} as const;

export interface ExtensionStoragePort {
  getPreferences(): Promise<PlayerPreferences>;
  savePreferences(partial: Partial<PlayerPreferences>): Promise<PlayerPreferences>;
  getDeepLKey(): Promise<string | null>;
  setDeepLKey(apiKey: string): Promise<void>;
  deleteDeepLKey(): Promise<void>;
}

export class ChromeExtensionStorage implements ExtensionStoragePort {
  async getPreferences(): Promise<PlayerPreferences> {
    const result = await chrome.storage.local.get(STORAGE_KEYS.PREFERENCES);
    return parsePreferences(result[STORAGE_KEYS.PREFERENCES] ?? DEFAULT_PREFERENCES);
  }

  async savePreferences(partial: Partial<PlayerPreferences>): Promise<PlayerPreferences> {
    const current = await this.getPreferences();
    const merged = parsePreferences({ ...current, ...partial });
    await chrome.storage.local.set({ [STORAGE_KEYS.PREFERENCES]: merged });
    return merged;
  }

  async getDeepLKey(): Promise<string | null> {
    const result = await chrome.storage.local.get(STORAGE_KEYS.DEEPL_API_KEY);
    const raw = result[STORAGE_KEYS.DEEPL_API_KEY];
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  async setDeepLKey(apiKey: string): Promise<void> {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      await this.deleteDeepLKey();
      return;
    }
    await chrome.storage.local.set({ [STORAGE_KEYS.DEEPL_API_KEY]: trimmed });
  }

  async deleteDeepLKey(): Promise<void> {
    await chrome.storage.local.remove(STORAGE_KEYS.DEEPL_API_KEY);
  }
}
