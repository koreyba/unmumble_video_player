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
          <div className="brand">
            <UnmumbleGirlIcon size={24} />
            <h1 className="brand-name">Unmumble</h1>
          </div>
        </header>

        <section className="section auth-gate" aria-label="Sign in required">
          <p className="auth-gate-copy">
            Sign in on unmumble.online to activate interactive subtitles, contextual
            translation, and one-click vocabulary saving.
          </p>
          <div className="row">
            <button
              type="button"
              className="btn-cta btn-cta--flex"
              onClick={() => {
                void handleOpenUnmumbleLogin();
              }}
            >
              Sign in on Unmumble
            </button>
            <button
              type="button"
              className="icon-refresh"
              aria-label="Check sign-in status"
              title="I signed in — refresh"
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
        <div className="brand">
          <UnmumbleGirlIcon size={24} />
          <h1 className="brand-name">Unmumble</h1>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={preferences.enabled}
          aria-label="Enable interactive subtitles"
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
          aria-label="Site controls"
        >
          {currentHost ? (
            <div className="row">
              <span className="site-label-wrap">
                <span className="label">This site</span>
                <span className="site-host" title={currentHost}>
                  {currentHost}
                </span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={isCurrentSiteEnabled}
                aria-label={`Enable subtitles on ${currentHost}`}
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
                Disabled on {disabledSiteCount}{" "}
                {disabledSiteCount === 1 ? "site" : "sites"}
              </span>
              <button
                type="button"
                className="link-btn link-btn--accent"
                onClick={() => {
                  void updatePreferences({ disabledHosts: [] });
                }}
              >
                Enable all
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      <section
        className={`section${preferences.enabled ? "" : " section--disabled"}`}
        aria-label="Subtitles"
      >
        <label className="field">
          <div className="row">
            <span className="label">Size</span>
            <span className="value">{preferences.subtitleFontSizePx}px</span>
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
            <span className="label">Backdrop</span>
            <span className="value">
              {preferences.subtitleBgOpacity === 0
                ? "Off"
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
          <span className="label">Color</span>
          <div className="swatches" role="radiogroup" aria-label="Subtitle color">
            {SUBTITLE_TEXT_COLORS.map((item) => {
              const active = preferences.subtitleTextColor === item.value;
              return (
                <button
                  key={item.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={item.label}
                  title={item.label}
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
          <span className="label">Auto-pause on click</span>
          <button
            type="button"
            role="switch"
            aria-checked={preferences.autoPauseOnSubtitleClick}
            aria-label="Auto-pause on click"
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
            <span className="label">Freeze position</span>
            <button
              type="button"
              role="switch"
              aria-checked={preferences.subtitlePositionFrozen}
              aria-label="Freeze subtitle position"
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
            <span className="label">Position &amp; width</span>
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
              Reset
            </button>
          </div>
        ) : null}
      </section>

      <section className="section" aria-label="Translation">
        <div className="row">
          <span className="label">Translate to</span>
          <select
            className="select"
            aria-label="Target language"
            value={preferences.targetLanguage}
            onChange={(event) => {
              void updatePreferences({
                targetLanguage: event.target.value as TargetLanguageCode,
              });
            }}
          >
            {SUPPORTED_TARGET_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
        </div>

        {showKeyForm ? (
          <div className="key-form">
            <input
              type="password"
              className="input"
              aria-label="Custom DeepL API key"
              placeholder="Custom DeepL API key"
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
              Save
            </button>
            <button
              type="button"
              className="link-btn"
              aria-label="Cancel"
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
              <span className="label">Custom DeepL key</span>
            </span>
            <span className="inline-actions">
              <button
                type="button"
                className="link-btn"
                onClick={() => setEditingKey(true)}
              >
                Change
              </button>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  void handleDeleteDeepLKey();
                }}
              >
                Use default
              </button>
            </span>
          </div>
        ) : (
          <div className="row">
            <span className="status-inline">
              <span className="dot dot--ok" />
              <span className="label">Unmumble translator</span>
            </span>
            <button
              type="button"
              className="link-btn"
              title="Optional: use your own DeepL API key instead of Unmumble's built-in translator"
              onClick={() => setEditingKey(true)}
            >
              Custom key
            </button>
          </div>
        )}
      </section>

      <section className="section" aria-label="Account">
        {loading ? (
          <span className="label">Checking Unmumble…</span>
        ) : unmumbleUser ? (
          <div className="row">
            <span className="status-inline">
              <span className="dot dot--ok" />
              <button
                type="button"
                className="account-link"
                title="Open Unmumble library"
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
              aria-label="Refresh account status"
              title="Refresh"
              onClick={() => {
                void loadState();
              }}
            >
              ↻
            </button>
          </div>
        ) : (
          <div className="row">
            <button
              type="button"
              className="btn-cta"
              onClick={() => {
                void handleOpenUnmumbleLogin();
              }}
            >
              Sign in on Unmumble
            </button>
            <button
              type="button"
              className="icon-refresh"
              aria-label="Refresh account status"
              title="Refresh"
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
          <kbd>→</kbd> phrase
        </span>
        <span>
          <kbd>R</kbd> repeat
        </span>
        <span>
          <kbd>S</kbd> subs
        </span>
      </footer>
    </main>
  );
}
