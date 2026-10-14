import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Colors, THEME_STORAGE_KEY, type ThemeColor } from '@/constants/theme';
import { parseThemePreference } from '@/contexts/theme';

/**
 * The web theme palette lives twice by necessity: `Colors` (native + the single
 * source of truth) and the `--color-*` custom properties in `global.css` that
 * the pre-paint script relies on. These tests fail if the two drift, and if the
 * bootstrap stops reading the same storage key the app writes.
 */

const root = join(__dirname, '..');
const css = readFileSync(join(root, 'global.css'), 'utf8');

function cssVars(block: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const match of block.matchAll(/--color-([A-Za-z]+)\s*:\s*([^;]+);/g)) {
    vars[match[1]] = match[2];
  }
  return vars;
}

const normalize = (value: string) => value.replace(/\s+/g, '').toLowerCase();

const darkIndex = css.indexOf('html.dark');
const lightVars = cssVars(css.slice(0, darkIndex));
const darkVars = cssVars(css.slice(darkIndex));

describe('theme CSS variables', () => {
  it('defines a light variable for every palette color, with the exact value', () => {
    for (const key of Object.keys(Colors.light) as ThemeColor[]) {
      expect(lightVars[key]).toBeDefined();
      expect(normalize(lightVars[key])).toBe(normalize(Colors.light[key]));
    }
  });

  it('defines a dark variable for every palette color, with the exact value', () => {
    for (const key of Object.keys(Colors.dark) as ThemeColor[]) {
      expect(darkVars[key]).toBeDefined();
      expect(normalize(darkVars[key])).toBe(normalize(Colors.dark[key]));
    }
  });

  it('does not define variables that the palette does not have', () => {
    expect(Object.keys(lightVars).sort()).toEqual(Object.keys(Colors.light).sort());
    expect(Object.keys(darkVars).sort()).toEqual(Object.keys(Colors.dark).sort());
  });

  it('switches color-scheme with the dark class so the canvas and form controls follow', () => {
    expect(css).toMatch(/:root\s*\{[^}]*color-scheme:\s*light/s);
    expect(css).toMatch(/html\.dark\s*\{[^}]*color-scheme:\s*dark/s);
  });
});

describe('pre-paint theme bootstrap', () => {
  const html = readFileSync(join(root, 'app', '+html.tsx'), 'utf8');

  it('reads the same storage key the app persists', () => {
    expect(THEME_STORAGE_KEY).toBe('themePreference');
    // The bootstrap must use the shared constant, not a copy of the literal.
    expect(html).toContain('THEME_STORAGE_KEY');
    expect(html).toContain(`from '@/constants/theme'`);
  });

  it('falls back to the OS preference and toggles the dark class', () => {
    expect(html).toContain('prefers-color-scheme: dark');
    expect(html).toContain("classList.toggle('dark'");
  });

  it('is guarded so disabled storage cannot break the page', () => {
    expect(html).toContain('try{');
    expect(html).toContain('catch(e){}');
  });
});

describe('theme preference parsing', () => {
  it('accepts light and dark (including legacy stored values)', () => {
    expect(parseThemePreference('light')).toBe('light');
    expect(parseThemePreference('dark')).toBe('dark');
  });

  it('treats missing and unknown values as system', () => {
    expect(parseThemePreference(null)).toBe('system');
    expect(parseThemePreference('system')).toBe('system');
    expect(parseThemePreference('purple')).toBe('system');
  });
});
