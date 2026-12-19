export interface SpeakTermOptions {
  readonly lang?: string;
  readonly rate?: number;
  readonly onStart?: () => void;
  readonly onEnd?: () => void;
  readonly onError?: () => void;
  readonly win?: Window;
}

export interface SpeechHandle {
  readonly stop: () => void;
}

const NOVELTY_VOICE_NAMES = new Set([
  "albert",
  "bad news",
  "bahh",
  "bells",
  "boing",
  "bubbles",
  "cellos",
  "eddy",
  "flo",
  "fred",
  "good news",
  "grandma",
  "grandpa",
  "jester",
  "junior",
  "kathy",
  "organ",
  "ralph",
  "reed",
  "rocko",
  "sandy",
  "shelley",
  "superstar",
  "trinoids",
  "whisper",
  "wobble",
  "zarvox",
]);

const PREFERRED_SYSTEM_VOICE_PATTERN =
  /\b(samantha|ava|allison|alex|daniel|karen|moira|tessa|serena|siri|aria|jenny|guy|natural|enhanced|premium|neural)\b/i;

function normalizeLangTag(lang: string): string {
  return lang.trim().replace(/_/g, "-").toLowerCase();
}

function isNoveltyVoice(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  if (NOVELTY_VOICE_NAMES.has(normalized)) return true;
  for (const novelty of NOVELTY_VOICE_NAMES) {
    if (normalized.startsWith(`${novelty} (`)) return true;
  }
  return false;
}

function scoreEnglishVoice(voice: SpeechSynthesisVoice, preferredLang: string): number {
  const lang = normalizeLangTag(voice.lang);
  const name = voice.name.trim();
  const lowerName = name.toLowerCase();

  let score = 0;

  if (lowerName === "google us english") {
    score += 1000;
  } else if (lowerName.startsWith("google uk english")) {
    score += 900;
  } else if (lowerName.includes("google")) {
    score += 800;
  } else if (PREFERRED_SYSTEM_VOICE_PATTERN.test(name)) {
    score += 500;
  }

  if (lang === preferredLang) {
    score += 120;
  } else if (lang === "en-us") {
    score += 100;
  } else if (lang === "en-gb") {
    score += 80;
  } else if (lang.startsWith("en-")) {
    score += 40;
  }

  if (voice.default) {
    score += 20;
  }

  return score;
}

export function selectPreferredEnglishVoice(
  voices: readonly SpeechSynthesisVoice[],
  preferredLang = "en-US",
): SpeechSynthesisVoice | null {
  const normalizedPreferred = normalizeLangTag(preferredLang);
  const englishVoices = voices.filter((voice) => {
    const lang = normalizeLangTag(voice.lang);
    return lang === "en" || lang.startsWith("en-");
  });

  if (englishVoices.length === 0) return null;

  const naturalVoices = englishVoices.filter((voice) => !isNoveltyVoice(voice.name));
  const candidates = naturalVoices.length > 0 ? naturalVoices : englishVoices;

  let best = candidates[0] ?? null;
  let bestScore = best ? scoreEnglishVoice(best, normalizedPreferred) : Number.NEGATIVE_INFINITY;

  for (let i = 1; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    if (!candidate) continue;
    const candidateScore = scoreEnglishVoice(candidate, normalizedPreferred);
    if (candidateScore > bestScore) {
      best = candidate;
      bestScore = candidateScore;
    }
  }

  return best;
}

type SpeechWindow = Window & {
  readonly SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance;
};

function resolveWindow(win?: Window): SpeechWindow | null {
  if (win) return win as SpeechWindow;
  return typeof window !== "undefined" ? (window as SpeechWindow) : null;
}

export function isSpeechSupported(win?: Window): boolean {
  const target = resolveWindow(win);
  if (!target) return false;
  return (
    typeof target.speechSynthesis?.speak === "function" &&
    typeof target.speechSynthesis?.cancel === "function" &&
    typeof target.SpeechSynthesisUtterance === "function"
  );
}

/**
 * Triggers Chromium's lazy voice list population before the user clicks Pronounce.
 */
export function warmUpSpeechVoices(win?: Window): void {
  const target = resolveWindow(win);
  if (!target || typeof target.speechSynthesis?.getVoices !== "function") return;
  try {
    target.speechSynthesis.getVoices();
  } catch {
    // Ignore if speech synthesis is restricted in this frame
  }
}

export function speakTerm(text: string, options: SpeakTermOptions = {}): SpeechHandle {
  const cleanText = text.trim().replace(/\s+/g, " ");
  const target = resolveWindow(options.win);
  const UtteranceCtor = target?.SpeechSynthesisUtterance;

  if (!cleanText || !target || !UtteranceCtor || !isSpeechSupported(target)) {
    options.onEnd?.();
    return { stop: () => {} };
  }

  const synth = target.speechSynthesis;
  const requestedLang = options.lang ?? "en-US";

  let active = true;
  const finish = (callback?: () => void) => {
    if (!active) return;
    active = false;
    callback?.();
  };

  try {
    synth.cancel();
  } catch {
    // Ignore cancel errors and attempt to speak
  }

  const utterance = new UtteranceCtor(cleanText);
  utterance.lang = requestedLang;
  utterance.rate = options.rate ?? 1;

  try {
    const voices = typeof synth.getVoices === "function" ? synth.getVoices() : [];
    const voice = selectPreferredEnglishVoice(voices, requestedLang);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang || requestedLang;
    }
  } catch {
    // Fall back to default voice with requestedLang
  }

  utterance.onstart = () => {
    if (active) {
      options.onStart?.();
    }
  };
  utterance.onend = () => {
    finish(options.onEnd);
  };
  utterance.onerror = () => {
    finish(options.onError ?? options.onEnd);
  };

  try {
    synth.speak(utterance);
  } catch {
    finish(options.onError ?? options.onEnd);
  }

  return {
    stop: () => {
      if (!active) return;
      active = false;
      utterance.onstart = null;
      utterance.onend = null;
      utterance.onerror = null;
      try {
        synth.cancel();
      } catch {
        // Ignore cancel failures during teardown
      }
    },
  };
}
