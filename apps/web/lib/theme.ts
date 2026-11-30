/** The dashboard's colour themes. `system` follows the operating system's setting. */
export const THEMES = ['system', 'light', 'dark'] as const;

export type Theme = (typeof THEMES)[number];

/**
 * The cookie holding the chosen theme. A plain preference: read by the
 * dashboard's server, so the first paint already has the right colours.
 */
export const THEME_COOKIE = 'neuron_theme';

/** How long the choice is remembered: a year. */
export const THEME_COOKIE_MAX_AGE = 365 * 24 * 60 * 60;

/**
 * Reads a theme from the cookie's value.
 *
 * @param value - The cookie's value, if any (string | undefined).
 * @returns Theme - The theme, or `system` for a missing or unknown value.
 */
export function parseTheme(value: string | undefined): Theme {
  return THEMES.find((theme) => theme === value) ?? 'system';
}

/**
 * The value for the `data-theme` attribute on <html>: set for a chosen light
 * or dark theme, left off for `system` so the stylesheet follows the OS.
 *
 * @param theme - The chosen theme (Theme).
 * @returns 'light' | 'dark' | undefined - The attribute's value, or undefined to leave it off.
 */
export function themeAttribute(theme: Theme): 'light' | 'dark' | undefined {
  return theme === 'system' ? undefined : theme;
}
