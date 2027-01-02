import { t } from "../shared/i18n";
import type { UndoSaveInput } from "../ports/vocabulary-provider";
import type { TextHighlightRange } from "../domain/translation/segment-alignment";
import type {
  EmptyOkResponse,
  ExtensionRequest,
  ExtensionResponse,
  TranslateResponse,
  UnmumbleLookupResponse,
  UnmumbleSaveResponse,
  UnmumbleStatusResponse,
} from "../shared/messages";

async function sendMessage<T>(request: ExtensionRequest): Promise<ExtensionResponse<T>> {
  try {
    if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
      return {
        ok: false,
        error: {
          code: "network",
          message: t("extensionReloaded"),
        },
      };
    }
    const response = (await chrome.runtime.sendMessage(request)) as
      | ExtensionResponse<T>
      | undefined;
    if (!response) {
      return {
        ok: false,
        error: {
          code: "network",
          message: t("workerUnavailable"),
        },
      };
    }
    return response;
  } catch {
    return {
      ok: false,
      error: { code: "network", message: t("workerUnavailable") },
    };
  }
}

export async function requestTranslation(
  text: string,
  context: string,
  options?: { readonly highlightSpan?: TextHighlightRange },
): Promise<TranslateResponse> {
  return sendMessage({
    type: "TRANSLATE_TEXT",
    text,
    context,
    ...(options?.highlightSpan ? { highlightSpan: options.highlightSpan } : {}),
  });
}

export async function requestUnmumbleLookup(
  term: string,
  translation: string,
): Promise<UnmumbleLookupResponse> {
  return sendMessage({ type: "UNMUMBLE_LOOKUP_PHRASE", term, translation });
}

export async function requestUnmumbleSave(
  text: string,
  translation: string,
  context: string,
): Promise<UnmumbleSaveResponse> {
  return sendMessage({
    type: "UNMUMBLE_SAVE_PHRASE",
    text,
    translation,
    context,
  });
}

export async function requestUndoSave(input: UndoSaveInput): Promise<EmptyOkResponse> {
  return sendMessage({ type: "UNMUMBLE_UNDO_SAVE", input });
}

export async function requestUnmumbleStatus(): Promise<UnmumbleStatusResponse> {
  return sendMessage({ type: "UNMUMBLE_STATUS" });
}

export async function requestOpenUnmumbleLogin(): Promise<void> {
  await sendMessage({ type: "UNMUMBLE_OPEN_LOGIN" });
}
