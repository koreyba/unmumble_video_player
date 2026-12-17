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
  ALL_SITES_ORIGINS,
  extractSiteOriginPattern,
  filterGrantedSiteOrigins,
  hasAllSitesAccess,
  injectSubtitlesIntoTab,
  syncDynamicContentScripts,
  type ActiveSiteTarget,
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
  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const [currentSite, setCurrentSite] = useState<ActiveSiteTarget | null>(null);
  const [grantedOrigins, setGrantedOrigins] = useState<readonly string[]>([]);

  const refreshSiteAccess = useCallback(async () => {
    try {
      const [tabs, perms] = await Promise.all([
        chrome.tabs.query({ active: true, currentWindow: true }),
        chrome.permissions.getAll(),
      ]);
      const activeTab = tabs[0];
      setActiveTabId(typeof activeTab?.id === "number" ? activeTab.id : null);
      setCurrentSite(extractSiteOriginPattern(activeTab?.url));
      setGrantedOrigins(filterGrantedSiteOrigins(perms.origins));
    } catch {
      // Ignore if tabs/permissions APIs are unavailable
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
    void refreshSiteAccess();
  }, [loadState, refreshSiteAccess]);

  const allSitesGranted = hasAllSitesAccess(grantedOrigins);
  const currentSiteGranted =
    allSitesGranted ||
    (currentSite !== null && grantedOrigins.includes(currentSite.originPattern));

  // Call chrome.permissions.request() synchronously inside the click handler
  // (before any await) to preserve the user gesture required by Chrome.
  const handleGrantAllSites = () => {
    void (async () => {
      try {
        const granted = await chrome.permissions.request({
          origins: [...ALL_SITES_ORIGINS],
        });
        if (!granted) return;
        await syncDynamicContentScripts();
        if (activeTabId !== null) {
          await injectSubtitlesIntoTab(activeTabId);
        }
        await refreshSiteAccess();
      } catch {
        // User dismissed or Chrome denied the request
      }
    })();
  };

  const handleGrantCurrentSite = () => {
    if (!currentSite) return;
    const originPattern = currentSite.originPattern;
    void (async () => {
      try {
        const granted = await chrome.permissions.request({
          origins: [originPattern],
        });
        if (!granted) return;
        await syncDynamicContentScripts();
        if (activeTabId !== null) {
          await injectSubtitlesIntoTab(activeTabId);
        }
        await refreshSiteAccess();
      } catch {
        // User dismissed or Chrome denied the request
      }
    })();
  };

  const handleRevokeSiteAccess = async (originsToRemove: readonly string[]) => {
    try {
      await chrome.permissions.remove({ origins: [...originsToRemove] });
      await syncDynamicContentScripts();
      await refreshSiteAccess();
    } catch {
      // Ignore removal error
    }
  };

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

  const showKeyForm = !hasDeepLKey || editingKey;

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

      <section className="section" aria-label="Site access">
        {allSitesGranted ? (
          <div className="row">
            <span className="status-inline">
              <span className="dot dot--ok" />
              <span className="label">Active on all sites</span>
            </span>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                void handleRevokeSiteAccess(ALL_SITES_ORIGINS);
              }}
            >
              Disable
            </button>
          </div>
        ) : currentSiteGranted && currentSite ? (
          <div className="row">
            <span className="status-inline">
              <span className="dot dot--ok" />
              <span className="label label--truncate" title={currentSite.hostname}>
                {currentSite.hostname}
              </span>
            </span>
            <span className="inline-actions">
              <button
                type="button"
                className="link-btn link-btn--accent"
                title="Allow on all websites including embedded video players"
                onClick={handleGrantAllSites}
              >
                All sites
              </button>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  void handleRevokeSiteAccess([currentSite.originPattern]);
                }}
              >
                Remove
              </button>
            </span>
          </div>
        ) : (
          <div className="site-grant-row">
            {currentSite ? (
              <button
                type="button"
                className="btn-cta btn-cta--flex"
                title={`Enable interactive subtitles on ${currentSite.hostname}`}
                onClick={handleGrantCurrentSite}
              >
                Enable on this site
              </button>
            ) : null}
            <button
              type="button"
              className={currentSite ? "btn-subtle" : "btn-cta btn-cta--flex"}
              title="Enable on all websites, including embedded video players"
              onClick={handleGrantAllSites}
            >
              {currentSite ? "All sites" : "Enable on all sites"}
            </button>
          </div>
        )}
      </section>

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
              aria-label="DeepL API key"
              placeholder="DeepL API key"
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
            {editingKey ? (
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setEditingKey(false);
                  setKeyInput("");
                }}
              >
                ×
              </button>
            ) : null}
          </div>
        ) : (
          <div className="row">
            <span className="status-inline">
              <span className="dot dot--ok" />
              <span className="label">DeepL key</span>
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
                Remove
              </button>
            </span>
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
              Sign in with Google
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
