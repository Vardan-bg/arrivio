import { Platform } from 'react-native';

import { Colors, WebColors } from '@/constants/theme';
import { useThemeContext } from '@/contexts/theme';

/**
 * The active palette. On web the values are `var(--color-*)` references, so the
 * browser resolves them from the `dark` class on `<html>` (see `global.css`) —
 * theming is pure CSS and survives static-export hydration with no flash. Native
 * uses the literal colors of the resolved scheme.
 */
export function useTheme() {
  const { scheme } = useThemeContext();
  if (Platform.OS === 'web') return WebColors;
  return Colors[scheme];
}

/** The theme actually in effect: `light` | `dark`. */
export function useResolvedTheme() {
  return useThemeContext().scheme;
}
