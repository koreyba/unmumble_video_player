import { t } from "../shared/i18n";
import { useCallback, useEffect, useState } from "react";
import { UNMUMBLE_ORIGIN } from "../background/unmumble-client";
import {
  DEFAULT_PREFERENCES,
  SUBTITLE_BG_OPACITY_MAX,
  SUBTITLE_BG_OPACITY_MIN,
  SUBTITLE_FONT_SIZE_MAX,
  SUBTITLE_FONT_SIZE_MIN,
  SUBTITLE_TEXT_COLORS,
  SUPPORTED_TARGET_LANGUAGES,
  hasCustomSubtitleLayout,
  type PlayerPreferences,
  type TargetLanguageCode,
} from "../domain/settings/preferences";
import type { UnmumbleUser } from "../ports/vocabulary-provider";
import { UnmumbleGirlIcon } from "../shared/BrandIcons";
import { FEATURE_FLAGS } from "../shared/feature-flags";
import {
  extractNormalizedHost,
  toggleDisabledHost,
} from "../shared/site-access";
import type {
  EmptyOkResponse,
  ExtensionRequest,
  SettingsStateResponse,
} from "../shared/messages";

async function sendPopupMessage<T>(request: ExtensionRequest): Promise<T | null> {
  try {
    return (await chrome.runtime.sendMessage(request)) as T;
  } catch {
    return null;
  }
}

function PopupBrand() {
  return (
    <div className="brand">
      <UnmumbleGirlIcon size={34} />
      <div>
        <h1 className="brand-name">Unmumble</h1>
        <a
          className="link-btn link-btn--accent website-link"
          href={UNMUMBLE_ORIGIN}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t("visitWebsite")}
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path
              d="M2.5 9.5 9.5 2.5M3 2.5h6.5V9"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </a>
      </div>
    </div>
  );
}

