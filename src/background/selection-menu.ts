import { t } from "../shared/i18n";
import type { PageSelectionRequest } from "../shared/messages";
import { extractNormalizedHost } from "../shared/site-access";

const MENU_ID = "unmumble-translate-selection";

function createSelectionMenu() {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: t("translateSelection"),
    contexts: ["selection"],
    documentUrlPatterns: ["https://*/*", "http://*/*"],
  });
}

export function registerSelectionMenu(): void {
  // Chrome persists the item across service worker restarts.
  chrome.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === "install" || reason === "update") createSelectionMenu();
  });

  // Refresh the persisted title after a browser language change.
  chrome.runtime.onStartup.addListener(() => {
    void chrome.contextMenus.update(MENU_ID, { title: t("translateSelection") })
      .catch(createSelectionMenu);
  });

  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== MENU_ID || tab?.id == null || !info.selectionText?.trim()) return;
    const pageHost = extractNormalizedHost(info.pageUrl);
    const documentUrl = info.frameUrl ?? info.pageUrl;
    if (!pageHost || !documentUrl || !extractNormalizedHost(documentUrl)) return;
    if (info.frameUrl && info.frameId == null) return;

    const request: PageSelectionRequest = {
      type: "TRANSLATE_PAGE_SELECTION",
      text: info.selectionText,
      pageHost,
      documentUrl,
    };
    void chrome.tabs.sendMessage(tab.id, request, { frameId: info.frameId ?? 0 }).catch(() => {
      // Restricted page, missing site access, or the frame navigated away. Never broadcast.
    });
  });
}
