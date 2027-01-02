import { t } from "../shared/i18n";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./popup.css";
import { PopupApp } from "./PopupApp";

document.documentElement.lang = t("uiLanguage");
document.title = t("actionTitle");

const root = document.getElementById("root");
if (!root) {
  throw new Error("Popup root element not found");
}

createRoot(root).render(
  <StrictMode>
    <PopupApp />
  </StrictMode>,
);
