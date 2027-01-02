import { FEATURE_FLAGS } from "../../shared/feature-flags";
import { normalizeSiteHost } from "../../shared/site-access";
import { clampNumber } from "../media/time-format";

export const SUPPORTED_TARGET_LANGUAGES = [
  { code: "RU", labelKey: "languageRussian" },
  { code: "UK", labelKey: "languageUkrainian" },
  { code: "DE", labelKey: "languageGerman" },
  { code: "ES", labelKey: "languageSpanish" },
  { code: "FR", labelKey: "languageFrench" },
  { code: "PL", labelKey: "languagePolish" },
  { code: "IT", labelKey: "languageItalian" },
  { code: "PT-BR", labelKey: "languagePortuguese" },
  { code: "JA", labelKey: "languageJapanese" },
  { code: "KO", labelKey: "languageKorean" },
  { code: "ZH", labelKey: "languageChinese" },
] as const;

export type TargetLanguageCode = (typeof SUPPORTED_TARGET_LANGUAGES)[number]["code"];

export type SubtitleTextColor = "white" | "yellow" | "black";

export const SUBTITLE_TEXT_COLORS = [
  { value: "white", labelKey: "white", swatch: "#f7f5f2" },
  { value: "yellow", labelKey: "yellow", swatch: "#f5d376" },
  { value: "black", labelKey: "black", swatch: "#141416" },
] as const;

export interface PlayerPreferences {
  readonly enabled: boolean;
  readonly targetLanguage: TargetLanguageCode;
  readonly subtitleFontSizePx: number;
  readonly subtitleBottomPercent: number;
  readonly subtitleOffsetXPercent: number;
  readonly subtitleMaxWidthPercent: number;
  readonly subtitleBgOpacity: number;
  readonly subtitleTextColor: SubtitleTextColor;
  readonly autoPauseOnSubtitleClick: boolean;
  readonly subtitlePositionFrozen: boolean;
  readonly disabledHosts: readonly string[];
}

export const SUBTITLE_FONT_SIZE_MIN = 14;
export const SUBTITLE_FONT_SIZE_MAX = 64;
export const SUBTITLE_BOTTOM_MIN = 2;
export const SUBTITLE_BOTTOM_MAX = 84;
export const SUBTITLE_OFFSET_X_MIN = -40;
export const SUBTITLE_OFFSET_X_MAX = 40;
export const SUBTITLE_WIDTH_MIN = 28;
export const SUBTITLE_WIDTH_MAX = 98;
export const SUBTITLE_BG_OPACITY_MIN = 0;
export const SUBTITLE_BG_OPACITY_MAX = 100;

export const DEFAULT_PREFERENCES: PlayerPreferences = {
  enabled: true,
  targetLanguage: "RU",
  subtitleFontSizePx: 24,
  subtitleBottomPercent: 9,
  subtitleOffsetXPercent: 0,
  subtitleMaxWidthPercent: 78,
  subtitleBgOpacity: 70,
  subtitleTextColor: "white",
  autoPauseOnSubtitleClick: true,
  subtitlePositionFrozen: FEATURE_FLAGS.subtitlePositionFrozenByDefault,
  disabledHosts: [],
};

const VALID_LANGUAGE_CODES = new Set<string>(
  SUPPORTED_TARGET_LANGUAGES.map((entry) => entry.code),
);

const VALID_TEXT_COLORS = new Set<string>(
  SUBTITLE_TEXT_COLORS.map((entry) => entry.value),
);

export function clampSubtitleFontSize(size: number): number {
  return Math.round(clampNumber(size, SUBTITLE_FONT_SIZE_MIN, SUBTITLE_FONT_SIZE_MAX));
}

export function clampSubtitleBottomPercent(percent: number): number {
  return Math.round(clampNumber(percent, SUBTITLE_BOTTOM_MIN, SUBTITLE_BOTTOM_MAX) * 10) / 10;
}

export function clampSubtitleOffsetXPercent(percent: number): number {
  return Math.round(clampNumber(percent, SUBTITLE_OFFSET_X_MIN, SUBTITLE_OFFSET_X_MAX) * 10) / 10;
}

export function clampSubtitleMaxWidth(widthPercent: number): number {
  return Math.round(clampNumber(widthPercent, SUBTITLE_WIDTH_MIN, SUBTITLE_WIDTH_MAX));
}

export function clampSubtitleBgOpacity(opacity: number): number {
  return Math.round(clampNumber(opacity, SUBTITLE_BG_OPACITY_MIN, SUBTITLE_BG_OPACITY_MAX));
}

