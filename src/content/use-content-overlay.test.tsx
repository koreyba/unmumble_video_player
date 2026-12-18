import { act, fireEvent, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextCueItem } from "../domain/subtitles/context-window";
import { ContentApp } from "./components/ContentApp";
import type { CueListener, LiveSubtitleCue, VideoSubtitleBridge } from "./video-subtitle-bridge";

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

  it("resumes playback on clicking the video surface without letting a click-to-toggle player immediately re-pause it", async () => {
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

    const fakeBridge = {
      getVideo: () => video,
      getOrderedCues: () => [{ startTime: 1, endTime: 4, text: "Quantum photon" }],
      setLocalCues: vi.fn(),
      hasLocalCues: () => false,
      syncPlayerContainer: vi.fn(),
      destroy: vi.fn(),
      subscribe: (listener: CueListener) => {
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

    // 2. Click the video surface (pointerdown + click) -> popover closes, video stays PLAYING
    fireEvent.pointerDown(video, { button: 0 });
    fireEvent.click(video);
    expect(container.querySelector(".um-popover")).toBeNull();
    expect(paused).toBe(false);

    // 3. Click a word again -> pauses, then click Plyr's Play <button> -> video stays PLAYING
    fireEvent.pointerDown(word, { button: 0, pointerId: 2 });
    fireEvent.pointerUp(word, { button: 0, pointerId: 2 });
    await act(async () => {
      await Promise.resolve();
    });
    expect(paused).toBe(true);

    fireEvent.pointerDown(playButton, { button: 0 });
    fireEvent.click(playButton);
    expect(container.querySelector(".um-popover")).toBeNull();
    expect(paused).toBe(false);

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

  it("saves the full stitched sentence context and awaits in-flight contextual word translation", async () => {
    const deferred: { resolve?: (value: unknown) => void } = {};
    const sentMessages: Array<Record<string, unknown>> = [];

    const chromeMock = {
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          set: vi.fn(async () => undefined),
        },
        onChanged: {
          addListener: vi.fn(),
          removeListener: vi.fn(),
        },
      },
      runtime: {
        sendMessage: vi.fn((msg: Record<string, unknown>) => {
          sentMessages.push(msg);
          if (msg.type === "UNMUMBLE_STATUS") {
            return Promise.resolve({
              ok: true,
              data: { user: { id: "u1", email: "user@gmail.com", name: "Denys" } },
            });
          }
          if (msg.type === "UNMUMBLE_LOOKUP_PHRASE") {
            return Promise.resolve({
              ok: true,
              data: { signedIn: true, match: null },
            });
          }
          if (msg.type === "TRANSLATE_TEXT") {
            return new Promise((resolve) => {
              deferred.resolve = resolve;
            });
          }
          if (msg.type === "UNMUMBLE_SAVE_PHRASE") {
            return Promise.resolve({
              ok: true,
              data: {
                status: "added",
                phraseId: "p-1",
                translation: msg.translation,
              },
            });
          }
          return Promise.resolve({ ok: true, data: {} });
        }),
      },
    };
    Object.defineProperty(globalThis, "chrome", {
      configurable: true,
      value: chromeMock,
    });

    const video = document.createElement("video");
    Object.defineProperty(video, "paused", { configurable: true, value: false });
    video.pause = vi.fn();
    video.play = vi.fn(async () => undefined);

    const cues: ContextCueItem[] = [
      { startTime: 10, endTime: 12, text: "I told him we should" },
      { startTime: 12.2, endTime: 14.5, text: "bail right now." },
      { startTime: 15.0, endTime: 17.5, text: "He didn't listen." },
    ];

    const fakeBridge = {
      getVideo: () => video,
      getOrderedCues: () => cues,
      setLocalCues: vi.fn(),
      hasLocalCues: () => false,
      syncPlayerContainer: vi.fn(),
      destroy: vi.fn(),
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

    const { container, getByLabelText } = render(<ContentApp bridge={fakeBridge} />);
    await act(async () => {
      await Promise.resolve();
    });

    // Click "bail" — lookup starts, translation is still pending
    const word = container.querySelector<HTMLElement>("[data-token-id='0']");
    if (!word) throw new Error("Expected first word token");
    fireEvent.pointerDown(word, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(word, { button: 0, pointerId: 1 });

    // Let UNMUMBLE_LOOKUP_PHRASE settle while TRANSLATE_TEXT is still pending
    await act(async () => {
      await Promise.resolve();
    });

    // Wait for Save button to appear? While lookup is checking, button isn't rendered yet until Promise.all finishes,
    // so simulate clicking Save when translation failed initially -> triggers fresh contextual translation on Save.
    deferred.resolve?.({
      ok: false,
      error: { code: "network", message: "Temporary glitch" },
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Switch next TRANSLATE_TEXT to succeed when Save triggers contextual translation on demand
    chromeMock.runtime.sendMessage.mockImplementation((msg: Record<string, unknown>) => {
      sentMessages.push(msg);
      if (msg.type === "TRANSLATE_TEXT") {
        return Promise.resolve({ ok: true, data: { translation: "свалить" } });
      }
      if (msg.type === "UNMUMBLE_SAVE_PHRASE") {
        return Promise.resolve({
          ok: true,
          data: { status: "added", phraseId: "p-1", translation: msg.translation },
        });
      }
      return Promise.resolve({ ok: true, data: {} });
    });

    fireEvent.click(getByLabelText("Save to Unmumble"));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const translateCalls = sentMessages.filter((m) => m.type === "TRANSLATE_TEXT");
    expect(translateCalls).toHaveLength(2);
    expect(translateCalls[1]).toMatchObject({
      text: "bail",
      context: "I told him we should bail right now.",
    });

    const saveCalls = sentMessages.filter((m) => m.type === "UNMUMBLE_SAVE_PHRASE");
    expect(saveCalls).toHaveLength(1);
    expect(saveCalls[0]).toEqual({
      type: "UNMUMBLE_SAVE_PHRASE",
      text: "bail",
      translation: "свалить",
      context: "I told him we should bail right now.",
    });
  });
});
