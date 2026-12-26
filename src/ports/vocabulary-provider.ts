export interface UnmumbleUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
}

export type VocabularySearchMatch = "saved" | "partial" | "none";

export interface SaveVocabularyInput {
  readonly text: string;
  readonly translation: string;
  readonly context: string;
}

export interface UndoSaveInput {
  readonly text: string;
  readonly translation: string;
  readonly accountId: string;
  readonly phraseId: string;
  readonly updatedAt: string;
}

export interface SaveVocabularyResult {
  readonly status: "added" | "existing";
  readonly updatedAt?: string;
  readonly phraseId: string;
  readonly translation: string;
}

export interface UnmumbleTranslateInput {
  readonly text: string;
  readonly context: string;
  readonly targetLanguage: string;
}

export interface VocabularyProvider {
  getCurrentUser(): Promise<UnmumbleUser | null>;
  findSavedPhrase(term: string, translation: string): Promise<VocabularySearchMatch>;
  savePhrase(input: SaveVocabularyInput): Promise<SaveVocabularyResult>;
  undoSave(input: UndoSaveInput): Promise<void>;
  translate(input: UnmumbleTranslateInput): Promise<string>;
}
