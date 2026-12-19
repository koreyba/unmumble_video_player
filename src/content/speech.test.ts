import { describe, expect, it, vi } from "vitest";
import {
  isSpeechSupported,
  selectPreferredEnglishVoice,
  speakTerm,
} from "./speech";

function makeVoice(
  name: string,
  lang: string,
  isDefault = false,
): SpeechSynthesisVoice {
  return {
    name,
    lang,
    default: isDefault,
    localService: true,
    voiceURI: name,
  };
}

class MockUtterance {
  text: string;
  lang = "";
  rate = 1;
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

function createMockSpeechWindow(voices: readonly SpeechSynthesisVoice[] = []) {
  const spoken: MockUtterance[] = [];
  const cancel = vi.fn();
  const speak = vi.fn((utterance: MockUtterance) => {
    spoken.push(utterance);
  });
  const getVoices = vi.fn(() => [...voices]);

  const win = {
    speechSynthesis: {
      speak,
      cancel,
      getVoices,
    },
    SpeechSynthesisUtterance: MockUtterance,
  } as unknown as Window;

  return { win, spoken, speak, cancel, getVoices };
}

describe("selectPreferredEnglishVoice", () => {
  it("prefers Google US English over other English voices", () => {
    const voices = [
      makeVoice("Samantha", "en-US", true),
      makeVoice("Google UK English Female", "en-GB"),
      makeVoice("Google US English", "en-US"),
      makeVoice("Russian", "ru-RU"),
    ];

    expect(selectPreferredEnglishVoice(voices)?.name).toBe("Google US English");
  });

  it("avoids novelty macOS voices and picks a natural English voice", () => {
    const voices = [
      makeVoice("Albert", "en-US"),
      makeVoice("Bubbles", "en-US"),
      makeVoice("Eddy (English (US))", "en-US"),
      makeVoice("Samantha", "en-US"),
    ];

    expect(selectPreferredEnglishVoice(voices)?.name).toBe("Samantha");
  });

  it("returns null when no English voices exist", () => {
    const voices = [makeVoice("Milena", "ru-RU"), makeVoice("Anna", "de-DE")];
    expect(selectPreferredEnglishVoice(voices)).toBeNull();
  });
});

describe("speakTerm", () => {
  it("normalizes whitespace, selects preferred voice, and notifies lifecycle callbacks", () => {
    const googleUs = makeVoice("Google US English", "en-US");
    const { win, spoken, cancel, speak } = createMockSpeechWindow([googleUs]);
    const onStart = vi.fn();
    const onEnd = vi.fn();

    expect(isSpeechSupported(win)).toBe(true);

    speakTerm("  look   up  ", { win, onStart, onEnd });

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(spoken[0]?.text).toBe("look up");
    expect(spoken[0]?.voice).toBe(googleUs);
    expect(spoken[0]?.lang).toBe("en-US");

    spoken[0]?.onstart?.();
    expect(onStart).toHaveBeenCalledTimes(1);

    spoken[0]?.onend?.();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("stops playback and suppresses stale onend/onerror callbacks", () => {
    const { win, spoken, cancel } = createMockSpeechWindow();
    const onEnd = vi.fn();
    const onError = vi.fn();

    const handle = speakTerm("photon", { win, onEnd, onError });
    handle.stop();

    expect(cancel).toHaveBeenCalledTimes(2);
    spoken[0]?.onend?.();
    spoken[0]?.onerror?.();
    expect(onEnd).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("gracefully finishes without throwing when speechSynthesis is unavailable", () => {
    const unsupportedWin = {} as Window;
    const onEnd = vi.fn();

    expect(isSpeechSupported(unsupportedWin)).toBe(false);
    const handle = speakTerm("photon", { win: unsupportedWin, onEnd });
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(() => handle.stop()).not.toThrow();
  });
});
