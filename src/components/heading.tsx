import { createElement, type ReactNode } from 'react';
import { Platform, Text, type StyleProp, type TextStyle } from 'react-native';

import type { ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type HeadingType = 'title' | 'subtitle' | 'smallBold';

const NATIVE: Record<HeadingType, TextStyle> = {
  title: { fontSize: 48, lineHeight: 52, fontWeight: '600' },
  subtitle: { fontSize: 32, lineHeight: 44, fontWeight: '600' },
  smallBold: { fontSize: 14, lineHeight: 20, fontWeight: '700' },
};

const WEB: Record<HeadingType, Record<string, string | number>> = {
  title: { fontSize: 48, lineHeight: '52px', fontWeight: 600 },
  subtitle: { fontSize: 32, lineHeight: '44px', fontWeight: 600 },
  smallBold: { fontSize: 14, lineHeight: '20px', fontWeight: 700 },
};

/**
 * Semantic heading. `ThemedText accessibilityRole="header"` maps every heading
 * to an `<h1>` on React Native Web, which gave marketing pages four H1s. This
 * renders a real h1/h2/h3 on web and keeps the native accessibility role.
 */
export function Heading({
  level,
  type = 'subtitle',
  themeColor = 'text',
  children,
  style,
}: {
  level: 1 | 2 | 3;
  type?: HeadingType;
  themeColor?: ThemeColor;
  children: ReactNode;
  style?: StyleProp<TextStyle>;
}) {
  const theme = useTheme();
  if (Platform.OS === 'web') {
    return createElement(
      `h${level}`,
      {
        style: {
          margin: 0,
          color: theme[themeColor],
          fontFamily: 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
          ...WEB[type],
        },
      },
      children,
    );
  }
  return (
    <Text accessibilityRole="header" style={[{ color: theme[themeColor] }, NATIVE[type], style]}>
      {children}
    </Text>
  );
}
