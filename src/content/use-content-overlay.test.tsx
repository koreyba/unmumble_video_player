import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEYS } from "../background/storage";
import type { ContextCueItem } from "../domain/subtitles/context-window";
import type { ExtensionRequest } from "../shared/messages";
import { ContentApp } from "./components/ContentApp";
import { createPageLookupMount } from "./shadow-mount";
import { type CueListener, type LiveSubtitleCue, VideoSubtitleBridge } from "./video-subtitle-bridge";

function installChromeMock(signedIn = true) {
  const listeners: Array<() => void> = [];
  const chromeMock = {
    storage: {
      local: {
        get: vi.fn(async () => ({})),
        set: vi.fn(async () => undefined),
      },
      onChanged: {
        addListener: vi.fn((fn: () => void) => listeners.push(fn)),
        removeListener: vi.fn(),
      },
    },
    runtime: {
      sendMessage: vi.fn(async (msg: { type?: string }) => {
        if (msg?.type === "UNMUMBLE_STATUS") {
          return {
            ok: true,
            data: {
              user: signedIn
                ? { id: "u1", email: "user@gmail.com", name: "Denys" }
                : null,
            },
          };
        }
        if (msg.type === "TRANSLATE_TEXT") return { ok: true, data: { translation: "фотон" } };
        if (msg.type === "UNMUMBLE_LOOKUP_PHRASE") return { ok: true, data: { match: "none" } };
        return { ok: true, data: {} };
      }),
    },
  };
  Object.defineProperty(globalThis, "chrome", {
    configurable: true,
    value: chromeMock,
  });
}

