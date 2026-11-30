import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Pressable } from '@/components/ui/pressable';
import { Moon, Sun } from '@/components/icons';
import { useTheme } from '@/hooks/use-theme';
import { useThemeContext } from '@/contexts/theme';

/**
 * Compact light/dark switch for the public header, where anonymous visitors have
 * no settings menu. Signed-in users keep the full System/Light/Dark choice in
 * `HeaderRight`, so this deliberately only flips the two resolved themes.
 */
export function ThemeToggle() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { scheme, setPreference } = useThemeContext();
  const [hovered, setHovered] = useState(false);
  const next = scheme === 'dark' ? 'light' : 'dark';
  const Icon = next === 'dark' ? Moon : Sun;
  const label = next === 'dark' ? t('common.themeToggleToDark') : t('common.themeToggleToLight');
  return (
    <Pressable
      testID="header-theme-toggle"
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: scheme === 'dark' }}
      hitSlop={8}
      onPress={() => setPreference(next)}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => [
        styles.trigger,
        (pressed || hovered) && {
          backgroundColor: pressed ? theme.buttonPressedBackground : theme.backgroundElement,
        },
      ]}
    >
      <Icon size={18} color={theme.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  trigger: {
    minWidth: 32,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
});
