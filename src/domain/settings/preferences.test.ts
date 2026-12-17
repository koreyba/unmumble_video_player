import { describe, expect, it } from "vitest";
import {
  DEFAULT_PREFERENCES,
  SUBTITLE_BG_OPACITY_MAX,
  SUBTITLE_BG_OPACITY_MIN,
  SUBTITLE_BOTTOM_MAX,
  SUBTITLE_BOTTOM_MIN,
  SUBTITLE_FONT_SIZE_MAX,
  SUBTITLE_FONT_SIZE_MIN,
  SUBTITLE_OFFSET_X_MAX,
  SUBTITLE_OFFSET_X_MIN,
  SUBTITLE_WIDTH_MAX,
  SUBTITLE_WIDTH_MIN,
  buildResponsiveSubtitleFontSize,
  hasCustomSubtitleLayout,
  parsePreferences,
} from "./preferences";

describe("preferences", () => {
  it("falls back to defaults on invalid or missing input", () => {
    expect(parsePreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences("corrupt")).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences({ targetLanguage: "INVALID" })).toEqual(DEFAULT_PREFERENCES);
    expect(hasCustomSubtitleLayout(DEFAULT_PREFERENCES)).toBe(false);
  });

  it("clamps subtitle size, position, width, and background opacity cleanly", () => {
    const high = parsePreferences({
      enabled: false,
      targetLanguage: "DE",
      subtitleFontSizePx: 99,
      subtitleBottomPercent: 500,
      subtitleOffsetXPercent: 120,
      subtitleMaxWidthPercent: 200,
      subtitleBgOpacity: 150,
      subtitleTextColor: "black",
      autoPauseOnSubtitleClick: false,
      subtitlePositionFrozen: false,
      disabledHosts: ["WWW.YouTube.com", "youtube.com", ""],
    });
    expect(high).toEqual({
      enabled: false,
      targetLanguage: "DE",
      subtitleFontSizePx: SUBTITLE_FONT_SIZE_MAX,
      subtitleBottomPercent: SUBTITLE_BOTTOM_MAX,
      subtitleOffsetXPercent: SUBTITLE_OFFSET_X_MAX,
      subtitleMaxWidthPercent: SUBTITLE_WIDTH_MAX,
      subtitleBgOpacity: SUBTITLE_BG_OPACITY_MAX,
      subtitleTextColor: "black",
      autoPauseOnSubtitleClick: false,
      subtitlePositionFrozen: false,
      disabledHosts: ["youtube.com"],
    });
    expect(hasCustomSubtitleLayout(high)).toBe(true);

    const low = parsePreferences({
      subtitleFontSizePx: 4,
      subtitleBottomPercent: -20,
      subtitleOffsetXPercent: -100,
      subtitleMaxWidthPercent: 5,
      subtitleBgOpacity: -10,
    });
    expect(low.subtitleFontSizePx).toBe(SUBTITLE_FONT_SIZE_MIN);
    expect(low.subtitleBottomPercent).toBe(SUBTITLE_BOTTOM_MIN);
    expect(low.subtitleOffsetXPercent).toBe(SUBTITLE_OFFSET_X_MIN);
    expect(low.subtitleMaxWidthPercent).toBe(SUBTITLE_WIDTH_MIN);
    expect(low.subtitleBgOpacity).toBe(SUBTITLE_BG_OPACITY_MIN);
  });

  it("builds container-proportional responsive font-size CSS from base preference", () => {
    expect(buildResponsiveSubtitleFontSize(28)).toBe(
      "clamp(11px, calc(2.5000 * min(1cqw, 1.7778cqh)), 128px)",
    );
  });
});
