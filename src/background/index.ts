import type { ExtensionRequest } from "../shared/messages";
import { syncDynamicContentScripts } from "../shared/site-access";
import { DeepLClient } from "./deepl-client";
import { routeExtensionMessage, type MessageRouterDeps } from "./message-router";
import { ChromeExtensionStorage } from "./storage";
import { UNMUMBLE_LOGIN_URL, UnmumbleClient } from "./unmumble-client";

const deps: MessageRouterDeps = {
  storage: new ChromeExtensionStorage(),
  deepl: new DeepLClient(),
  unmumble: new UnmumbleClient(),
  openLoginTab: async () => {
    await chrome.tabs.create({ url: UNMUMBLE_LOGIN_URL });
  },
};

function isExtensionRequest(value: unknown): value is ExtensionRequest {
  return Boolean(
    value &&
      typeof value === "object" &&
      typeof (value as { type?: unknown }).type === "string",
  );
}

chrome.runtime.onInstalled.addListener(() => {
  void syncDynamicContentScripts();
});

chrome.permissions.onAdded.addListener(() => {
  void syncDynamicContentScripts();
});

chrome.permissions.onRemoved.addListener(() => {
  void syncDynamicContentScripts();
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!isExtensionRequest(message)) {
    return false;
  }

  void (async () => {
    const response = await routeExtensionMessage(message, deps);
    sendResponse(response);
  })();

  // Keep the message channel open for the asynchronous sendResponse call
  return true;
});
