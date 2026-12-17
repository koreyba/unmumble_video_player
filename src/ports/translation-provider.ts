import type { TargetLanguageCode } from "../domain/settings/preferences";

export interface TranslationRequest {
  readonly text: string;
  readonly context: string;
  readonly targetLanguage: TargetLanguageCode;
}

export interface TranslationResult {
  readonly translation: string;
}

export interface TranslationProvider {
  translate(request: TranslationRequest): Promise<TranslationResult>;
}
