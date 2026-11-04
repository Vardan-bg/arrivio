/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#000000',
    textSecondary: '#60646C',
    background: '#ffffff',
    backgroundElement: '#F0F0F3',
    backgroundSelected: '#E0E1E6',
    border: '#D0D0D0',
    /** Interactive outlines/text only: keep generic border and surface tokens unchanged.
     * Secondary/ghost buttons rest transparent; buttonPressedBackground is transient
     * press feedback, not a selected-page/card background. Filled actions use the
     * primary/primaryPressed + textOnPrimary (or danger equivalents) pairs. */
    buttonBorder: '#737780',
    buttonText: '#1d4ed8',
    buttonPressedBackground: '#E0E1E6',
    /** Timeline chrome only. Keep the green-to-red data line and brand intact. */
    timelineProgress: '#D8E5FA',
    timelineCursor: '#2454A6',
    inputBackground: '#F5F5F5',
    /** Text links only: 4.5:1 on every background token in this theme. */
    link: '#1d4ed8',
    primary: '#2563eb',
    primaryPressed: '#1d4ed8',
    danger: '#b91c1c',
    dangerPressed: '#991b1b',
    success: '#22c55e',
    warning: '#f59e0b',
    info: '#3b82f6',
    /** Amber accent for subscription / premium features (labels, buttons, borders). */
    premium: '#D97706',
    premiumSoft: 'rgba(217, 119, 6, 0.12)',
    /** Brand teal-green (the attnd.io mark), for brand-marked chrome. */
    brand: '#2FA98C',
    textOnPrimary: '#ffffff',
    textOnDanger: '#ffffff',
  },
  dark: {
    text: '#FAF9FA',
    textSecondary: '#B8B8BA',
    background: '#3E3D40',
    backgroundElement: '#2f2e30',
    backgroundSelected: '#45454A',
    border: '#353437',
    /** Same button-only contract as light; mirror every token in global.css. */
    buttonBorder: '#92929C',
    buttonText: '#C2C1FF',
    buttonPressedBackground: '#45454A',
    timelineProgress: '#405169',
    timelineCursor: '#A9C7F5',
    inputBackground: '#302F32',
    /** Text links only: 4.5:1 on every background token in this theme. */
    link: '#C2C1FF',
    primary: '#6966FA',
    primaryPressed: '#5A57E8',
    danger: '#FF5B73',
    dangerPressed: '#E8485F',
    success: '#6E56CF',
    warning: '#FFE35D',
    info: '#2288FF',
    /** Amber accent for subscription / premium features (labels, buttons, borders). */
    premium: '#FBBF24',
    premiumSoft: 'rgba(251, 191, 36, 0.16)',
    /** Brand teal-green (the attnd.io mark), for brand-marked chrome. */
    brand: '#5BD98C',
    textOnPrimary: '#FFFFFF',
    textOnDanger: '#FFFFFF',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

/** AsyncStorage/localStorage key holding the theme preference (`ThemePreference`).
 *  Read synchronously by the pre-paint script in `+html.tsx`. */
export const THEME_STORAGE_KEY = 'themePreference';

/**
 * Web palette: every color as a `var(--color-*)` reference instead of a literal.
 * The variables are defined in `global.css` (`:root` / `html.dark`) and mirror
 * `Colors` — a unit test fails if the two drift. Because the values are
 * resolved by the browser, switching the `dark` class on `<html>` re-themes the
 * entire UI without a React render, which is what removes the static-export
 * theme flash. Native keeps using the literal `Colors` object.
 */
export const WebColors = Object.fromEntries(
  (Object.keys(Colors.light) as ThemeColor[]).map((key) => [key, `var(--color-${key})`]),
) as Record<ThemeColor, string>;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
/** Default content column width: dashboard / form / detail screens. */
export const MaxContentWidth = 800;
/** Wider column for public discovery grids (home feed, browse listings). */
export const MaxWideWidth = 960;

/**
 * Screen body container: full width on phones, capped and centered on wide
 * screens. Spread into a page's `list` / `scroll` style so every page body
 * shares one column instead of drifting between 640/720/800/960/full-bleed.
 */
export function contentColumn(maxWidth: number = MaxContentWidth) {
  return { width: '100%' as const, maxWidth, alignSelf: 'center' as const };
}
