/**
 * Compile-time feature flags for optional interactive behaviors.
 */
export const FEATURE_FLAGS = {
  /**
   * Master code flag for drag-to-move subtitle repositioning.
   * Set to `false` to disable subtitle repositioning entirely in code (resizing remains enabled).
   * When `true`, repositioning is governed by the user's "Freeze" setting (frozen by default).
   */
  subtitleDragMove: true,

  /**
   * Initial value of the "Freeze" preference when not yet saved in storage.
   * `true` keeps subtitles locked in place by default (only edge resizing is allowed)
   * until the user explicitly turns Freeze off in the popup.
   */
  subtitlePositionFrozenByDefault: true,
} as const;