export function hasCustomSubtitleLayout(prefs: PlayerPreferences): boolean {
  return (
    prefs.subtitleBottomPercent !== DEFAULT_PREFERENCES.subtitleBottomPercent ||
    prefs.subtitleOffsetXPercent !== DEFAULT_PREFERENCES.subtitleOffsetXPercent ||
    prefs.subtitleMaxWidthPercent !== DEFAULT_PREFERENCES.subtitleMaxWidthPercent
  );
}

/**
 * Scales the user's preferred subtitle size (authored against a 1120px-wide reference
 * player) proportionally to the active video container using CSS container query units.
 * Using min(1cqw, 1.7778cqh) preserves identical visual proportions and line wrapping
 * in both small windowed embeds and fullscreen.
 */
export function buildResponsiveSubtitleFontSize(baseSizePx: number): string {
  const clamped = clampSubtitleFontSize(baseSizePx);
  const factor = (clamped / 1120) * 100;
  return `clamp(11px, calc(${factor.toFixed(4)} * min(1cqw, 1.7778cqh)), 128px)`;
}

export function parsePreferences(raw: unknown): PlayerPreferences {
  if (!raw || typeof raw !== "object") {
    return DEFAULT_PREFERENCES;
  }

  const candidate = raw as Record<string, unknown>;
  const enabled =
    typeof candidate.enabled === "boolean"
      ? candidate.enabled
      : DEFAULT_PREFERENCES.enabled;

  const targetLanguage =
    typeof candidate.targetLanguage === "string" &&
    VALID_LANGUAGE_CODES.has(candidate.targetLanguage)
      ? (candidate.targetLanguage as TargetLanguageCode)
      : DEFAULT_PREFERENCES.targetLanguage;

  const subtitleFontSizePx =
    typeof candidate.subtitleFontSizePx === "number"
      ? clampSubtitleFontSize(candidate.subtitleFontSizePx)
      : DEFAULT_PREFERENCES.subtitleFontSizePx;

  const subtitleBottomPercent =
    typeof candidate.subtitleBottomPercent === "number"
      ? clampSubtitleBottomPercent(candidate.subtitleBottomPercent)
      : DEFAULT_PREFERENCES.subtitleBottomPercent;

  const subtitleOffsetXPercent =
    typeof candidate.subtitleOffsetXPercent === "number"
      ? clampSubtitleOffsetXPercent(candidate.subtitleOffsetXPercent)
      : DEFAULT_PREFERENCES.subtitleOffsetXPercent;

  const subtitleMaxWidthPercent =
    typeof candidate.subtitleMaxWidthPercent === "number"
      ? clampSubtitleMaxWidth(candidate.subtitleMaxWidthPercent)
      : DEFAULT_PREFERENCES.subtitleMaxWidthPercent;

  const subtitleBgOpacity =
    typeof candidate.subtitleBgOpacity === "number"
      ? clampSubtitleBgOpacity(candidate.subtitleBgOpacity)
      : DEFAULT_PREFERENCES.subtitleBgOpacity;

  const subtitleTextColor =
    typeof candidate.subtitleTextColor === "string" &&
    VALID_TEXT_COLORS.has(candidate.subtitleTextColor)
      ? (candidate.subtitleTextColor as SubtitleTextColor)
      : DEFAULT_PREFERENCES.subtitleTextColor;

  const autoPauseOnSubtitleClick =
    typeof candidate.autoPauseOnSubtitleClick === "boolean"
      ? candidate.autoPauseOnSubtitleClick
      : DEFAULT_PREFERENCES.autoPauseOnSubtitleClick;

  const subtitlePositionFrozen =
    typeof candidate.subtitlePositionFrozen === "boolean"
      ? candidate.subtitlePositionFrozen
      : DEFAULT_PREFERENCES.subtitlePositionFrozen;

  const disabledHosts = Array.isArray(candidate.disabledHosts)
    ? Array.from(
        new Set(
          candidate.disabledHosts
            .map((entry) => (typeof entry === "string" ? normalizeSiteHost(entry) : null))
            .filter((entry): entry is string => entry !== null),
        ),
      )
    : DEFAULT_PREFERENCES.disabledHosts;

  return {
    enabled,
    targetLanguage,
    subtitleFontSizePx,
    subtitleBottomPercent,
    subtitleOffsetXPercent,
    subtitleMaxWidthPercent,
    subtitleBgOpacity,
    subtitleTextColor,
    autoPauseOnSubtitleClick,
    subtitlePositionFrozen,
    disabledHosts,
  };
}
