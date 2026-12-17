export interface UnmumbleUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
}

export interface VocabularySearchMatch {
  readonly phraseId: string;
  readonly text: string;
  readonly translation: string;
  readonly category: string;
}

export interface SaveVocabularyInput {
  readonly text: string;
  readonly translation: string;
  readonly context: string;
}

export interface SaveVocabularyResult {
  readonly status: "added" | "existing";
  readonly phraseId: string;
  readonly translation: string;
}

export interface VocabularyProvider {
  getCurrentUser(): Promise<UnmumbleUser | null>;
  findSavedPhrase(term: string): Promise<VocabularySearchMatch | null>;
  savePhrase(input: SaveVocabularyInput): Promise<SaveVocabularyResult>;
}
