import { describe, expect, it } from 'vitest';
import { parseTheme, themeAttribute } from './theme';

describe('parseTheme', () => {
  it.each(['system', 'light', 'dark'] as const)('reads %s', (theme) => {
    expect(parseTheme(theme)).toBe(theme);
  });

  it.each([undefined, '', 'blue', 'DARK'])('falls back to system for %j', (value) => {
    expect(parseTheme(value)).toBe('system');
  });
});

describe('themeAttribute', () => {
  it('sets the attribute for a chosen light or dark theme', () => {
    expect(themeAttribute('light')).toBe('light');
    expect(themeAttribute('dark')).toBe('dark');
  });

  it('leaves it off for system, so the stylesheet follows the OS', () => {
    expect(themeAttribute('system')).toBeUndefined();
  });
});
