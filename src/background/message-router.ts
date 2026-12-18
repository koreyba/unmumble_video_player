import type { VocabularyProvider } from "../ports/vocabulary-provider";
import type {
  ExtensionErrorPayload,
  ExtensionRequest,
  ExtensionResponse,
} from "../shared/messages";
import { type DeepLClient, DeepLClientError } from "./deepl-client";
import type { ExtensionStoragePort } from "./storage";
import { UnmumbleClientError } from "./unmumble-client";

export interface MessageRouterDeps {
  readonly storage: ExtensionStoragePort;
  readonly deepl: DeepLClient;
  readonly unmumble: VocabularyProvider;
  readonly openLoginTab: () => Promise<void>;
}

function toErrorPayload(error: unknown): ExtensionErrorPayload {
  if (error instanceof DeepLClientError || error instanceof UnmumbleClientError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    return { code: "upstream", message: error.message };
  }
  return { code: "upstream", message: "Unexpected error." };
}

export async function routeExtensionMessage(
  request: ExtensionRequest,
  deps: MessageRouterDeps,
): Promise<ExtensionResponse<unknown>> {
  try {
    switch (request.type) {
      case "TRANSLATE_TEXT": {
        const [user, customApiKey, preferences] = await Promise.all([
          deps.unmumble.getCurrentUser(),
          deps.storage.getDeepLKey(),
          deps.storage.getPreferences(),
        ]);

        if (!user) {
          return {
            ok: false,
            error: {
              code: "unauthorized",
              message: "Sign in to Unmumble to translate subtitles.",
            },
          };
        }

        const targetLanguage = request.targetLanguage ?? preferences.targetLanguage;
        const translation = customApiKey
          ? await deps.deepl.translate({
              apiKey: customApiKey,
              text: request.text,
              context: request.context,
              targetLanguage,
            })
          : await deps.unmumble.translate({
              text: request.text,
              context: request.context,
              targetLanguage,
            });
        return { ok: true, data: { translation } };
      }

      case "UNMUMBLE_STATUS": {
        const user = await deps.unmumble.getCurrentUser();
        return { ok: true, data: { user } };
      }

      case "UNMUMBLE_LOOKUP_PHRASE": {
        try {
          const match = await deps.unmumble.findSavedPhrase(request.term);
          return { ok: true, data: { signedIn: true, match } };
        } catch (error) {
          if (error instanceof UnmumbleClientError && error.code === "unauthorized") {
            return { ok: true, data: { signedIn: false, match: null } };
          }
          throw error;
        }
      }

      case "UNMUMBLE_SAVE_PHRASE": {
        const saved = await deps.unmumble.savePhrase({
          text: request.text,
          translation: request.translation,
          context: request.context,
        });
        return { ok: true, data: saved };
      }

      case "UNMUMBLE_OPEN_LOGIN": {
        await deps.openLoginTab();
        return { ok: true, data: { done: true } };
      }

      case "SETTINGS_GET_STATE": {
        const [preferences, deepLKey, unmumbleUser] = await Promise.all([
          deps.storage.getPreferences(),
          deps.storage.getDeepLKey(),
          deps.unmumble.getCurrentUser().catch(() => null),
        ]);
        return {
          ok: true,
          data: {
            preferences,
            hasDeepLKey: deepLKey !== null,
            unmumbleUser,
          },
        };
      }

      case "SETTINGS_SAVE_PREFERENCES": {
        const preferences = await deps.storage.savePreferences(request.preferences);
        return { ok: true, data: { preferences } };
      }

      case "SETTINGS_SET_DEEPL_KEY": {
        await deps.storage.setDeepLKey(request.apiKey);
        return { ok: true, data: { done: true } };
      }

      case "SETTINGS_DELETE_DEEPL_KEY": {
        await deps.storage.deleteDeepLKey();
        return { ok: true, data: { done: true } };
      }
    }
  } catch (error) {
    return { ok: false, error: toErrorPayload(error) };
  }
}
