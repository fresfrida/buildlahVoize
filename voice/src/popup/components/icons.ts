// Inline SVG icons (no emoji, no icon font). They take the text colour.
const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor">${body}</svg>`;

export const ICONS = {
  play: svg('<path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/>'),
  pause: svg('<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>'),
  stop: svg('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
  info: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
  /** The Voize mark: speech wave in a rounded square (same geometry as src/icons/icon.svg). */
  mark: `<svg viewBox="0 0 128 128" aria-hidden="true" focusable="false"><rect x="8" y="8" width="112" height="112" rx="28" fill="none" stroke="currentColor" stroke-width="12"/><g stroke="currentColor" stroke-width="10" stroke-linecap="round"><line x1="40" y1="56" x2="40" y2="72"/><line x1="56" y1="42" x2="56" y2="86"/><line x1="72" y1="34" x2="72" y2="94"/><line x1="88" y1="46" x2="88" y2="82"/></g></svg>`,
} as const;

export type IconName = Exclude<keyof typeof ICONS, "mark" | "info">;