describe("ContentApp phrase navigation stability", () => {
  beforeEach(() => {
    installChromeMock();
  });

  it("leaves seek keys to the player when S hides subtitles and resumes from the new playback time", async () => {
    const video = document.createElement("video");
    const ad = document.createElement("video");
    Object.defineProperty(video, "clientWidth", { value: 1280 });
    video.currentTime = 3;
    video.play = vi.fn(async () => undefined);
    ad.play = vi.fn(async () => undefined);
    const cues = [
      { startTime: 2, endTime: 4, text: "First" },
      { startTime: 6, endTime: 8, text: "Second" },
      { startTime: 2784, endTime: 2786, text: "Distant" },
    ];
    const makeBridge = (element: HTMLVideoElement) => ({
      getVideo: () => element,
      getOrderedCues: () => cues,
      subscribe: (listener: CueListener) => {
        listener(element === ad ? null : { text: "First", surroundingContext: "First", startTime: 2 });
        return () => {};
      },
    }) as unknown as VideoSubtitleBridge;
    // Flush the sign-in effect and the resulting keyboard subscriptions before pressing keys.
    const view = await act(async () => render(<>
      <ContentApp bridge={makeBridge(ad)} />
      <ContentApp bridge={makeBridge(video)} />
    </>));
    view.container.append(ad, video);
    expect(view.getByLabelText("Next phrase")).toBeTruthy();
    const press = (code: string) => fireEvent.keyDown(document.body, { code });
    expect(press("ArrowRight")).toBe(false);
    expect(video.currentTime).toBeCloseTo(5.96);
    expect(press("KeyS")).toBe(false);
    expect(view.queryByLabelText("Next phrase")).toBeNull();

    vi.mocked(video.play).mockClear();
    const player = vi.fn();
    document.addEventListener("keydown", player);
    try {
      for (const code of ["ArrowRight", "ArrowLeft", "KeyR"]) {
        expect(press(code)).toBe(true);
      }
      expect(player).toHaveBeenCalledTimes(3);
      expect(video.currentTime).toBeCloseTo(5.96);
      expect(video.play).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", player);
    }

    video.currentTime = 3;
    expect(press("KeyS")).toBe(false);
    expect(press("ArrowRight")).toBe(false);
    expect(video.currentTime).toBeCloseTo(5.96);
    expect(ad.currentTime).toBe(0);
    expect(ad.play).not.toHaveBeenCalled();
  });

  it("drops the pending phrase as soon as Allplay turns CC off, even with cached text and hidden tracks", async () => {
    const root = document.createElement("div");
    root.className = "allplay allplay--captions-enabled allplay--captions-active";
    root.innerHTML = `
      <div class="allplay__video-wrapper"><video class="allplay__video"></video></div>
      <button data-allplay="captions" aria-pressed="true"></button>
      <div class="allplay__captions"><span class="allplay__caption">First</span></div>
    `;
    document.body.appendChild(root);
    const video = root.querySelector("video");
    const button = root.querySelector("button");
    if (!video || !button) throw new Error("Missing Allplay controls");
    video.currentTime = 3;
    video.play = vi.fn(async () => undefined);
    const first = { startTime: 2, endTime: 4, text: "First" };
    const last = { startTime: 2784, endTime: 2786, text: "Last" };
    const track = Object.assign(new EventTarget(), {
      mode: "hidden", kind: "captions", activeCues: [first], cues: [first, last],
    });
    Object.defineProperty(video, "textTracks", {
      value: Object.assign(new EventTarget(), { 0: track, length: 1 }),
    });
    const bridge = new VideoSubtitleBridge(video);
    const view = await act(async () => render(<ContentApp bridge={bridge} />));
    try {
      expect(view.getByLabelText("Next phrase")).toBeTruthy();
      expect(fireEvent.keyDown(video, { code: "ArrowRight" })).toBe(false);
      expect(view.container.textContent).toContain("Last");
      vi.mocked(video.play).mockClear();
      button.setAttribute("aria-pressed", "false");
      root.classList.remove("allplay--captions-active");
      // Check the source before the next animation frame, then let CC alone clear the preview.
      expect(bridge.getOrderedCues()).toEqual([]);
      await waitFor(() => expect(view.queryByLabelText("Next phrase")).toBeNull());
      for (const code of ["ArrowLeft", "ArrowRight", "KeyR"]) {
        expect(fireEvent.keyDown(video, { code })).toBe(true);
      }
      expect(video.currentTime).toBeCloseTo(2783.96);
      expect(video.play).not.toHaveBeenCalled();
      button.setAttribute("aria-pressed", "true");
      await view.findByLabelText("Next phrase");
    } finally {
      view.unmount();
      bridge.destroy();
      root.remove();
    }
  });

  it("keeps a DOM-only preview while a phrase seek is pending, then releases the keys if text stays absent", async () => {
    const root = document.createElement("div");
    root.id = "oframe-player";
    root.innerHTML = '<video></video><span id="pjs_player_subtitle">First</span>';
    document.body.appendChild(root);
    const video = root.querySelector("video");
    const line = root.querySelector("span");
    if (!video || !line) throw new Error("Missing PlayerJS elements");
    Object.defineProperty(video, "textTracks", { value: Object.assign(new EventTarget(), { length: 0 }) });
    let seeking = false;
    Object.defineProperty(video, "seeking", { get: () => seeking });
    video.currentTime = 2;
    video.play = vi.fn(async () => undefined);
    const bridge = new VideoSubtitleBridge(video);
    const view = await act(async () => render(<ContentApp bridge={bridge} />));
    try {
      expect(view.container.textContent).toContain("First");
      video.currentTime = 6;
      line.textContent = "Second";
      await waitFor(() => expect(view.container.textContent).toContain("Second"));

      expect(fireEvent.keyDown(video, { code: "ArrowLeft" })).toBe(false);
      expect(video.currentTime).toBeCloseTo(1.96);
      seeking = true;
      line.textContent = "";
      await act(async () => {
        fireEvent.timeUpdate(video);
        await new Promise(requestAnimationFrame);
      });
      expect(bridge.getOrderedCues()).toEqual([]);
      expect(view.container.textContent).toContain("First");
      expect(fireEvent.keyDown(video, { code: "ArrowRight" })).toBe(false);
      expect(video.currentTime).toBeCloseTo(5.96);

      seeking = false;
      fireEvent.seeked(video);
      await waitFor(() => expect(view.queryByLabelText("Next phrase")).toBeNull());
      expect(fireEvent.keyDown(video, { code: "ArrowLeft" })).toBe(true);
      expect(video.currentTime).toBeCloseTo(5.96);
    } finally {
      view.unmount();
      bridge.destroy();
      root.remove();
    }
  });

  it("uses the current time after the viewer seeks away from a pending phrase", async () => {
    const video = document.createElement("video");
    video.play = vi.fn(async () => undefined);
    video.currentTime = 3;
    const cues = [2, 6, 10, 100].map((startTime) => ({
      text: `Line ${startTime}`, startTime, endTime: startTime + 2,
    }));
    let emit: CueListener = () => {};
    const bridge = {
      getVideo: () => video,
      getOrderedCues: () => cues,
      subscribe: (listener: CueListener) => {
        emit = listener;
        listener({ text: "Line 2", surroundingContext: "Line 2", startTime: 2 });
        return () => {};
      },
    } as unknown as VideoSubtitleBridge;
    const view = await act(async () => render(<ContentApp bridge={bridge} />));
    expect(view.getByLabelText("Next phrase")).toBeTruthy();
    fireEvent.keyDown(document.body, { code: "ArrowRight" });
    expect(video.currentTime).toBeCloseTo(5.96);
    act(() => emit(null, true));
    expect(view.container.textContent).toContain("Line 6");
    video.currentTime = 50;
    fireEvent.seeking(video);
    expect(view.queryByLabelText("Next phrase")).toBeNull();
    fireEvent.keyDown(document.body, { code: "ArrowRight" });
    expect(video.currentTime).toBeCloseTo(99.96);
  });

  it("keeps the subtitle bar visible during seek gaps and supports rapid multi-click stepping", async () => {
    const video = document.createElement("video");
    let currentTime = 13.0;
    Object.defineProperty(video, "currentTime", {
      configurable: true,
      get: () => currentTime,
      set: (value: number) => {
        currentTime = value;
      },
    });
    Object.defineProperty(video, "paused", { configurable: true, value: false });
    video.play = vi.fn(async () => undefined);
    video.pause = vi.fn();

    const orderedCues: ContextCueItem[] = [
      { startTime: 2.0, endTime: 4.5, text: "First line." },
      { startTime: 6.0, endTime: 8.5, text: "Second line." },
      { startTime: 12.0, endTime: 15.0, text: "Third line." },
    ];

    const listeners = new Set<CueListener>();
    const emit = (cue: LiveSubtitleCue | null) => {
      for (const listener of listeners) {
        listener(cue);
      }
    };

    const fakeBridge = {
      getVideo: () => video,
      getOrderedCues: () => orderedCues,
      setLocalCues: vi.fn(),
      hasLocalCues: () => false,
      syncPlayerContainer: vi.fn(),
      destroy: vi.fn(),
      subscribe: (listener: CueListener) => {
        listeners.add(listener);
        listener({
          text: "Third line.",
          surroundingContext: "Second line. Third line.",
          startTime: 12.0,
        });
        return () => listeners.delete(listener);
      },
    } as unknown as VideoSubtitleBridge;

    const { getByLabelText, container } = render(<ContentApp bridge={fakeBridge} />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Third line.");

    // Click 1: step back to cue 2
    fireEvent.click(getByLabelText("Previous phrase"));
    expect(container.textContent).toContain("Second line.");
    expect(currentTime).toBeCloseTo(5.96, 2);

    // Host player transiently emits null while buffering/seeking -> bar MUST NOT disappear
    act(() => {
      emit(null);
    });
    expect(container.querySelector(".um-sub-box")).not.toBeNull();
    expect(container.textContent).toContain("Second line.");

    // Click 2 immediately while still in seek gap -> steps cleanly to cue 1
    fireEvent.click(getByLabelText("Previous phrase"));
    expect(container.textContent).toContain("First line.");
    expect(currentTime).toBeCloseTo(1.96, 2);

    // Click forward -> steps right back to cue 2
    fireEvent.click(getByLabelText("Next phrase"));
    expect(container.textContent).toContain("Second line.");
    expect(currentTime).toBeCloseTo(5.96, 2);
  });

  it("keeps the translation through video and Play clicks until the next cue, without toggling twice", async () => {
    const wrapper = document.createElement("div");
    const video = document.createElement("video");
    const playButton = document.createElement("button");
    playButton.className = "plyr__control plyr__control--overlaid";
    wrapper.appendChild(video);
    wrapper.appendChild(playButton);
    document.body.appendChild(wrapper);

    let paused = false;
    Object.defineProperty(video, "paused", {
      configurable: true,
      get: () => paused,
    });
    video.pause = vi.fn(() => {
      paused = true;
    });
    video.play = vi.fn(async () => {
      paused = false;
    });

    // Simulate Plyr's click-to-toggle handler on the video surface & play button
    const togglePlay = () => {
      if (paused) {
        void video.play();
      } else {
        video.pause();
      }
    };
    video.addEventListener("click", togglePlay);
    playButton.addEventListener("click", togglePlay);

    let emit!: CueListener;
    const fakeBridge = {
      getVideo: () => video,
      getOrderedCues: () => [{ startTime: 1, endTime: 4, text: "Quantum photon" }],
      setLocalCues: vi.fn(),
      hasLocalCues: () => false,
      syncPlayerContainer: vi.fn(),
      destroy: vi.fn(),
      subscribe: (listener: CueListener) => {
        emit = listener;
        listener({
          text: "Quantum photon",
          surroundingContext: "Quantum photon",
          startTime: 1,
        });
        return () => undefined;
      },
    } as unknown as VideoSubtitleBridge;

    const { container } = render(<ContentApp bridge={fakeBridge} />);
    await act(async () => {
      await Promise.resolve();
    });

    // 1. Click a word -> auto-pauses video and opens lookup popover
    const word = container.querySelector<HTMLElement>("[data-token-id]");
    if (!word) throw new Error("Expected subtitle word token");
    fireEvent.pointerDown(word, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(word, { button: 0, pointerId: 1 });
    await act(async () => {
      await Promise.resolve();
    });
    expect(paused).toBe(true);
    expect(container.querySelector(".um-popover")).not.toBeNull();

    // Click-to-toggle must not immediately re-pause the video.
    fireEvent.pointerDown(video, { button: 0 });
    fireEvent.click(video);
    expect(container.querySelector(".um-popover")).not.toBeNull();
    expect(paused).toBe(false);
    expect(video.play).toHaveBeenCalledTimes(1);

    // 3. Click a word again -> pauses, then click Plyr's Play <button> -> video stays PLAYING
    fireEvent.pointerDown(word, { button: 0, pointerId: 2 });
    fireEvent.pointerUp(word, { button: 0, pointerId: 2 });
    await act(async () => {
      await Promise.resolve();
    });
    expect(paused).toBe(true);

    fireEvent.pointerDown(playButton, { button: 0 });
    fireEvent.click(playButton);
    expect(container.querySelector(".um-popover")).not.toBeNull();
    expect(paused).toBe(false);

    act(() => emit({ text: "Next line", surroundingContext: "Next line", startTime: 4 }));
    expect(container.querySelector(".um-popover")).toBeNull();
    expect(container.querySelector(".um-word--selected")).toBeNull();
    expect(video.play).toHaveBeenCalledTimes(2);
    wrapper.remove();
  });

  it("stays inactive when the user is not signed in to Unmumble", async () => {
    installChromeMock(false);
    const video = document.createElement("video");
    const fakeBridge = {
      getVideo: () => video,
      getOrderedCues: () => [{ startTime: 1, endTime: 4, text: "Locked line" }],
      setLocalCues: vi.fn(),
      hasLocalCues: () => false,
      syncPlayerContainer: vi.fn(),
      destroy: vi.fn(),
      subscribe: (listener: CueListener) => {
        listener({
          text: "Locked line",
          surroundingContext: "Locked line",
          startTime: 1,
        });
        return () => undefined;
      },
    } as unknown as VideoSubtitleBridge;

    const { container } = render(<ContentApp bridge={fakeBridge} />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.querySelector(".um-sub-box")).toBeNull();
  });

  it("opens the lookup popover directly for the full subtitle line on translate button click and toggles closed on second click", async () => {
    installChromeMock();
    const send = vi.fn(async (msg: ExtensionRequest) => {
      if (msg.type === "UNMUMBLE_STATUS") {
        return { ok: true, data: { user: { id: "u1", email: "u@e.com", name: "Denys" } } };
      }
      if (msg.type === "TRANSLATE_TEXT") {
        return {
          ok: true,
          data: { translation: "Знаешь, я снова задумался о путешествиях во времени." },
        };
      }
      if (msg.type === "UNMUMBLE_LOOKUP_PHRASE") {
        return { ok: true, data: { match: "none" } };
      }
      return { ok: true, data: {} };
    });
    chrome.runtime.sendMessage = send as unknown as typeof chrome.runtime.sendMessage;

    const video = document.createElement("video");
    let paused = false;
    Object.defineProperty(video, "paused", {
      configurable: true,
      get: () => paused,
    });
    video.pause = vi.fn(() => {
      paused = true;
    });
    video.play = vi.fn(async () => {
      paused = false;
    });

    const lineText = "You know, I've been thinking\nabout time travel again.";
    const fakeBridge = {
      getVideo: () => video,
      getOrderedCues: () => [{ startTime: 1, endTime: 5, text: lineText }],
      setLocalCues: vi.fn(),
      hasLocalCues: () => false,
      syncPlayerContainer: vi.fn(),
      destroy: vi.fn(),
      subscribe: (listener: CueListener) => {
        listener({
          text: lineText,
          surroundingContext: "You know, I've been thinking about time travel again.",
          startTime: 1,
        });
        return () => undefined;
      },
    } as unknown as VideoSubtitleBridge;

    const { container, getByLabelText, getByDisplayValue, queryByText } = render(
      <ContentApp bridge={fakeBridge} />,
    );
    await act(async () => {
      await Promise.resolve();
    });

    const translateBtn = getByLabelText("Translate full line");
    await act(async () => {
      fireEvent.click(translateBtn);
    });

    expect(paused).toBe(true);
    const popover = container.querySelector(".um-popover");
    expect(popover).not.toBeNull();
    expect(popover?.classList.contains("um-popover--full-line")).toBe(true);
    expect(
      getByDisplayValue("Знаешь, я снова задумался о путешествиях во времени."),
    ).toBeTruthy();
    // Single auto-growing textarea with compact heading and no duplicated second line box
    expect(container.querySelector(".um-term--compact")?.textContent).toBe(
      "You know, I've been thinking about time travel again.",
    );
    expect(container.querySelector("textarea.um-translation-input")).not.toBeNull();
    expect(container.querySelector(".um-translation-backdrop")).toBeNull();
    expect(container.querySelector(".um-context-match")).toBeNull();
    expect(container.querySelector(".um-line-translation")).toBeNull();
    expect(queryByText("Translate line")).toBeNull();

    // Subtitle words remain clean without per-word highlight blocks
    expect(container.querySelectorAll(".um-word--selected")).toHaveLength(0);

    // Complete cue with no extra context stitched -> single request using full sentence
    expect(send).toHaveBeenCalledWith({
      type: "TRANSLATE_TEXT",
      text: "You know, I've been thinking about time travel again.",
      context: "You know, I've been thinking about time travel again.",
    });
    expect(send.mock.calls.filter(([msg]) => msg.type === "TRANSLATE_TEXT")).toHaveLength(1);

    // Clicking the translate button again dismisses the popover and resumes playback
    await act(async () => {
      fireEvent.click(translateBtn);
    });
    expect(container.querySelector(".um-popover")).toBeNull();
    expect(paused).toBe(false);
  });

  it("switches from a single-word lookup to full-line lookup on translate button click and supports saving the full line", async () => {
    installChromeMock();
    const send = vi.fn(async (msg: ExtensionRequest) => {
      if (msg.type === "UNMUMBLE_STATUS") {
        return { ok: true, data: { user: { id: "u1", email: "u@e.com", name: "Denys" } } };
      }
      if (msg.type === "TRANSLATE_TEXT") {
        const text = msg.text;
        return {
          ok: true,
          data: {
            translation:
              text === "Quantum" ? "Квантовый" : "Квантовый фотон проходит через щель",
          },
        };
      }
      if (msg.type === "UNMUMBLE_LOOKUP_PHRASE") {
        return { ok: true, data: { match: "none" } };
      }
      if (msg.type === "UNMUMBLE_SAVE_PHRASE") {
        return { ok: true, data: { status: "added" } };
      }
      return { ok: true, data: {} };
    });
    chrome.runtime.sendMessage = send as unknown as typeof chrome.runtime.sendMessage;

    const video = document.createElement("video");
    let paused = false;
    Object.defineProperty(video, "paused", { configurable: true, get: () => paused });
    video.pause = vi.fn(() => {
      paused = true;
    });
    video.play = vi.fn(async () => {
      paused = false;
    });

    const lineText = "Quantum photon crosses the slit.";
    const fakeBridge = {
      getVideo: () => video,
      getOrderedCues: () => [{ startTime: 1, endTime: 5, text: lineText }],
      setLocalCues: vi.fn(),
      hasLocalCues: () => false,
      syncPlayerContainer: vi.fn(),
      destroy: vi.fn(),
      subscribe: (listener: CueListener) => {
        listener({
          text: lineText,
          surroundingContext: lineText,
          startTime: 1,
        });
        return () => undefined;
      },
    } as unknown as VideoSubtitleBridge;

    const { container, getByLabelText, getByDisplayValue } = render(
      <ContentApp bridge={fakeBridge} />,
    );
    await act(async () => {});

    // 1. Click a single word first -> word is highlighted and word translation opens
    const firstWord = container.querySelector<HTMLElement>("[data-token-id]");
    if (!firstWord) throw new Error("Expected word token");
    fireEvent.pointerDown(firstWord, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(firstWord, { button: 0, pointerId: 1 });
    await act(async () => {});
    expect(getByDisplayValue("Квантовый")).toBeTruthy();
    expect(container.querySelectorAll(".um-word--selected")).toHaveLength(1);

    // 2. Click Translate full line -> switches cleanly to full-line mode and clears word highlights
    await act(async () => {
      fireEvent.click(getByLabelText("Translate full line"));
    });
    expect(paused).toBe(true);
    expect(getByDisplayValue("Квантовый фотон проходит через щель")).toBeTruthy();
    expect(container.querySelectorAll(".um-word--selected")).toHaveLength(0);

    // 3. Save full line to Unmumble
    await act(async () => {
      fireEvent.click(getByLabelText("Save to Unmumble"));
    });
    expect(send).toHaveBeenCalledWith({
      type: "UNMUMBLE_SAVE_PHRASE",
      text: "Quantum photon crosses the slit.",
      translation: "Квантовый фотон проходит через щель",
      context: "Quantum photon crosses the slit.",
    });
    expect(getByLabelText("Saved to Unmumble")).toBeTruthy();
  });

  it("unifies hover full-line button with word-popover Translate line, uses joint partition alignment when backend returns no XML ranges, and shares cache", async () => {
    installChromeMock();
    const send = vi.fn(async (msg: ExtensionRequest) => {
      if (msg.type === "UNMUMBLE_STATUS") {
        return { ok: true, data: { user: { id: "u1", email: "u@e.com", name: "Denys" } } };
      }
      if (msg.type === "TRANSLATE_TEXT") {
        if (msg.text === "bail") {
          return { ok: true, data: { translation: "свалить" } };
        }
        if (msg.text === "I told him we should bail right now.") {
          return {
            ok: true,
            data: { translation: "Я сказал ему, что нам нужно свалить прямо сейчас." },
          };
        }
        if (msg.text === "I told him we should") {
          return { ok: true, data: { translation: "Я сказал ему, что нам стоит" } };
        }
        if (msg.text === "bail right now.") {
          return { ok: true, data: { translation: "свалить прямо сейчас." } };
        }
      }
      if (msg.type === "UNMUMBLE_LOOKUP_PHRASE") {
        return { ok: true, data: { match: "none" } };
      }
      if (msg.type === "UNMUMBLE_SAVE_PHRASE") {
        return { ok: true, data: { status: "added" } };
      }
      return { ok: true, data: {} };
    });
    chrome.runtime.sendMessage = send as unknown as typeof chrome.runtime.sendMessage;

    const video = document.createElement("video");
    const cues: ContextCueItem[] = [
      { startTime: 10, endTime: 12, text: "I told him we should" },
      { startTime: 12.2, endTime: 14.5, text: "bail right now." },
      { startTime: 15.0, endTime: 17.5, text: "He didn't listen." },
    ];
    const bridge = {
      getVideo: () => video,
      getOrderedCues: () => cues,
      subscribe: (listener: CueListener) => {
        listener({
          text: "bail right now.",
          surroundingContext: "I told him we should bail right now. He didn't listen.",
          startTime: 12.2,
          contextWindow: { cues, activeStartIndex: 1, activeEndIndex: 1 },
        });
        return () => undefined;
      },
    } as unknown as VideoSubtitleBridge;

    const { container, getByLabelText, getByText } = render(
      <ContentApp bridge={bridge} />,
    );
    await act(async () => {});

    // 1. Word popover -> Translate line fetches full stitched sentence with highlightSpan,
    //    then jointly aligns non-overlapping prefix + active pieces when XML ranges are absent.
    const word = container.querySelector<HTMLElement>("[data-token-id]");
    if (!word) throw new Error("Expected word token");
    fireEvent.pointerDown(word, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(word, { button: 0, pointerId: 1 });
    await act(async () => {});

    await act(async () => {
      fireEvent.click(getByText("Translate line"));
    });

    const lineBox = container.querySelector(".um-line-translation");
    expect(lineBox?.textContent).toBe(
      "Я сказал ему, что нам нужно свалить прямо сейчас.",
    );
    expect(lineBox?.querySelector(".um-context-match")?.textContent).toBe(
      "свалить прямо сейчас.",
    );

    const translateCallsAfterWord = send.mock.calls
      .filter(([msg]) => msg.type === "TRANSLATE_TEXT")
      .map(([msg]) => msg);
    expect(translateCallsAfterWord).toEqual([
      {
        type: "TRANSLATE_TEXT",
        text: "bail",
        context: "I told him we should bail right now.",
      },
      {
        type: "TRANSLATE_TEXT",
        text: "I told him we should bail right now.",
        context: "I told him we should bail right now. He didn't listen.",
        highlightSpan: { start: 21, end: 36 },
      },
      {
        type: "TRANSLATE_TEXT",
        text: "I told him we should",
        context: "bail right now.",
      },
      {
        type: "TRANSLATE_TEXT",
        text: "bail right now.",
        context: "I told him we should",
      },
    ]);

    // 2. Hover translate button reuses the exact same cached sentence + highlight (0 new requests)
    await act(async () => {
      fireEvent.click(getByLabelText("Translate full line"));
    });
    expect(
      send.mock.calls.filter(([msg]) => msg.type === "TRANSLATE_TEXT"),
    ).toHaveLength(4);
    expect(container.querySelector(".um-term--compact")?.textContent).toBe(
      "I told him we should bail right now.",
    );
    expect(
      container.querySelector(".um-translation-backdrop .um-context-match")?.textContent,
    ).toBe("свалить прямо сейчас.");

    // 3. Clearing a stale highlight must keep the same focused editor.
    const editor = getByLabelText("Editable translation");
    editor.focus();
    fireEvent.change(editor, {
      target: { value: "Я сказал ему, что пора валить." },
    });
    expect(getByLabelText("Editable translation")).toBe(editor);
    expect(document.activeElement).toBe(editor);
    expect(container.querySelector(".um-translation-backdrop")).toBeNull();
    expect(container.querySelector(".um-context-match")).toBeNull();

    // 4. Save sends the full stitched sentence matching the translation
    await act(async () => {
      fireEvent.click(getByLabelText("Save to Unmumble"));
    });
    expect(send).toHaveBeenCalledWith({
      type: "UNMUMBLE_SAVE_PHRASE",
      text: "I told him we should bail right now.",
      translation: "Я сказал ему, что пора валить.",
      context: "I told him we should bail right now.",
    });
  });

  it("uses exact highlightRanges returned by DeepL XML tagging in a single request", async () => {
    installChromeMock();
    const send = vi.fn(async (msg: ExtensionRequest) => {
      if (msg.type === "UNMUMBLE_STATUS") {
        return { ok: true, data: { user: { id: "u1", email: "u@e.com", name: "Denys" } } };
      }
      if (msg.type === "TRANSLATE_TEXT") {
        return {
          ok: true,
          data: {
            translation: "Зачем ты вообще сюда сегодня пришёл?",
            highlightRanges: [{ start: 16, end: 36 }],
          },
        };
      }
      if (msg.type === "UNMUMBLE_LOOKUP_PHRASE") {
        return { ok: true, data: { match: "none" } };
      }
      return { ok: true, data: {} };
    });
    chrome.runtime.sendMessage = send as unknown as typeof chrome.runtime.sendMessage;

    const video = document.createElement("video");
    const cues: ContextCueItem[] = [
      { startTime: 10, endTime: 12, text: "Why did you even" },
      { startTime: 12.1, endTime: 14.5, text: "come here today?" },
    ];
    const bridge = {
      getVideo: () => video,
      getOrderedCues: () => cues,
      subscribe: (listener: CueListener) => {
        listener({
          text: "come here today?",
          surroundingContext: "Why did you even come here today?",
          startTime: 12.1,
          contextWindow: { cues, activeStartIndex: 1, activeEndIndex: 1 },
        });
        return () => undefined;
      },
    } as unknown as VideoSubtitleBridge;

    const { container, getByLabelText } = render(<ContentApp bridge={bridge} />);
    await act(async () => {});

    await act(async () => {
      fireEvent.click(getByLabelText("Translate full line"));
    });

    expect(
      send.mock.calls.filter(([msg]) => msg.type === "TRANSLATE_TEXT"),
    ).toHaveLength(1);
    expect(
      container.querySelector(".um-translation-backdrop .um-context-match")?.textContent,
    ).toBe("сюда сегодня пришёл?");
  });

  it("still displays the full contextual translation without underline when segment lookup fails", async () => {
    installChromeMock();
    const send = vi.fn(async (msg: ExtensionRequest) => {
      if (msg.type === "UNMUMBLE_STATUS") {
        return { ok: true, data: { user: { id: "u1", email: "u@e.com", name: "Denys" } } };
      }
      if (msg.type === "TRANSLATE_TEXT") {
        if (msg.text === "I told him we should bail right now.") {
          return {
            ok: true,
            data: { translation: "Я сказал ему, что нам нужно свалить прямо сейчас." },
          };
        }
        return { ok: false, error: { code: "network", message: "Transient glitch" } };
      }
      if (msg.type === "UNMUMBLE_LOOKUP_PHRASE") {
        return { ok: true, data: { match: "none" } };
      }
      return { ok: true, data: {} };
    });
    chrome.runtime.sendMessage = send as unknown as typeof chrome.runtime.sendMessage;

    const video = document.createElement("video");
    const cues: ContextCueItem[] = [
      { startTime: 10, endTime: 12, text: "I told him we should" },
      { startTime: 12.2, endTime: 14.5, text: "bail right now." },
    ];
    const bridge = {
      getVideo: () => video,
      getOrderedCues: () => cues,
      subscribe: (listener: CueListener) => {
        listener({
          text: "bail right now.",
          surroundingContext: "I told him we should bail right now.",
          startTime: 12.2,
          contextWindow: { cues, activeStartIndex: 1, activeEndIndex: 1 },
        });
        return () => undefined;
      },
    } as unknown as VideoSubtitleBridge;

    const { container, getByLabelText, getByDisplayValue } = render(
      <ContentApp bridge={bridge} />,
    );
    await act(async () => {});

    await act(async () => {
      fireEvent.click(getByLabelText("Translate full line"));
    });
    expect(
      getByDisplayValue("Я сказал ему, что нам нужно свалить прямо сейчас."),
    ).toBeTruthy();
    expect(container.querySelector(".um-translation-backdrop")).toBeNull();
    expect(container.querySelector(".um-context-match")).toBeNull();
  });
});

function pendingReply() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

const save = "Save to Unmumble";
const saved = "Saved to Unmumble";
const input = "Editable translation";
const savedReply = { ok: true, data: { match: "saved" } };
const noneReply = { ok: true, data: { match: "none" } };
const errorReply = { ok: false, error: { code: "network", message: "Temporary glitch" } };
const translated = { ok: true, data: { translation: "свалить", accountId: "u1" } };
const signedOut = { ok: false, error: { code: "unauthorized", message: "Session expired" } };

async function renderLookup(overrides: {
  translate?: () => unknown;
  check?: () => unknown;
  save?: () => unknown;
} = {}) {
  installChromeMock();
  const translate = vi.fn(overrides.translate ?? (() => translated));
  const check = vi.fn(overrides.check ?? (() => noneReply));
  const write = vi.fn(overrides.save ?? (() => ({ ok: true, data: { status: "added" } })));
  const account = { id: "u1" };
  const send = vi.fn(async (msg: ExtensionRequest) => {
    switch (msg.type) {
      case "UNMUMBLE_STATUS": return { ok: true, data: { user: account.id ? { ...account } : null } };
      case "TRANSLATE_TEXT": return translate();
      case "UNMUMBLE_LOOKUP_PHRASE": return check();
      case "UNMUMBLE_SAVE_PHRASE": return write();
      default: return { ok: true, data: {} };
    }
  });
  chrome.runtime.sendMessage = send as unknown as typeof chrome.runtime.sendMessage;

  const video = document.createElement("video");
  let emit!: CueListener;
  const cues: ContextCueItem[] = [
    { startTime: 10, endTime: 12, text: "I told him we should" },
    { startTime: 12.2, endTime: 14.5, text: "bail right now." },
    { startTime: 15.0, endTime: 17.5, text: "He didn't listen." },
  ];
  const bridge = {
    getVideo: () => video,
    getOrderedCues: () => cues,
    subscribe: (listener: CueListener) => {
      emit = listener;
      listener({
        text: "bail right now.",
        surroundingContext: "I told him we should bail right now. He didn't listen.",
        startTime: 12.2,
        contextWindow: { cues, activeStartIndex: 1, activeEndIndex: 1 },
      });
      return () => undefined;
    },
  } as unknown as VideoSubtitleBridge;

  const view = render(<ContentApp bridge={bridge} />);
  await act(async () => {});
  const select = async (index: number) => {
    const word = view.container.querySelectorAll<HTMLElement>("[data-token-id]")[index];
    if (!word) throw new Error("Expected subtitle word token");
    fireEvent.pointerDown(word, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(word, { button: 0, pointerId: 1 });
    await act(async () => {});
  };
  await select(0);
  const edit = (value: string) => fireEvent.change(view.getByLabelText(input), { target: { value } });
  const click = async (name: string) => {
    await act(async () => { fireEvent.click(view.getByLabelText(name)); });
  };
  return { ...view, send, translate, check, write, select, click, edit, account, video, emit };
}

describe("subtitle translation lifetime", () => {
  it("anchors clicks on either visual row, Shift selections and full lines to the whole subtitle box", async () => {
    const ui = await renderLookup();
    const box = ui.container.querySelector(".um-sub-box");
    const [upper, lower] = ui.container.querySelectorAll<HTMLElement>(".um-word");
    if (!box || !upper || !lower) throw new Error("Missing subtitle rows");
    vi.spyOn(box, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 440, 600, 96));
    vi.spyOn(upper, "getBoundingClientRect").mockReturnValue(new DOMRect(220, 454, 60, 25));
    vi.spyOn(lower, "getBoundingClientRect").mockReturnValue(new DOMRect(480, 498, 65, 25));
    const expectAboveBox = () => {
      const dialog = ui.getByRole("dialog");
      expect(dialog.style.left).toBe("400px");
      expect(dialog.style.top).toBe("440px");
      expect(dialog.style.maxHeight).toBe("414px");
      expect(dialog.classList.contains("um-popover--below")).toBe(false);
    };

    await ui.select(0);
    expectAboveBox();
    await ui.select(1);
    expect(ui.getByRole("heading").textContent).toBe("right");
    expectAboveBox();
    await act(async () => { fireEvent.pointerDown(upper, { button: 0, shiftKey: true }); });
    expect(ui.getByRole("heading").textContent).toBe("bail right");
    expectAboveBox();
    await ui.click("Translate full line");
    expectAboveBox();

    // A scroll can put the cue too close to the top for a usable panel.
    vi.mocked(box.getBoundingClientRect).mockReturnValue(new DOMRect(180, 34, 600, 96));
    fireEvent.scroll(window);
    const dialog = ui.getByRole("dialog");
    expect(dialog.style.left).toBe("480px");
    expect(dialog.style.top).toBe("130px");
    expect(dialog.classList.contains("um-popover--below")).toBe(true);
  });

  it("accounts for a transformed player origin when anchoring a dragged selection", async () => {
    const ui = await renderLookup();
    const box = ui.container.querySelector(".um-sub-box");
    const [first, second] = ui.container.querySelectorAll<HTMLElement>(".um-word");
    if (!box || !first || !second) throw new Error("Missing subtitle rows");
    const dialog = ui.getByRole("dialog");
    Object.defineProperty(dialog, "offsetParent", { value: ui.container });
    vi.spyOn(ui.container, "getBoundingClientRect").mockReturnValue(new DOMRect(50, 80, 800, 450));
    vi.spyOn(box, "getBoundingClientRect").mockReturnValue(new DOMRect(150, 400, 600, 96));
    vi.spyOn(first, "getBoundingClientRect").mockReturnValue(new DOMRect(215, 410, 65, 24));
    vi.spyOn(second, "getBoundingClientRect").mockReturnValue(new DOMRect(480, 458, 65, 24));

    fireEvent.pointerDown(first, { button: 0, pointerId: 2 });
    fireEvent.pointerMove(box, { clientX: 490, clientY: 470, pointerId: 2 });
    await act(async () => { fireEvent.pointerUp(window, { pointerId: 2 }); });
    expect(ui.getByRole("heading").textContent).toBe("bail right");
    expect(dialog.style.left).toBe("400px");
    expect(dialog.style.top).toBe("320px");
  });

  it("survives play and context refreshes but closes for a new cue with identical text", async () => {
    const ui = await renderLookup();
    const line = { text: "bail right now.", surroundingContext: "Updated context.", startTime: 12.2 };
    fireEvent.play(ui.video);
    act(() => ui.emit(line));
    expect(ui.getByDisplayValue("свалить")).toBeTruthy();
    expect(ui.container.querySelector(".um-word--selected")).not.toBeNull();

    act(() => ui.emit({ ...line, startTime: 15 }));
    expect(ui.queryByLabelText(input)).toBeNull();
    expect(ui.container.querySelector(".um-word--selected")).toBeNull();
  });

  it("clears a full-line translation in the gap before the next cue without resuming playback", async () => {
    const ui = await renderLookup();
    ui.video.play = vi.fn(async () => undefined);
    await ui.click("Translate full line");
    expect(ui.container.querySelector(".um-popover--full-line")).not.toBeNull();
    act(() => ui.emit(null));
    expect(ui.container.querySelector(".um-popover")).toBeNull();
    expect(ui.video.play).not.toHaveBeenCalled();
  });

  it("ignores a late response when the subtitle text changes at the same timestamp", async () => {
    const pending = pendingReply();
    const ui = await renderLookup({ translate: () => pending.promise });
    expect(ui.container.querySelector(".um-popover")).not.toBeNull();
    act(() => ui.emit({ text: "New text.", surroundingContext: "New text.", startTime: 12.2 }));
    await act(async () => pending.resolve(translated));
    expect(ui.container.querySelector(".um-popover")).toBeNull();
    expect(ui.check).not.toHaveBeenCalled();
  });
});

describe("translation-aware saves", () => {
  afterEach(() => vi.useRealTimers());

  it("offers Undo for a new subtitle save and a passive check when reopened", async () => {
    const ui = await renderLookup({ save: () => ({
      ok: true, data: { status: "added", phraseId: "p", updatedAt: "t", translation: "свалить" },
    }) });
    await ui.click(save);
    expect(ui.getByLabelText("Undo save to Unmumble").textContent).toBe("Undo");
    ui.check.mockReturnValueOnce(savedReply);
    await ui.select(1);
    expect(ui.queryByLabelText("Undo save to Unmumble")).toBeNull();
    expect(ui.getByLabelText(saved).hasAttribute("disabled")).toBe(true);
    await ui.click(saved);
    expect(ui.send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "UNMUMBLE_UNDO_SAVE" }));
  });

  it("uses the contextual translation for lookup and the entire stitched sentence for saving", async () => {
    const translation = pendingReply();
    const ui = await renderLookup({ translate: () => translation.promise });
    expect(ui.check).not.toHaveBeenCalled();
    await ui.click(save);
    expect(ui.write).not.toHaveBeenCalled();
    await act(async () => translation.resolve(translated));
    expect(ui.send.mock.calls.map(([message]) => message)).toEqual([
      { type: "UNMUMBLE_STATUS" },
      { type: "TRANSLATE_TEXT", text: "bail", context: "I told him we should bail right now." },
      { type: "UNMUMBLE_LOOKUP_PHRASE", term: "bail", translation: "свалить" },
      {
        type: "UNMUMBLE_SAVE_PHRASE", text: "bail", translation: "свалить",
        context: "I told him we should bail right now.",
      },
    ]);
    expect(ui.getByLabelText(saved)).toBeTruthy();
  });

  it("reuses a pending check and does not save duplicate translations on a quick click", async () => {
    const check = pendingReply();
    const ui = await renderLookup({ check: () => check.promise });
    await ui.click(save);
    await ui.click(save);
    await act(async () => check.resolve(savedReply));
    expect(ui.getByLabelText(saved)).toBeTruthy();
    expect(ui.queryByLabelText(save)).toBeNull();
    expect(ui.check).toHaveBeenCalledTimes(1);
    expect(ui.write).not.toHaveBeenCalled();
  });

  it("rechecks the latest edit after a pause and offers a separate save on partial matches", async () => {
    vi.useFakeTimers();
    const ui = await renderLookup({ check: () => savedReply });
    expect(ui.getByLabelText(saved)).toBeTruthy();
    ui.check.mockReturnValueOnce({ ok: true, data: { match: "partial" } });
    ui.edit("свалить, ");
    expect(ui.queryByLabelText(saved)).toBeNull();
    ui.edit("свалить, уйти");
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(ui.check).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(ui.check).toHaveBeenCalledTimes(2);
    expect(ui.send).toHaveBeenLastCalledWith({
      type: "UNMUMBLE_LOOKUP_PHRASE", term: "bail", translation: "свалить, уйти",
    });
    expect(ui.getByText("Partial match")).toBeTruthy();
    await ui.click("Save separately in Unmumble");
    expect(ui.send).toHaveBeenLastCalledWith({
      type: "UNMUMBLE_SAVE_PHRASE", text: "bail", translation: "свалить, уйти",
      context: "I told him we should bail right now.",
    });
    expect(ui.getByLabelText(saved)).toBeTruthy();
    expect(ui.queryByText("Partial match")).toBeNull();
  });

  it("checks an edited translation immediately on save and ignores the earlier result", async () => {
    vi.useFakeTimers();
    const first = pendingReply();
    const ui = await renderLookup({ check: () => first.promise });
    ui.check.mockReturnValueOnce(noneReply);
    ui.edit("  спасовать  ");
    await ui.click(save);
    expect(ui.send).toHaveBeenCalledWith({
      type: "UNMUMBLE_LOOKUP_PHRASE", term: "bail", translation: "спасовать",
    });
    expect(ui.send).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "UNMUMBLE_SAVE_PHRASE", translation: "спасовать",
    }));
    await act(async () => {
      first.resolve(errorReply);
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(ui.getByLabelText(saved)).toBeTruthy();
    expect(ui.check).toHaveBeenCalledTimes(2);
    expect(ui.write).toHaveBeenCalledTimes(1);
  });

  it("never creates a separate card on a partial match before an explicit choice", async () => {
    const check = pendingReply();
    const ui = await renderLookup({ check: () => check.promise });
    await ui.click(save);
    await act(async () => check.resolve({ ok: true, data: { match: "partial" } }));
    expect(ui.write).not.toHaveBeenCalled();
    await ui.click("Save separately in Unmumble");
    expect(ui.write).toHaveBeenCalledTimes(1);
  });

  it("checks a cached translation again when the word is reopened", async () => {
    const ui = await renderLookup();
    ui.check.mockReturnValueOnce(savedReply);
    await ui.click("Close");
    await ui.select(0);
    expect(ui.getByLabelText(saved)).toBeTruthy();
    expect(ui.translate).toHaveBeenCalledTimes(1);
    expect(ui.check).toHaveBeenCalledTimes(2);
  });

  it("drops pending edits when the popover closes", async () => {
    vi.useFakeTimers();
    const ui = await renderLookup();
    ui.edit("передумал");
    await ui.click("Close");
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(ui.check).toHaveBeenCalledTimes(1);
    expect(ui.write).not.toHaveBeenCalled();
  });

  it.each(["u2", ""])("drops drafts when the account changes to '%s'", async (id) => {
    vi.useFakeTimers();
    const ui = await renderLookup();
    ui.edit("private draft");
    ui.account.id = id;
    await act(async () => { fireEvent.focus(window); });
    ui.account.id = "u2";
    await act(async () => { fireEvent.focus(window); });
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(ui.queryByLabelText(input)).toBeNull();
    expect(ui.check).toHaveBeenCalledTimes(1);
    expect(ui.write).not.toHaveBeenCalled();
  });

  it("discards a queued save when the extension is turned off", async () => {
    const first = pendingReply();
    const ui = await renderLookup({ translate: () => first.promise });
    await ui.click(save);
    const listener = vi.mocked(chrome.storage.onChanged.addListener).mock.calls[0]?.[0];
    if (!listener) throw new Error("Missing storage listener");
    for (const enabled of [false, true]) {
      act(() => listener({ [STORAGE_KEYS.PREFERENCES]: { newValue: { enabled } } }, "local"));
    }
    await act(async () => first.resolve(translated));
    expect(ui.queryByLabelText("Translation and Unmumble vocabulary")).toBeNull();
    expect(ui.write).not.toHaveBeenCalled();
  });

  it("does not trigger subtitle shortcuts while typing in a shadow DOM input", async () => {
    const ui = await renderLookup();
    const host = document.createElement("div");
    const editor = document.createElement("input");
    host.attachShadow({ mode: "open" }).appendChild(editor);
    ui.container.appendChild(host);
    expect(fireEvent.keyDown(editor, { code: "KeyR", composed: true })).toBe(true);
    expect(ui.getByLabelText(input)).toBeTruthy();
  });

  it("leaves typing and clicks inside a closed page popover to its own editor", async () => {
    const ui = await renderLookup();
    const page = createPageLookupMount();
    try {
      const editor = document.createElement("textarea");
      page.mountPoint.append(editor);
      fireEvent.pointerDown(editor, { composed: true });
      for (const code of ["KeyR", "KeyS", "ArrowRight"]) {
        expect(fireEvent.keyDown(editor, { code, composed: true })).toBe(true);
      }
      expect(ui.getByLabelText(input)).toBeTruthy();
      expect(ui.getByLabelText("Next phrase")).toBeTruthy();
    } finally {
      page.destroy();
    }
  });

  it("disables saving an empty draft without fetching an unwanted replacement", async () => {
    vi.useFakeTimers();
    const ui = await renderLookup();
    ui.edit("   ");
    await ui.click(save);
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(ui.translate).toHaveBeenCalledTimes(1);
    expect(ui.check).toHaveBeenCalledTimes(1);
    expect(ui.write).not.toHaveBeenCalled();
  });

  it("recovers from translation failure on Save with fresh contextual translation", async () => {
    const ui = await renderLookup({ translate: () => errorReply });
    expect(ui.check).not.toHaveBeenCalled();
    ui.translate.mockReturnValueOnce(translated);
    await ui.click(save);
    expect(ui.translate).toHaveBeenCalledTimes(2);
    expect(ui.check).toHaveBeenCalledTimes(1);
    expect(ui.write).toHaveBeenCalledTimes(1);
    expect(ui.getByLabelText(saved)).toBeTruthy();
  });

  it("does not save after a failed duplicate check and allows retry", async () => {
    const ui = await renderLookup({ check: () => errorReply });
    expect(ui.getByText("Temporary glitch")).toBeTruthy();
    await ui.click(save);
    expect(ui.write).not.toHaveBeenCalled();
    ui.check.mockReturnValueOnce(savedReply);
    await ui.click(save);
    expect(ui.getByLabelText(saved)).toBeTruthy();
    expect(ui.write).not.toHaveBeenCalled();
  });

  it.each(["translate", "check", "save"])("handles session expiry during %s", async (step) => {
    const ui = await renderLookup({ [step]: () => signedOut });
    if (step === "save") await ui.click(save);
    expect(ui.queryByLabelText(saved)).toBeNull();
    expect(ui.queryByLabelText(save)).toBeNull();
    fireEvent.click(ui.getByText("Sign in on Unmumble"));
    expect(ui.send).toHaveBeenLastCalledWith({ type: "UNMUMBLE_OPEN_LOGIN" });
  });

  it.each(["translate", "check", "save"])("ignores an earlier %s after another selection", async (step) => {
    const first = pendingReply();
    const ui = await renderLookup({ [step]: () => first.promise });
    await ui.click(save);
    ui.translate.mockReturnValueOnce({ ok: true, data: { translation: "право" } });
    ui.check.mockReturnValueOnce(noneReply);
    await ui.select(1);
    await act(async () => first.resolve(step === "check" ? noneReply : translated));
    expect(ui.getByDisplayValue("право")).toBeTruthy();
    expect(ui.queryByLabelText(saved)).toBeNull();
    expect(ui.write).toHaveBeenCalledTimes(step === "save" ? 1 : 0);
  });

  it("mounts and unmounts cleanly when chrome.storage is unavailable or invalidated", async () => {
    Object.defineProperty(globalThis, "chrome", {
      configurable: true,
      value: {},
    });

    const video = document.createElement("video");
    const fakeBridge = {
      getVideo: () => video,
      subscribe: (listener: CueListener) => {
        listener(null);
        return () => {};
      },
      getOrderedCues: () => [],
      setLocalCues: vi.fn(),
    } as unknown as VideoSubtitleBridge;

    let rendered: ReturnType<typeof render> | null = null;
    await act(async () => {
      rendered = render(<ContentApp bridge={fakeBridge} />);
    });
    expect(() => rendered?.unmount()).not.toThrow();
  });
});
