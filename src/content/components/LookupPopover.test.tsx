import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OVERLAY_CSS } from "../overlay-styles";
import type { ActiveLookupState } from "../use-lookup";
import { LookupPopover } from "./LookupPopover";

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

function makeLookup(overrides: Partial<ActiveLookupState> = {}): ActiveLookupState {
  return {
    term: "take for granted",
    contextSentence: "People often take for granted how fast it works.",
    surroundingContext: "People often take for granted how fast it works.",
    translationContext: "People often take for granted how fast it works.",
    startTokenId: 2,
    endTokenId: 4,
    anchor: { left: 300, top: 320, width: 120, height: 28 },
    translationStatus: "ready",
    translation: "принимать как должное",
    translationError: null,
    lineTranslationStatus: "idle",
    lineTranslation: "",
    lineTranslationError: null,
    unmumbleStatus: "ready",
    unmumbleError: null,
    ...overrides,
  };
}

function installSpeechMock() {
  const spoken: MockUtterance[] = [];
  const cancel = vi.fn();
  const speak = vi.fn((utterance: MockUtterance) => {
    spoken.push(utterance);
  });
  const getVoices = vi.fn(() => [
    {
      name: "Google US English",
      lang: "en-US",
      default: false,
      localService: false,
      voiceURI: "Google US English",
    } as SpeechSynthesisVoice,
  ]);

  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: { speak, cancel, getVoices },
  });
  Object.defineProperty(window, "SpeechSynthesisUtterance", {
    configurable: true,
    value: MockUtterance,
  });

  return { spoken, speak, cancel, getVoices };
}

describe("LookupPopover translation editor", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function editor(mode: "page" | "selection") {
    return (
      <LookupPopover
        lookup={makeLookup({ mode, term: "representing", translation: "представляющий" })}
        onClose={vi.fn()}
        onRetryTranslation={vi.fn()}
        onTranslateLine={vi.fn()}
        onChangeTranslation={vi.fn()}
        onToggleVocabulary={vi.fn()}
        onOpenUnmumbleLogin={vi.fn()}
      />
    );
  }

  it.each(["page", "selection"] as const)("uses native sizing without a nested scrollbar for %s", (mode) => {
    vi.stubGlobal("CSS", { supports: () => true });
    const view = render(<><style>{OVERLAY_CSS}</style>{editor(mode)}</>);
    const field = view.getByLabelText("Editable translation");
    expect(field.style.height).toBe("");
    const style = getComputedStyle(field);
    expect(style.overflow).toBe("hidden");
    expect(["", "none"]).toContain(style.maxHeight);
  });

  it("includes borders when the browser needs a manual height", () => {
    vi.stubGlobal("CSS", { supports: () => false });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(38);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(36);
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(37);
    const view = render(editor("page"));
    expect(view.getByLabelText("Editable translation").style.height).toBe("39px");
  });
});

