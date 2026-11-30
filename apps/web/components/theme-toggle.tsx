'use client';

import { useState, type ReactNode } from 'react';
import { THEME_COOKIE, THEME_COOKIE_MAX_AGE, type Theme, themeAttribute } from '@/lib/theme';
import { MonitorIcon, MoonIcon, SunIcon } from './icons';

const OPTIONS: { theme: Theme; label: string; icon: ReactNode }[] = [
  { theme: 'system', label: 'System', icon: <MonitorIcon /> },
  { theme: 'light', label: 'Light', icon: <SunIcon /> },
  { theme: 'dark', label: 'Dark', icon: <MoonIcon /> },
];

/**
 * Applies a theme to the page at once, and remembers it in a cookie so the
 * server renders the next page in it too.
 *
 * @param theme - The chosen theme (Theme).
 * @returns void - The page's theme and the cookie are updated.
 */
export function applyTheme(theme: Theme): void {
  const attribute = themeAttribute(theme);
  if (attribute) document.documentElement.dataset['theme'] = attribute;
  else delete document.documentElement.dataset['theme'];
  document.cookie = `${THEME_COOKIE}=${theme}; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE}; SameSite=Lax`;
}

/**
 * The theme switch: System, Light or Dark, as one group of radio buttons.
 *
 * @param params - The theme the page was rendered with ({ initial: Theme }).
 * @returns JSX.Element - The switch.
 */
export function ThemeToggle({ initial }: { initial: Theme }) {
  const [theme, setTheme] = useState<Theme>(initial);

  /**
   * Chooses a theme: applies it and marks it chosen.
   *
   * @param next - The theme to use (Theme).
   * @returns void - The theme is applied.
   */
  const choose = (next: Theme): void => {
    applyTheme(next);
    setTheme(next);
  };

  return (
    <div
      className="theme-toggle"
      role="radiogroup"
      aria-label="Theme"
      onKeyDown={(event) => {
        // Arrow keys move between the options, as in a native radio group.
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const index = OPTIONS.findIndex((option) => option.theme === theme);
        const next = OPTIONS[(index + step + OPTIONS.length) % OPTIONS.length]!;
        choose(next.theme);
        event.currentTarget
          .querySelector<HTMLButtonElement>(`[data-theme-option="${next.theme}"]`)
          ?.focus();
      }}
    >
      {OPTIONS.map((option) => (
        <button
          key={option.theme}
          type="button"
          role="radio"
          aria-checked={theme === option.theme}
          aria-label={option.label}
          title={option.label}
          // Only the chosen option is in the tab order; arrows reach the others.
          tabIndex={theme === option.theme ? 0 : -1}
          data-theme-option={option.theme}
          className="theme-option"
          onClick={() => choose(option.theme)}
        >
          {option.icon}
        </button>
      ))}
    </div>
  );
}
