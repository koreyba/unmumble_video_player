import { act, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerSelectionMenu } from "../background/selection-menu";
import { STORAGE_KEYS } from "../background/storage";
import type { PlayerPreferences } from "../domain/settings/preferences";
import type { ExtensionRequest, PageSelectionRequest } from "../shared/messages";
import { listenForPageSelections } from "./page-selection";

function install(preferences: Partial<PlayerPreferences> = {}) {
  const shadow = vi.spyOn(Element.prototype, "attachShadow");
  const storageRead = vi.fn(async () => ({ [STORAGE_KEYS.PREFERENCES]: preferences }));
  const onChanged = { addListener: vi.fn(), removeListener: vi.fn() };
  const send = vi.fn(async (request: ExtensionRequest): Promise<unknown> => {
    if (request.type === "TRANSLATE_TEXT") return { ok: true, data: { translation: "ответ", accountId: "u" } };
    if (request.type === "UNMUMBLE_LOOKUP_PHRASE") return { ok: true, data: { match: "none" } };
    if (request.type === "UNMUMBLE_SAVE_PHRASE") {
      return { ok: true, data: { status: "added", phraseId: "p", updatedAt: "t", translation: request.translation } };
    }
    return { ok: true, data: {} };
  });
  const create = vi.fn();
  const update = vi.fn(async () => undefined);
  const onStartup = { addListener: vi.fn() };
  const onInstalled = { addListener: vi.fn() };
  const onClicked = { addListener: vi.fn() };
  const onMessage = { addListener: vi.fn() };
  const deliver = vi.fn(async (_id: number, message: PageSelectionRequest) => {
    onMessage.addListener.mock.calls[0]?.[0](message, { id: "extension" });
  });
  vi.stubGlobal("chrome", {
    runtime: { id: "extension", sendMessage: send, onMessage, onInstalled, onStartup },
    contextMenus: { create, update, onClicked },
    tabs: { sendMessage: deliver },
    storage: { local: { get: storageRead }, onChanged },
  });
  registerSelectionMenu();
  listenForPageSelections();
  expect(create).not.toHaveBeenCalled();
  onInstalled.addListener.mock.calls[0]?.[0]({ reason: "install" });
  const click = async (text: string, extra: Partial<chrome.contextMenus.OnClickData> = {}) => {
    await act(async () => {
      onClicked.addListener.mock.calls[0]?.[0]({
        menuItemId: create.mock.calls[0]?.[0].id,
        pageUrl: location.href,
        selectionText: text,
        ...extra,
      }, { id: 8 });
    });
  };
  const panel = (): ShadowRoot => {
    const result = shadow.mock.results.at(-1);
    if (result?.type !== "return") throw new Error("Missing lookup surface");
    return result.value;
  };
  const button = (label: string) => {
    const element = panel().querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
    if (!element) throw new Error(`Missing button: ${label}`);
    return element;
  };
  return { create, update, onStartup, click, send, storageRead, onChanged, deliver, panel, button };
}

const host = () => document.querySelector("[data-unmumble-page-lookup]");

