import { fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import en from "../../public/_locales/en/messages.json";
import ru from "../../public/_locales/ru/messages.json";
import uk from "../../public/_locales/uk/messages.json";
import { DEFAULT_PREFERENCES } from "../domain/settings/preferences";
import { PopupApp } from "./PopupApp";

afterEach(() => vi.unstubAllGlobals());

it.each([en, ru, uk])("uses $uiLanguage.message for the UI independently of the translation target", async messages => {
  const tabs = {
    query: vi.fn(async () => [{ url: "https://example.com/video" }]),
    create: vi.fn(),
  };
  const sendMessage = vi.fn(async () => ({
    ok: true,
    data: {
      preferences: { ...DEFAULT_PREFERENCES, targetLanguage: "PL", disabledHosts: ["another.org"] },
      unmumbleUser: { email: "reader@example.org" },
      hasDeepLKey: false,
    },
  }));
  vi.stubGlobal("chrome", {
    tabs,
    runtime: { sendMessage },
    i18n: {
      getMessage: (key: keyof typeof en, value: string) =>
        messages[key].message.replace("$value$", () => value),
    },
  });

  const ui = render(<PopupApp />);
  const account = await ui.findByText("reader@example.org");
  const link = ui.getByRole("link", { name: messages.visitWebsite.message });
  if (!(link instanceof HTMLAnchorElement)) throw new Error("Missing homepage link");
  expect(link.href).toBe("https://unmumble.online/");
  expect(link.target).toBe("_blank");
  expect(link.relList.contains("noopener")).toBe(true);
  expect(ui.getByLabelText(messages.enableOnSite.message.replace("$value$", "example.com"))).toBeTruthy();
  expect(ui.getByText(messages.disabledSites.message.replace("$value$", "1"))).toBeTruthy();
  expect(ui.getByDisplayValue(messages.languagePolish.message)).toMatchObject({ value: "PL" });
  expect(sendMessage).toHaveBeenCalledTimes(1);

  fireEvent.click(account);
  expect(tabs.create).toHaveBeenCalledWith({ url: "https://unmumble.online/library" });
});

it("keeps the website link available before sign-in if Chrome localization is unavailable", async () => {
  vi.stubGlobal("chrome", { runtime: { sendMessage: vi.fn() } });
  const ui = render(<PopupApp />);
  await ui.findByText("Sign in on Unmumble");
  expect(ui.getByRole("link", { name: "Visit our website" }).getAttribute("href")).toBe("https://unmumble.online");
});