export function PopupApp() {
  const [preferences, setPreferences] = useState<PlayerPreferences>(DEFAULT_PREFERENCES);
  const [hasDeepLKey, setHasDeepLKey] = useState(false);
  const [editingKey, setEditingKey] = useState(false);
  const [unmumbleUser, setUnmumbleUser] = useState<UnmumbleUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [keyInput, setKeyInput] = useState("");
  const [currentHost, setCurrentHost] = useState<string | null>(null);

  const loadCurrentSiteHost = useCallback(async () => {
    try {
      const [activeTab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      setCurrentHost(extractNormalizedHost(activeTab?.url));
    } catch {
      // Ignore if tabs API is unavailable
    }
  }, []);

  const loadState = useCallback(async () => {
    setLoading(true);
    const res = await sendPopupMessage<SettingsStateResponse>({
      type: "SETTINGS_GET_STATE",
    });
    if (res?.ok) {
      setPreferences(res.data.preferences);
      setHasDeepLKey(res.data.hasDeepLKey);
      setUnmumbleUser(res.data.unmumbleUser);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadState();
    void loadCurrentSiteHost();
  }, [loadState, loadCurrentSiteHost]);

  const isCurrentSiteEnabled =
    currentHost === null || !preferences.disabledHosts.includes(currentHost);
  const disabledSiteCount = preferences.disabledHosts.length;

  const updatePreferences = useCallback(
    async (partial: Partial<PlayerPreferences>) => {
      setPreferences((prev) => ({ ...prev, ...partial }));
      await sendPopupMessage({
        type: "SETTINGS_SAVE_PREFERENCES",
        preferences: partial,
      });
    },
    [],
  );

  const handleSaveDeepLKey = async () => {
    const trimmed = keyInput.trim();
    if (!trimmed) return;
    const res = await sendPopupMessage<EmptyOkResponse>({
      type: "SETTINGS_SET_DEEPL_KEY",
      apiKey: trimmed,
    });
    if (res?.ok) {
      setKeyInput("");
      setHasDeepLKey(true);
      setEditingKey(false);
    }
  };

  const handleDeleteDeepLKey = async () => {
    const res = await sendPopupMessage<EmptyOkResponse>({
      type: "SETTINGS_DELETE_DEEPL_KEY",
    });
    if (res?.ok) {
      setHasDeepLKey(false);
      setEditingKey(false);
    }
  };

  const handleOpenUnmumbleLogin = async () => {
    await sendPopupMessage({ type: "UNMUMBLE_OPEN_LOGIN" });
  };

  const handleOpenUnmumbleLibrary = async () => {
    await chrome.tabs.create({ url: `${UNMUMBLE_ORIGIN}/library` });
  };

  const showKeyForm = editingKey;

  if (!loading && !unmumbleUser) {
    return (
      <main className="popup">
        <header className="popup-head">
          <PopupBrand />
        </header>

        <section className="section auth-gate" aria-label={t("signInRequired")}>
          <p className="auth-gate-copy">
            {t("signInDescription")}
          </p>
          <div className="row">
            <button
              type="button"
              className="btn-cta btn-cta--flex"
              onClick={() => {
                void handleOpenUnmumbleLogin();
              }}
            >
              {t("signIn")}
            </button>
            <button
              type="button"
              className="icon-refresh"
              aria-label={t("checkSignIn")}
              title={t("refreshAfterSignIn")}
              onClick={() => {
                void loadState();
              }}
            >
              ↻
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="popup">
      <header className="popup-head">
        <PopupBrand />
        <button
          type="button"
          role="switch"
          aria-checked={preferences.enabled}
          aria-label={t("enableUnmumble")}
          className={`switch${preferences.enabled ? " switch--on" : ""}`}
          onClick={() => {
            void updatePreferences({ enabled: !preferences.enabled });
          }}
        >
          <span className="switch-dot" />
        </button>
      </header>

      {currentHost || disabledSiteCount > 0 ? (
        <section
          className={`section${preferences.enabled ? "" : " section--disabled"}`}
          aria-label={t("siteControls")}
        >
          {currentHost ? (
            <div className="row">
              <span className="site-label-wrap">
                <span className="label">{t("thisSite")}</span>
                <span className="site-host" title={currentHost}>
                  {currentHost}
                </span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={isCurrentSiteEnabled}
                aria-label={t("enableOnSite", currentHost)}
                className={`switch${isCurrentSiteEnabled ? " switch--on" : ""}`}
                onClick={() => {
                  void updatePreferences({
                    disabledHosts: toggleDisabledHost(
                      preferences.disabledHosts,
                      currentHost,
                    ),
                  });
                }}
              >
                <span className="switch-dot" />
              </button>
            </div>
          ) : null}

          {disabledSiteCount > 0 ? (
            <div className="row">
              <span className="label">
                {t("disabledSites", disabledSiteCount)}
              </span>
              <button
                type="button"
                className="link-btn link-btn--accent"
                onClick={() => {
                  void updatePreferences({ disabledHosts: [] });
                }}
              >
                {t("enableAll")}
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      <section
        className={`section${preferences.enabled ? "" : " section--disabled"}`}
        aria-label={t("subtitles")}
      >
        <label className="field">
          <div className="row">
            <span className="label">{t("size")}</span>
            <span className="value">{t("pixelSize", preferences.subtitleFontSizePx)}</span>
          </div>
          <input
            type="range"
            className="slider"
            min={SUBTITLE_FONT_SIZE_MIN}
            max={SUBTITLE_FONT_SIZE_MAX}
            step={1}
            value={preferences.subtitleFontSizePx}
            onChange={(event) => {
              void updatePreferences({
                subtitleFontSizePx: Number(event.target.value),
              });
            }}
          />
        </label>

        <label className="field">
          <div className="row">
            <span className="label">{t("backdrop")}</span>
            <span className="value">
              {preferences.subtitleBgOpacity === 0
                ? t("off")
                : `${preferences.subtitleBgOpacity}%`}
            </span>
          </div>
          <input
            type="range"
            className="slider"
            min={SUBTITLE_BG_OPACITY_MIN}
            max={SUBTITLE_BG_OPACITY_MAX}
            step={1}
            value={preferences.subtitleBgOpacity}
            onChange={(event) => {
              void updatePreferences({
                subtitleBgOpacity: Number(event.target.value),
              });
            }}
          />
        </label>

        <div className="row">
          <span className="label">{t("color")}</span>
          <div className="swatches" role="radiogroup" aria-label={t("subtitleColor")}>
            {SUBTITLE_TEXT_COLORS.map((item) => {
              const active = preferences.subtitleTextColor === item.value;
              return (
                <button
                  key={item.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={t(item.labelKey)}
                  title={t(item.labelKey)}
                  className={`swatch${active ? " swatch--active" : ""}`}
                  style={{ background: item.swatch }}
                  onClick={() => {
                    void updatePreferences({ subtitleTextColor: item.value });
                  }}
                />
              );
            })}
          </div>
        </div>

        <div className="row">
          <span className="label">{t("autoPause")}</span>
          <button
            type="button"
            role="switch"
            aria-checked={preferences.autoPauseOnSubtitleClick}
            aria-label={t("autoPause")}
            className={`switch${preferences.autoPauseOnSubtitleClick ? " switch--on" : ""}`}
            onClick={() => {
              void updatePreferences({
                autoPauseOnSubtitleClick: !preferences.autoPauseOnSubtitleClick,
              });
            }}
          >
            <span className="switch-dot" />
          </button>
        </div>

        {FEATURE_FLAGS.subtitleDragMove ? (
          <div className="row">
            <span className="label">{t("freezePosition")}</span>
            <button
              type="button"
              role="switch"
              aria-checked={preferences.subtitlePositionFrozen}
              aria-label={t("freezeSubtitlePosition")}
              className={`switch${preferences.subtitlePositionFrozen ? " switch--on" : ""}`}
              onClick={() => {
                void updatePreferences({
                  subtitlePositionFrozen: !preferences.subtitlePositionFrozen,
                });
              }}
            >
              <span className="switch-dot" />
            </button>
          </div>
        ) : null}

        {hasCustomSubtitleLayout(preferences) ? (
          <div className="row">
            <span className="label">{t("positionAndWidth")}</span>
            <button
              type="button"
              className="link-btn link-btn--accent"
              onClick={() => {
                void updatePreferences({
                  subtitleBottomPercent: DEFAULT_PREFERENCES.subtitleBottomPercent,
                  subtitleOffsetXPercent: DEFAULT_PREFERENCES.subtitleOffsetXPercent,
                  subtitleMaxWidthPercent: DEFAULT_PREFERENCES.subtitleMaxWidthPercent,
                });
              }}
            >
              {t("reset")}
            </button>
          </div>
        ) : null}
      </section>

      <section className="section" aria-label={t("translation")}>
        <div className="row">
          <span className="label">{t("translateTo")}</span>
          <select
            className="select"
            aria-label={t("targetLanguage")}
            value={preferences.targetLanguage}
            onChange={(event) => {
              void updatePreferences({
                targetLanguage: event.target.value as TargetLanguageCode,
              });
            }}
          >
            {SUPPORTED_TARGET_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {t(lang.labelKey)}
              </option>
            ))}
          </select>
        </div>

        {showKeyForm ? (
          <div className="key-form">
            <input
              type="password"
              className="input"
              aria-label={t("deepLApiKey")}
              placeholder={t("deepLApiKey")}
              value={keyInput}
              onChange={(event) => setKeyInput(event.target.value)}
            />
            <button
              type="button"
              className="btn-cta"
              disabled={keyInput.trim().length === 0}
              onClick={() => {
                void handleSaveDeepLKey();
              }}
            >
              {t("save")}
            </button>
            <button
              type="button"
              className="link-btn"
              aria-label={t("cancel")}
              onClick={() => {
                setEditingKey(false);
                setKeyInput("");
              }}
            >
              ×
            </button>
          </div>
        ) : hasDeepLKey ? (
          <div className="row">
            <span className="status-inline">
              <span className="dot dot--ok" />
              <span className="label">{t("customDeepLKey")}</span>
            </span>
            <span className="inline-actions">
              <button
                type="button"
                className="link-btn"
                onClick={() => setEditingKey(true)}
              >
                {t("change")}
              </button>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  void handleDeleteDeepLKey();
                }}
              >
                {t("useDefault")}
              </button>
            </span>
          </div>
        ) : (
          <div className="row">
            <span className="status-inline">
              <span className="dot dot--ok" />
              <span className="label">{t("translator")}</span>
            </span>
            <button
              type="button"
              className="link-btn"
              title={t("customKeyHelp")}
              onClick={() => setEditingKey(true)}
            >
              {t("customKey")}
            </button>
          </div>
        )}
      </section>

      <section className="section" aria-label={t("account")}>
        {loading || !unmumbleUser ? (
          <span className="label">{t("checkingAccount")}</span>
        ) : (
          <div className="row">
            <span className="status-inline">
              <span className="dot dot--ok" />
              <button
                type="button"
                className="account-link"
                title={t("openLibrary")}
                onClick={() => {
                  void handleOpenUnmumbleLibrary();
                }}
              >
                {unmumbleUser.email}
              </button>
            </span>
            <button
              type="button"
              className="icon-refresh"
              aria-label={t("refreshAccount")}
              title={t("refresh")}
              onClick={() => {
                void loadState();
              }}
            >
              ↻
            </button>
          </div>
        )}
      </section>

      <footer className="footer">
        <span>
          <kbd>←</kbd>
          <kbd>→</kbd> {t("shortcutPhrase")}
        </span>
        <span>
          <kbd>R</kbd> {t("shortcutRepeat")}
        </span>
        <span>
          <kbd>S</kbd> {t("shortcutSubtitles")}
        </span>
      </footer>
    </main>
  );
}
