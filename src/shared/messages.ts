import type {
  PlayerPreferences,
  TargetLanguageCode,
} from "../domain/settings/preferences";
import type { TextHighlightRange } from "../domain/translation/segment-alignment";
import type {
  UndoSaveInput,
  SaveVocabularyResult,
  UnmumbleUser,
  VocabularySearchMatch,
} from "../ports/vocabulary-provider";

export type ExtensionErrorCode =
  | "not_configured"
  | "unauthorized"
  | "validation"
  | "network"
  | "upstream";

export interface ExtensionErrorPayload {
  readonly code: ExtensionErrorCode;
  readonly message: string;
}

export type ExtensionRequest =
  | {
      readonly type: "TRANSLATE_TEXT";
      readonly text: string;
      readonly context: string;
      readonly targetLanguage?: TargetLanguageCode;
      readonly highlightSpan?: TextHighlightRange;
    }
  | {
      readonly type: "UNMUMBLE_STATUS";
    }
  | {
      readonly type: "UNMUMBLE_LOOKUP_PHRASE";
      readonly term: string;
      readonly translation: string;
    }
  | {
      readonly type: "UNMUMBLE_SAVE_PHRASE";
      readonly text: string;
      readonly translation: string;
      readonly context: string;
    }
  | {
      readonly type: "UNMUMBLE_UNDO_SAVE";
      readonly input: UndoSaveInput;
    }
  | {
      readonly type: "UNMUMBLE_OPEN_LOGIN";
    }
  | {
      readonly type: "SETTINGS_GET_STATE";
    }
  | {
      readonly type: "SETTINGS_SAVE_PREFERENCES";
      readonly preferences: Partial<PlayerPreferences>;
    }
  | {
      readonly type: "SETTINGS_SET_DEEPL_KEY";
      readonly apiKey: string;
    }
  | {
      readonly type: "SETTINGS_DELETE_DEEPL_KEY";
    };

export interface SettingsStatePayload {
  readonly preferences: PlayerPreferences;
  readonly hasDeepLKey: boolean;
  readonly unmumbleUser: UnmumbleUser | null;
}

export type ExtensionResponse<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: ExtensionErrorPayload };

export type TranslateResponse = ExtensionResponse<{
  readonly accountId: string;
  readonly translation: string;
  readonly highlightRanges?: readonly TextHighlightRange[];
}>;
export type UnmumbleStatusResponse = ExtensionResponse<{ readonly user: UnmumbleUser | null }>;
export type UnmumbleLookupResponse = ExtensionResponse<{
  readonly match: VocabularySearchMatch;
}>;
export type UnmumbleSaveResponse = ExtensionResponse<SaveVocabularyResult>;
export type SettingsStateResponse = ExtensionResponse<SettingsStatePayload>;
export type EmptyOkResponse = ExtensionResponse<{ readonly done: true }>;

// Worker → the single content frame that owns the browser selection.
export interface PageSelectionRequest {
  readonly type: "TRANSLATE_PAGE_SELECTION";
  readonly text: string;
  readonly pageHost: string;
  readonly documentUrl: string;
}