afterEach(() => {
  act(() => { window.dispatchEvent(new Event("pagehide")); });
  window.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Translate with Unmumble", () => {
  it("refreshes the saved menu title in the browser language at startup", () => {
    const { onStartup, update, create } = install();
    const getMessage = vi.fn(() => "Перевести с Unmumble");
    vi.stubGlobal("chrome", { ...chrome, i18n: { getMessage } });
    onStartup.addListener.mock.calls[0]?.[0]();
    expect(getMessage).toHaveBeenCalledWith("translateSelection", undefined);
    expect(update).toHaveBeenCalledWith("unmumble-translate-selection", { title: "Перевести с Unmumble" });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("only registers a web selection command and stays idle during ordinary selections", async () => {
    const ui = install();
    expect(ui.create).toHaveBeenCalledWith({
      id: "unmumble-translate-selection", title: "Translate with Unmumble",
      contexts: ["selection"], documentUrlPatterns: ["https://*/*", "http://*/*"],
    });
    document.body.textContent = "sensitive words";
    window.getSelection()?.selectAllChildren(document.body);
    document.dispatchEvent(new Event("selectionchange"));
    fireEvent.contextMenu(document.body);
    await ui.click("   ");
    await ui.click("words", { menuItemId: "other" });
    await ui.click("words", { pageUrl: "chrome://settings/" });
    expect(ui.deliver).not.toHaveBeenCalled();
    expect(ui.storageRead).not.toHaveBeenCalled();
    expect(ui.onChanged.addListener).not.toHaveBeenCalled();
    expect(ui.send).not.toHaveBeenCalled();
    expect(host()).toBeNull();
  });

  it("anchors the shared popover below a selection at the top and saves only the chosen text", async () => {
    const ui = install();
    document.body.textContent = "private context and some words";
    window.getSelection()?.selectAllChildren(document.body);
    const range = window.getSelection()?.getRangeAt(0);
    if (!range) throw new Error("Missing range");
    range.getBoundingClientRect = () => new DOMRect(2, 8, 90, 20);
    await ui.click("  Some\nwords  ");
    expect(ui.deliver).toHaveBeenCalledWith(8, expect.anything(), { frameId: 0 });
    expect(ui.send.mock.calls).toEqual([
      [{ type: "TRANSLATE_TEXT", text: "Some words", context: "" }],
      [{ type: "UNMUMBLE_LOOKUP_PHRASE", term: "Some words", translation: "ответ" }],
    ]);
    expect(host()?.shadowRoot).toBeNull();
    const popup = ui.panel().querySelector<HTMLElement>(".um-popover--below");
    expect(popup?.style.left).toBe("180px");
    expect(popup?.style.top).toBe("28px");
    expect(popup?.textContent).not.toContain("Translate line");
    const editor = ui.panel().querySelector("textarea");
    if (!editor) throw new Error("Missing translation editor");
    fireEvent.pointerDown(editor);
    fireEvent.change(editor, { target: { value: "правка" } });
    await act(async () => { fireEvent.click(ui.button("Save to Unmumble")); });
    expect(ui.send.mock.calls.slice(2)).toEqual([
      [{ type: "UNMUMBLE_LOOKUP_PHRASE", term: "Some words", translation: "правка" }],
      [{ type: "UNMUMBLE_SAVE_PHRASE", text: "Some words", translation: "правка", context: "" }],
    ]);
    const undo = ui.button("Undo save to Unmumble");
    expect(undo.disabled).toBe(false);
    expect(undo.textContent).toBe("Undo");
    expect(undo.classList.contains("um-icon-save--remove")).toBe(false);
    fireEvent.pointerEnter(undo);
    expect(undo.classList.contains("um-icon-save--remove")).toBe(true);
    fireEvent.pointerLeave(undo);
    expect(undo.classList.contains("um-icon-save--remove")).toBe(false);
    fireEvent.click(undo); // Synthetic page events cannot undo a real save.
    expect(ui.send).toHaveBeenCalledTimes(4);
    fireEvent.click(ui.button("Close"));
    expect(host()).toBeNull();
    expect(ui.onChanged.removeListener).toHaveBeenCalledWith(ui.onChanged.addListener.mock.calls[0]?.[0]);
  });

  it.each([{ enabled: false }, { disabledHosts: [location.hostname] }, { disabledHosts: ["parent.test"] }])(
    "honors global, frame and top-level switches even without a referrer (%j)",
    async (prefs) => {
      const ui = install(prefs);
      await ui.click("phrase", { pageUrl: "https://www.parent.test/", frameUrl: location.href, frameId: 9 });
      expect(ui.deliver).toHaveBeenCalledWith(8, expect.objectContaining({ pageHost: "parent.test" }), { frameId: 9 });
      expect(ui.send).not.toHaveBeenCalled();
      expect(host()).toBeNull();
    },
  );

  it("ignores stale documents, unavailable receivers and password selections", async () => {
    const ui = install();
    await ui.click("old selection", { pageUrl: "https://another.test/" });
    ui.deliver.mockRejectedValueOnce(new Error("No receiver"));
    await ui.click("no content script");
    const field = document.createElement("input");
    field.type = "password";
    document.body.append(field);
    field.focus();
    await ui.click("secret", { editable: true });
    expect(ui.send).not.toHaveBeenCalled();
    expect(host()).toBeNull();
  });

  it("does not translate if the site preferences cannot be read", async () => {
    const ui = install();
    ui.storageRead.mockRejectedValueOnce(new Error("Extension reloaded"));
    await ui.click("private");
    expect(ui.send).not.toHaveBeenCalled();
    expect(host()).toBeNull();
    expect(ui.onChanged.removeListener).toHaveBeenCalledTimes(1);
  });

  it("shows sign-in for a signed-out learner, never checks a card and dismisses on Escape", async () => {
    const ui = install();
    ui.send.mockResolvedValueOnce({ ok: false, error: { code: "unauthorized", message: "Sign in" } });
    await ui.click("term");
    expect(ui.panel().textContent).toContain("Sign in on Unmumble");
    expect(ui.send).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(host()).toBeNull();
  });

  it("replaces a pending selection without saving or checking the stale translation", async () => {
    const ui = install();
    let finish!: (value: unknown) => void;
    ui.send.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    await ui.click("first");
    fireEvent.click(ui.button("Save to Unmumble"));
    await ui.click("second");
    await act(async () => finish({ ok: true, data: { translation: "старый" } }));
    expect(ui.send).toHaveBeenCalledTimes(3);
    expect(ui.panel().querySelector(".um-term")?.textContent).toBe("second");
    expect(document.querySelectorAll("[data-unmumble-page-lookup]")).toHaveLength(1);
    fireEvent.pointerDown(document.body);
    expect(host()).toBeNull();
  });

  it("translates a long selection in order without calling the vocabulary API", async () => {
    const ui = install();
    const first = "a".repeat(420) + ".";
    const second = "b".repeat(210);
    await ui.click(first + " " + second);
    expect(ui.send.mock.calls.map(([request]) => request)).toEqual([
      { type: "TRANSLATE_TEXT", text: first, context: "" },
      { type: "TRANSLATE_TEXT", text: second, context: "" },
    ]);
    expect(ui.panel().querySelector("textarea")?.value).toBe("ответ ответ");
    expect(ui.panel().textContent).toContain("240 characters");
    expect(ui.panel().querySelector('[aria-label="Save to Unmumble"]')).toBeNull();
    fireEvent.scroll(document);
    expect(host()).toBeNull();
  });

  it.each([{ disabledHosts: [location.hostname] }, { targetLanguage: "DE" }])(
    "stops a pending translation when settings change (%j)", async (newValue) => {
      const ui = install();
      let finish!: (value: unknown) => void;
      ui.send.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
      await ui.click("large selection ".repeat(100));
      await act(async () => {
        ui.onChanged.addListener.mock.calls[0]?.[0]({
          [STORAGE_KEYS.PREFERENCES]: { newValue },
        }, "local");
        finish({ ok: true, data: { translation: "один" } });
      });
      expect(ui.send).toHaveBeenCalledTimes(1);
      expect(host()).toBeNull();
    },
  );
});
