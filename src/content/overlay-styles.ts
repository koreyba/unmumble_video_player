export const OVERLAY_CSS = `
:host {
  all: initial;
  --um-paper: #141416;
  --um-paper-glass: rgba(20, 20, 22, 0.94);
  --um-paper-sub: rgba(20, 20, 22, 0.84);
  --um-ink: #f7f5f2;
  --um-quiet: #aca9a6;
  --um-accent-ink: #ff8876;
  --um-mark: #63332d;
  --um-cta: #d33a2a;
  --um-cta-hover: #bc3022;
  --um-wash: rgba(247, 245, 242, 0.07);
  --um-wash-hover: rgba(247, 245, 242, 0.13);
  --um-hairline: rgba(247, 245, 242, 0.11);
  --um-hairline-strong: rgba(247, 245, 242, 0.18);
  --um-success: #86c997;
  --um-ease: cubic-bezier(0.22, 1, 0.36, 1);

  font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  color: var(--um-ink);
  -webkit-font-smoothing: antialiased;
}

*, *::before, *::after {
  box-sizing: border-box;
}

.unmumble-root {
  position: relative;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

/* Container-query stage so subtitle font size, padding, and handles scale proportionally
   between small windowed embeds and fullscreen without affecting fixed popover coordinates. */
.um-sub-stage {
  position: absolute;
  inset: 0;
  pointer-events: none;
  container-type: size;
}

/* Interactive Subtitle Bar */
.um-sub-layer {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 9%;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 0 1%;
  pointer-events: none;
}

.um-width-guide {
  position: relative;
  height: 0;
  border-top: 1.5px dashed rgba(255, 136, 118, 0.55);
  margin-bottom: 6px;
  pointer-events: none;
}

/* Side phrase navigation buttons live inside the subtitle frame padding so
   moving the pointer anywhere inside the frame keeps them steadily visible. */
.um-nav-btn {
  position: absolute;
  top: 50%;
  transform: translateY(-50%) scale(0.92);
  z-index: 5;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid var(--um-hairline);
  background: rgba(20, 20, 22, 0.78);
  backdrop-filter: blur(12px);
  color: var(--um-quiet);
  cursor: pointer;
  opacity: 0;
  pointer-events: none;
  transition:
    opacity 160ms var(--um-ease),
    transform 160ms var(--um-ease),
    color 140ms var(--um-ease),
    background 140ms var(--um-ease),
    border-color 140ms var(--um-ease);
}

.um-nav-btn--prev {
  left: 14px;
}

.um-nav-btn--next {
  right: 14px;
}

.um-sub-box:hover .um-nav-btn,
.um-nav-btn:focus-visible {
  opacity: 1;
  pointer-events: auto;
  transform: translateY(-50%) scale(1);
}

.um-sub-box--moving .um-nav-btn,
.um-sub-box--resizing .um-nav-btn {
  opacity: 0 !important;
  pointer-events: none;
}

.um-nav-btn:hover {
  background: var(--um-paper-glass);
  border-color: var(--um-hairline-strong);
  color: var(--um-accent-ink);
}

.um-nav-btn:active {
  transform: translateY(-50%) scale(0.93);
}

/* Subtle translucent full-line translate button beside Next (visible on subtitle hover/focus) */
.um-translate-btn {
  position: absolute;
  top: 50%;
  right: 52px;
  transform: translateY(-50%) scale(0.92);
  z-index: 5;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid rgba(247, 245, 242, 0.1);
  background: rgba(20, 20, 22, 0.56);
  backdrop-filter: blur(12px);
  color: rgba(247, 245, 242, 0.72);
  cursor: pointer;
  opacity: 0;
  pointer-events: none;
  transition:
    opacity 160ms var(--um-ease),
    transform 160ms var(--um-ease),
    color 140ms var(--um-ease),
    background 140ms var(--um-ease),
    border-color 140ms var(--um-ease),
    box-shadow 140ms var(--um-ease);
}

.um-translate-btn--solo {
  right: 14px;
}

.um-sub-box:hover .um-translate-btn,
.um-sub-box:focus-within .um-translate-btn,
.um-translate-btn:focus-visible {
  opacity: 0.86;
  pointer-events: auto;
  transform: translateY(-50%) scale(1);
}

.um-sub-box--moving .um-translate-btn,
.um-sub-box--resizing .um-translate-btn {
  opacity: 0 !important;
  pointer-events: none;
}

.um-sub-box:hover .um-translate-btn:hover,
.um-sub-box:hover .um-translate-btn--active,
.um-sub-box:focus-within .um-translate-btn--active,
.um-translate-btn:focus-visible {
  opacity: 1;
}

.um-translate-btn:hover,
.um-translate-btn--active {
  background: var(--um-paper-glass);
  border-color: rgba(255, 136, 118, 0.4);
  color: var(--um-accent-ink);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
}

.um-translate-btn:active {
  transform: translateY(-50%) scale(0.93);
}

.um-translate-btn:focus-visible {
  outline: 2px solid var(--um-accent-ink);
  outline-offset: 2px;
}

.um-sub-box {
  position: relative;
  pointer-events: auto;
  min-width: 0;
  width: fit-content;
  max-width: 78cqw;
  padding: 0.22em 54px;
  border-radius: 0.44em;
  background: transparent;
  border: 1px solid transparent;
  text-align: center;
  line-height: 1.66;
  letter-spacing: -0.012em;
  color: var(--um-ink);
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.65);
  user-select: none;
  touch-action: none;
  cursor: grab;
  transition: border-color 160ms var(--um-ease);
}

.um-sub-box:hover {
  border-color: rgba(247, 245, 242, 0.14);
}

.um-sub-box--with-translate {
  padding-inline: 90px;
}

.um-sub-box--frozen {
  cursor: default;
}

.um-sub-box--moving {
  cursor: grabbing;
  border-color: var(--um-accent-ink);
}

.um-sub-box--resizing {
  cursor: ew-resize;
  border-color: var(--um-accent-ink);
}

.um-sub-pill {
  display: inline;
  padding: 0.14em 0.42em;
  border-radius: 0.28em;
  background: var(--um-paper-sub);
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.28);
  transition: background 160ms var(--um-ease);
}

.um-sub-pill--transparent {
  background: transparent;
  box-shadow: none;
}

.um-sub-box--color-white {
  color: var(--um-ink);
}

.um-sub-box--color-yellow {
  color: #f5d376;
}

.um-sub-box--color-black {
  color: #141416;
  text-shadow:
    0 1px 2px rgba(255, 255, 255, 0.72),
    0 0 8px rgba(255, 255, 255, 0.45);
}

.um-sub-box--color-black .um-word:hover {
  background: rgba(20, 20, 22, 0.12);
  color: #000000;
}

.um-sub-box--color-black .um-word--selected {
  background: #ffd7cc;
  color: #141416;
}

.um-sub-box--color-black .um-word--selected:hover {
  background: #ffc5b5;
}

.um-sub-box--transparent {
  text-shadow:
    0 1px 2px rgba(0, 0, 0, 0.98),
    0 2px 8px rgba(0, 0, 0, 0.92),
    0 0 14px rgba(0, 0, 0, 0.75);
}

.um-sub-box--color-black.um-sub-box--transparent {
  text-shadow:
    0 1px 2px rgba(255, 255, 255, 0.95),
    0 0 10px rgba(255, 255, 255, 0.85),
    0 0 18px rgba(255, 255, 255, 0.65);
}

/* Subtle left/right edge resize handles (visible only on hover/drag) */
.um-edge-handle {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 18px;
  z-index: 6;
  pointer-events: auto;
  cursor: ew-resize;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  transition: opacity 150ms var(--um-ease);
}

.um-edge-handle::after {
  content: "";
  width: 3.5px;
  height: 24px;
  max-height: 58%;
  border-radius: 999px;
  background: rgba(247, 245, 242, 0.55);
}

.um-edge-handle--left {
  left: -6px;
}

.um-edge-handle--right {
  right: -6px;
}

.um-sub-box:hover .um-edge-handle,
.um-sub-box--resizing .um-edge-handle {
  opacity: 1;
}

.um-edge-handle:hover::after,
.um-sub-box--resizing .um-edge-handle::after {
  background: var(--um-accent-ink);
}

.um-resize-badge {
  position: absolute;
  top: -26px;
  left: 50%;
  transform: translateX(-50%);
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--um-paper-glass);
  border: 1px solid var(--um-hairline-strong);
  color: var(--um-accent-ink);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
  white-space: nowrap;
  pointer-events: none;
}

.um-sub-line {
  display: block;
}

.um-word {
  display: inline;
  padding: 1px 4px;
  margin: 0 -2px;
  border-radius: 5px;
  cursor: pointer;
  transition:
    background 110ms var(--um-ease),
    color 110ms var(--um-ease);
}

.um-word:hover {
  background: var(--um-wash-hover);
  color: #ffffff;
}

.um-word--selected {
  background: var(--um-mark);
  color: var(--um-ink);
}

.um-word--selected:hover {
  background: #773d36;
}

.um-sep {
  white-space: pre-wrap;
}

/* Minimal top-right local subtitle pill */
.um-corner-bar {
  position: absolute;
  top: 12px;
  right: 14px;
  display: flex;
  align-items: center;
  gap: 6px;
  pointer-events: auto;
  opacity: 0.22;
  transition: opacity 180ms var(--um-ease);
}

.um-corner-bar:hover,
.um-corner-bar--active {
  opacity: 1;
}

.um-pill-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--um-hairline);
  background: rgba(20, 20, 22, 0.84);
  backdrop-filter: blur(10px);
  color: var(--um-quiet);
  font-size: 11.5px;
  font-weight: 550;
  cursor: pointer;
  transition: color 140ms var(--um-ease), background 140ms var(--um-ease), border-color 140ms var(--um-ease);
}

.um-pill-btn:hover {
  background: var(--um-paper);
  border-color: var(--um-hairline-strong);
  color: var(--um-ink);
}

/* Unmumble Editorial Translation & Save Popover */
@keyframes um-pop-in {
  from {
    opacity: 0;
    transform: translate(-50%, calc(-100% - 8px)) scale(0.98);
  }
  to {
    opacity: 1;
    transform: translate(-50%, calc(-100% - 14px)) scale(1);
  }
}

.um-popover {
  position: fixed;
  z-index: 2147483647;
  pointer-events: auto;
  width: min(332px, calc(100vw - 24px));
  padding: 14px 15px;
  border-radius: 14px;
  border: 1px solid var(--um-hairline-strong);
  background: var(--um-paper-glass);
  backdrop-filter: blur(22px);
  box-shadow: 0 22px 50px rgba(0, 0, 0, 0.62);
  display: flex;
  flex-direction: column;
  gap: 10px;
  transform: translate(-50%, calc(-100% - 14px));
  animation: um-pop-in 160ms var(--um-ease) both;
  color: var(--um-ink);
  text-align: left;
  cursor: default;
}

@keyframes um-pop-in-below {
  from { opacity: 0; transform: translate(-50%, 8px) scale(0.98); }
  to { opacity: 1; transform: translate(-50%, 14px); }
}

.um-popover--below {
  transform: translate(-50%, 14px);
  animation-name: um-pop-in-below;
}

.um-popover--page {
  overflow: auto;
  overscroll-behavior: contain;
}

.um-popover--page > * {
  flex-shrink: 0;
}

.um-popover-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.um-term-wrap {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.um-term-row {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  min-width: 0;
}

.um-term {
  margin: 0;
  font-size: 19px;
  font-weight: 650;
  letter-spacing: -0.025em;
  color: var(--um-ink);
  line-height: 1.2;
  word-break: break-word;
}

.um-term--compact {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.015em;
  line-height: 1.38;
}

.um-speak-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  margin-top: -1px;
  flex-shrink: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--um-quiet);
  cursor: pointer;
  transition:
    background 140ms var(--um-ease),
    color 140ms var(--um-ease),
    transform 100ms var(--um-ease);
}

.um-speak-btn > svg {
  display: block;
}

.um-speak-btn:hover {
  background: var(--um-wash-hover);
  color: var(--um-ink);
}

.um-speak-btn:active {
  transform: scale(0.94);
}

.um-speak-btn--speaking {
  background: rgba(255, 136, 118, 0.16);
  color: var(--um-accent-ink);
}

.um-speak-btn--speaking:hover {
  background: rgba(255, 136, 118, 0.24);
  color: var(--um-accent-ink);
}

.um-existing-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--um-accent-ink);
}

.um-close-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--um-quiet);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  transition: background 140ms var(--um-ease), color 140ms var(--um-ease);
}

.um-close-btn:hover {
  background: var(--um-wash-hover);
  color: var(--um-ink);
}

.um-translation-input {
  display: block;
  width: 100%;
  min-height: 38px;
  padding: 8px 11px;
  border-radius: 10px;
  border: 1px solid var(--um-hairline);
  background: var(--um-wash);
  color: var(--um-ink);
  font-family: inherit;
  font-size: 14.5px;
  font-weight: 500;
  line-height: 1.44;
  letter-spacing: -0.01em;
  resize: none;
  overflow: hidden;
  outline: none;
  field-sizing: content;
  transition: border-color 140ms var(--um-ease), background 140ms var(--um-ease);
}

.um-translation-input:focus {
  border-color: var(--um-accent-ink);
  background: rgba(247, 245, 242, 0.09);
}

.um-translation-input::placeholder {
  color: var(--um-quiet);
}

.um-translation-field {
  display: grid;
  width: 100%;
  border-radius: 10px;
  border: 1px solid var(--um-hairline);
  background: var(--um-wash);
  transition: border-color 140ms var(--um-ease), background 140ms var(--um-ease);
}

.um-translation-field:focus-within {
  border-color: var(--um-accent-ink);
  background: rgba(247, 245, 242, 0.09);
}

.um-translation-backdrop,
.um-translation-input--layered {
  grid-area: 1 / 1;
  display: block;
  width: 100%;
  min-width: 0;
  min-height: 38px;
  margin: 0;
  padding: 8px 11px 10px;
  border: 0;
  border-radius: 10px;
  font-family: inherit;
  font-size: 14.5px;
  font-weight: 500;
  line-height: 1.56;
  letter-spacing: -0.01em;
  white-space: pre-wrap;
  overflow-wrap: break-word;
  word-break: normal;
  box-sizing: border-box;
}

.um-translation-backdrop {
  color: transparent;
  pointer-events: none;
  user-select: none;
}

.um-translation-input--layered {
  height: 100%;
  background: transparent;
  field-sizing: fixed;
}

.um-translation-input--layered:focus {
  border-color: transparent;
  background: transparent;
}

.um-context-match {
  color: inherit;
  background-color: transparent;
  background-image:
    linear-gradient(90deg, rgba(255, 136, 118, 0.95), rgba(255, 158, 102, 0.95)),
    linear-gradient(to top, rgba(255, 136, 118, 0.14), rgba(255, 136, 118, 0.03));
  background-repeat: no-repeat;
  background-position: 0 100%, 0 0;
  background-size: 100% 2.5px, 100% 100%;
  border-radius: 3px 3px 2px 2px;
  padding-bottom: 2px;
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
}

.um-popover--full-line {
  width: min(368px, calc(100vw - 24px));
}

.um-status-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.45;
  color: var(--um-quiet);
}

.um-status-text--error {
  color: var(--um-accent-ink);
}

.um-inline-link {
  padding: 4px 6px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--um-quiet);
  font-size: 12px;
  font-weight: 550;
  letter-spacing: -0.005em;
  cursor: pointer;
  transition: color 140ms var(--um-ease), background 140ms var(--um-ease);
}

.um-inline-link:hover {
  color: var(--um-accent-ink);
  background: var(--um-wash);
}

.um-line-translation {
  margin: 0;
  padding: 8px 10px 10px;
  border-radius: 10px;
  background: var(--um-wash);
  font-size: 12.5px;
  line-height: 1.58;
  color: var(--um-ink);
  user-select: text;
}

.um-line-translation--muted {
  color: var(--um-quiet);
}

.um-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 2px;
}

.um-btn-primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 38px;
  padding: 0 14px 0 10px;
  border: 0;
  border-radius: 10px;
  background: var(--um-cta);
  color: #ffffff;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: -0.005em;
  cursor: pointer;
  transition:
    background 150ms var(--um-ease),
    transform 100ms var(--um-ease);
}

.um-btn-primary > svg,
.um-icon-save > svg {
  flex: 0 0 auto;
  display: block;
}

.um-icon-save {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 38px;
  padding: 0 12px;
  border-radius: 11px;
  border: 1px solid rgba(255, 136, 118, 0.35);
  background: var(--um-cta);
  color: #ffffff;
  cursor: pointer;
  transition:
    background 150ms var(--um-ease),
    transform 120ms var(--um-ease),
    border-color 150ms var(--um-ease);
}

.um-icon-save:not(.um-icon-save--saved):hover:not(:disabled) {
  background: var(--um-cta-hover);
  border-color: var(--um-accent-ink);
  transform: scale(1.03);
}

.um-icon-save:active:not(:disabled) {
  transform: scale(0.96);
}

.um-icon-save--pending {
  opacity: 0.65;
  cursor: progress;
}

.um-icon-save--saved {
  border-color: rgba(134, 201, 151, 0.45);
  background: rgba(134, 201, 151, 0.16);
  color: var(--um-success);
  font-size: 13px;
  font-weight: 600;
}

.um-icon-save--saved:disabled {
  cursor: default;
}

.um-icon-save--remove {
  border-color: rgba(255, 136, 118, 0.6);
  background: rgba(211, 58, 42, 0.2);
  color: var(--um-accent-ink);
}

.um-vocabulary-action {
  display: flex;
  align-items: center;
  gap: 8px;
}

.um-card-feedback {
  font-size: 13px;
  color: var(--um-quiet);
}

.um-card-feedback:empty {
  display: none;
}

.um-btn-primary:hover:not(:disabled) {
  background: var(--um-cta-hover);
}

.um-btn-primary:active:not(:disabled) {
  transform: scale(0.97);
}

.um-btn-primary:disabled {
  opacity: 0.55;
  cursor: default;
}

.um-btn-secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--um-hairline);
  background: var(--um-wash);
  color: var(--um-ink);
  font-size: 12.5px;
  font-weight: 550;
  cursor: pointer;
  transition: background 140ms var(--um-ease);
}

.um-btn-secondary:hover {
  background: var(--um-wash-hover);
}

.um-saved-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 12px;
  border-radius: 10px;
  background: rgba(134, 201, 151, 0.14);
  border: 1px solid rgba(134, 201, 151, 0.28);
  color: var(--um-success);
  font-size: 12.5px;
  font-weight: 600;
}

.um-hint {
  font-size: 11px;
  color: var(--um-quiet);
  opacity: 0.78;
}

@media (hover: none) {
  .um-translate-btn {
    opacity: 0.86;
    pointer-events: auto;
    transform: translateY(-50%) scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .um-popover {
    animation: none;
  }
}
`;