describe("LookupPopover pronunciation button", () => {
  const originalSpeechSynthesis = Object.getOwnPropertyDescriptor(
    window,
    "speechSynthesis",
  );
  const originalUtterance = Object.getOwnPropertyDescriptor(
    window,
    "SpeechSynthesisUtterance",
  );

  afterEach(() => {
    if (originalSpeechSynthesis) {
      Object.defineProperty(window, "speechSynthesis", originalSpeechSynthesis);
    } else {
      Reflect.deleteProperty(window, "speechSynthesis");
    }

    if (originalUtterance) {
      Object.defineProperty(window, "SpeechSynthesisUtterance", originalUtterance);
    } else {
      Reflect.deleteProperty(window, "SpeechSynthesisUtterance");
    }
  });

  it("pronounces the selected phrase on click, toggles off on second click, and resets on end", () => {
    const { spoken, speak, cancel } = installSpeechMock();

    const { getByRole } = render(
      <LookupPopover
        lookup={makeLookup()}
        onClose={vi.fn()}
        onRetryTranslation={vi.fn()}
        onTranslateLine={vi.fn()}
        onChangeTranslation={vi.fn()}
        onToggleVocabulary={vi.fn()}
        onOpenUnmumbleLogin={vi.fn()}
      />,
    );

    const speakBtn = getByRole("button", { name: "Pronounce take for granted" });
    expect(speakBtn.getAttribute("aria-pressed")).toBe("false");

    // First click starts speaking the selected phrase
    fireEvent.click(speakBtn);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(spoken[0]?.text).toBe("take for granted");
    expect(speakBtn.getAttribute("aria-pressed")).toBe("true");
    expect(speakBtn.classList.contains("um-speak-btn--speaking")).toBe(true);

    // Second click while speaking stops immediately
    fireEvent.click(speakBtn);
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(speakBtn.getAttribute("aria-pressed")).toBe("false");

    // Clicking again speaks once more, and natural completion resets the button
    fireEvent.click(speakBtn);
    expect(speak).toHaveBeenCalledTimes(2);
    expect(speakBtn.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      spoken[1]?.onend?.();
    });
    expect(speakBtn.getAttribute("aria-pressed")).toBe("false");
  });

  it("stops ongoing speech when the selected term changes or popover closes", () => {
    const { cancel } = installSpeechMock();
    const onClose = vi.fn();

    const { getByRole, rerender, unmount } = render(
      <LookupPopover
        lookup={makeLookup({ term: "photon" })}
        onClose={onClose}
        onRetryTranslation={vi.fn()}
        onTranslateLine={vi.fn()}
        onChangeTranslation={vi.fn()}
        onToggleVocabulary={vi.fn()}
        onOpenUnmumbleLogin={vi.fn()}
      />,
    );

    fireEvent.click(getByRole("button", { name: "Pronounce photon" }));
    expect(cancel).toHaveBeenCalledTimes(1);

    // Selecting a new word stops the previous pronunciation
    rerender(
      <LookupPopover
        lookup={makeLookup({ term: "slit" })}
        onClose={onClose}
        onRetryTranslation={vi.fn()}
        onTranslateLine={vi.fn()}
        onChangeTranslation={vi.fn()}
        onToggleVocabulary={vi.fn()}
        onOpenUnmumbleLogin={vi.fn()}
      />,
    );
    expect(cancel).toHaveBeenCalledTimes(2);

    const nextBtn = getByRole("button", { name: "Pronounce slit" });
    expect(nextBtn.getAttribute("aria-pressed")).toBe("false");

    // Start speaking again and unmount -> stops cleanly
    fireEvent.click(nextBtn);
    expect(cancel).toHaveBeenCalledTimes(3);
    unmount();
    expect(cancel).toHaveBeenCalledTimes(4);
  });

  it("omits the speaker button when Web Speech API is unavailable", () => {
    Reflect.deleteProperty(window, "speechSynthesis");
    Reflect.deleteProperty(window, "SpeechSynthesisUtterance");

    const { queryByRole } = render(
      <LookupPopover
        lookup={makeLookup({ term: "photon" })}
        onClose={vi.fn()}
        onRetryTranslation={vi.fn()}
        onTranslateLine={vi.fn()}
        onChangeTranslation={vi.fn()}
        onToggleVocabulary={vi.fn()}
        onOpenUnmumbleLogin={vi.fn()}
      />,
    );

    expect(queryByRole("button", { name: /Pronounce/i })).toBeNull();
  });

  it("hides the Translate line button when the selected term already covers the full sentence modulo punctuation", () => {
    const { queryByRole } = render(
      <LookupPopover
        lookup={makeLookup({
          term: "You know, I've been thinking about time travel again",
          contextSentence: "You know, I've been thinking about time travel again.",
        })}
        onClose={vi.fn()}
        onRetryTranslation={vi.fn()}
        onTranslateLine={vi.fn()}
        onChangeTranslation={vi.fn()}
        onToggleVocabulary={vi.fn()}
        onOpenUnmumbleLogin={vi.fn()}
      />,
    );

    expect(queryByRole("button", { name: "Translate line" })).toBeNull();
  });

  it("renders full-line mode with a compact heading and single auto-growing textarea without duplicate line box", () => {
    const { spoken } = installSpeechMock();
    const onChangeTranslation = vi.fn();

    const { container, getByRole, getByLabelText } = render(
      <LookupPopover
        lookup={makeLookup({
          term: "You know, I've been thinking about time travel again",
          translation: "Знаешь, я снова задумывался о путешествиях во времени",
          mode: "full_line",
        })}
        onClose={vi.fn()}
        onRetryTranslation={vi.fn()}
        onTranslateLine={vi.fn()}
        onChangeTranslation={onChangeTranslation}
        onToggleVocabulary={vi.fn()}
        onOpenUnmumbleLogin={vi.fn()}
      />,
    );

    expect(container.querySelector(".um-popover--full-line")).not.toBeNull();
    expect(container.querySelector(".um-term--compact")?.textContent).toBe(
      "You know, I've been thinking about time travel again",
    );
    expect(container.querySelector("textarea.um-translation-input")).not.toBeNull();
    expect(container.querySelector(".um-line-translation")).toBeNull();

    fireEvent.change(getByLabelText("Editable translation"), {
      target: { value: "Знаешь, я снова думаю о путешествиях во времени" },
    });
    expect(onChangeTranslation).toHaveBeenCalledWith(
      "Знаешь, я снова думаю о путешествиях во времени",
    );

    fireEvent.click(
      getByRole("button", {
        name: "Pronounce You know, I've been thinking about time travel again",
      }),
    );
    expect(spoken[0]?.text).toBe(
      "You know, I've been thinking about time travel again",
    );
  });

  it("blurs the translation textarea on Enter without adding a newline and uses compact heading for long manual selections", () => {
    const { container, getByLabelText } = render(
      <LookupPopover
        lookup={makeLookup({
          term: "a remarkably long manually selected phrase",
          translation: "удивительно длинная выделенная фраза",
          mode: "selection",
        })}
        onClose={vi.fn()}
        onRetryTranslation={vi.fn()}
        onTranslateLine={vi.fn()}
        onChangeTranslation={vi.fn()}
        onToggleVocabulary={vi.fn()}
        onOpenUnmumbleLogin={vi.fn()}
      />,
    );

    expect(container.querySelector(".um-term--compact")).not.toBeNull();
    const textarea = getByLabelText("Editable translation") as HTMLTextAreaElement;
    textarea.focus();
    expect(document.activeElement).toBe(textarea);

    const enterAllowed = fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });
    expect(enterAllowed).toBe(false);
    expect(document.activeElement).not.toBe(textarea);

    textarea.focus();
    const shiftEnterAllowed = fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
    expect(shiftEnterAllowed).toBe(true);
  });

  it("shows Retry on translation error in full-line mode and triggers onRetryTranslation", () => {
    const onRetryTranslation = vi.fn();
    const { getByText, getByRole } = render(
      <LookupPopover
        lookup={makeLookup({
          mode: "full_line",
          translationStatus: "error",
          translation: "",
          translationError: { code: "network", message: "Network timeout" },
        })}
        onClose={vi.fn()}
        onRetryTranslation={onRetryTranslation}
        onTranslateLine={vi.fn()}
        onChangeTranslation={vi.fn()}
        onToggleVocabulary={vi.fn()}
        onOpenUnmumbleLogin={vi.fn()}
      />,
    );

    expect(getByText("Network timeout")).toBeTruthy();
    fireEvent.click(getByRole("button", { name: "Retry" }));
    expect(onRetryTranslation).toHaveBeenCalledTimes(1);
  });

  it("renders a layered custom orange underline bar in full-line and line-translation modes only when a highlight range is present", () => {
    const { container, rerender } = render(
      <LookupPopover
        lookup={makeLookup({
          mode: "full_line",
          term: "I told him we should bail right now.",
          translation: "Я сказал ему, что нам нужно свалить прямо сейчас.",
          translationHighlight: [{ start: 28, end: 49 }],
        })}
        onClose={vi.fn()}
        onRetryTranslation={vi.fn()}
        onTranslateLine={vi.fn()}
        onChangeTranslation={vi.fn()}
        onToggleVocabulary={vi.fn()}
        onOpenUnmumbleLogin={vi.fn()}
      />,
    );

    expect(container.querySelector(".um-translation-field")).not.toBeNull();
    expect(container.querySelector(".um-translation-backdrop .um-context-match")?.textContent).toBe(
      "свалить прямо сейчас.",
    );
    expect(container.querySelector("textarea.um-translation-input--layered")).not.toBeNull();

    // Styled with custom gradient bar (not plain text-decoration: underline)
    const matchRule = OVERLAY_CSS.match(/\.um-context-match\s*\{[^}]*\}/)?.[0] ?? "";
    expect(matchRule).toContain("background-image:");
    expect(matchRule).toContain("box-decoration-break: clone;");
    expect(matchRule).not.toContain("text-decoration: underline");

    // Word mode line translation also supports multiple highlight ranges (e.g. reordered DeepL XML spans)
    rerender(
      <LookupPopover
        lookup={makeLookup({
          mode: "selection",
          translationHighlight: null,
          lineTranslationStatus: "ready",
          lineTranslation: "Мы завтра уйдём.",
          lineTranslationHighlight: [
            { start: 0, end: 2 },
            { start: 10, end: 16 },
          ],
        })}
        onClose={vi.fn()}
        onRetryTranslation={vi.fn()}
        onTranslateLine={vi.fn()}
        onChangeTranslation={vi.fn()}
        onToggleVocabulary={vi.fn()}
        onOpenUnmumbleLogin={vi.fn()}
      />,
    );

    expect(container.querySelector(".um-translation-field")).toBeNull();
    expect(
      Array.from(container.querySelectorAll(".um-line-translation .um-context-match")).map(
        (el) => el.textContent,
      ),
    ).toEqual(["Мы", "уйдём."]);
  });
});
