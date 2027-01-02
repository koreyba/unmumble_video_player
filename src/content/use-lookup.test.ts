import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExtensionRequest } from "../shared/messages";
import { useLookup, type LookupInput } from "./use-lookup";

const input: LookupInput = {
  term: "run", mode: "page", contextSentence: "", translationContext: "", surroundingContext: "",
  anchor: { left: 20, top: 20, width: 10, height: 10 },
};
const success = { ok: true, data: { done: true } };
const created = { status: "added", phraseId: "p", updatedAt: "t", translation: "бегать" };

async function openLookup(save = created) {
  const undo = vi.fn<() => Promise<unknown>>(async () => success);
  const check = vi.fn(() => "none");
  const send = vi.fn(async (request: ExtensionRequest) => {
    switch (request.type) {
      case "TRANSLATE_TEXT": return { ok: true, data: { translation: "бегать", accountId: "u" } };
      case "UNMUMBLE_LOOKUP_PHRASE": return { ok: true, data: { match: check() } };
      case "UNMUMBLE_SAVE_PHRASE": return { ok: true, data: save };
      case "UNMUMBLE_UNDO_SAVE": return undo();
    }
  });
  vi.stubGlobal("chrome", { runtime: { sendMessage: send } });
  const { result } = renderHook(() => useLookup("RU", true));
  const open = async () => { await act(async () => result.current.beginLookup(input)); };
  const toggle = async () => { await act(async () => result.current.popoverActions.onToggleVocabulary()); };
  await open();
  await toggle();
  return { result, send, check, undo, toggle, open };
}

describe("Undo in the open translation popover", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("undoes only the last save and rechecks before adding it again", async () => {
    const ui = await openLookup();
    await ui.toggle();
    expect(ui.send).toHaveBeenLastCalledWith({
      type: "UNMUMBLE_UNDO_SAVE",
      input: { accountId: "u", phraseId: "p", updatedAt: "t", text: "run", translation: "бегать" },
    });
    expect(ui.result.current.lookup?.unmumbleStatus).toBe("removed");
    expect(ui.result.current.lookup?.undo).toBeUndefined();
    await ui.toggle();
    expect(ui.check).toHaveBeenCalledTimes(2);
    expect(ui.result.current.lookup?.unmumbleStatus).toBe("saved");
    expect(ui.result.current.lookup?.undo?.phraseId).toBe("p");
  });

  it.each([{ status: "existing" }, { updatedAt: "" }, { phraseId: "" }])(
    "never undoes duplicates or unverified saves (%j)", async change => {
      const ui = await openLookup({ ...created, ...change });
      expect(ui.result.current.lookup?.unmumbleStatus).toBe("saved");
      expect(ui.result.current.lookup?.undo).toBeUndefined();
      await ui.toggle();
      expect(ui.undo).not.toHaveBeenCalled();
    },
  );

  it("drops the undo action on edit or reopening, including a cached translation", async () => {
    const ui = await openLookup();
    act(() => ui.result.current.popoverActions.onChangeTranslation("правка"));
    expect(ui.result.current.lookup?.undo).toBeUndefined();
    await ui.toggle();
    expect(ui.result.current.lookup?.undo).toBeDefined();
    act(() => ui.result.current.clearLookup());
    ui.check.mockReturnValue("saved");
    await ui.open();
    expect(ui.result.current.lookup?.undo).toBeUndefined();
    await ui.toggle();
    expect(ui.undo).not.toHaveBeenCalled();
  });

  it("keeps the checkmark after an error and allows retry", async () => {
    const ui = await openLookup();
    ui.undo.mockRejectedValueOnce(new Error("Offline"));
    await ui.toggle();
    expect(ui.result.current.lookup).toMatchObject({
      unmumbleStatus: "saved",
      unmumbleError: "Extension background worker did not respond. Reload the page and try again.",
    });
    await ui.toggle();
    expect(ui.result.current.lookup).toMatchObject({ unmumbleStatus: "removed", unmumbleError: null });
  });

  it("locks a pending Undo and ignores its outcome after another lookup starts", async () => {
    const ui = await openLookup();
    let finish!: () => void;
    ui.undo.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve(success); }));
    act(() => { void ui.result.current.popoverActions.onToggleVocabulary(); });
    expect(ui.result.current.lookup?.unmumbleStatus).toBe("removing");
    await ui.toggle();
    expect(ui.undo).toHaveBeenCalledTimes(1);
    await ui.open();
    await act(async () => finish());
    expect(ui.result.current.lookup?.unmumbleStatus).toBe("ready");
  });
});
