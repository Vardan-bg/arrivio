import { LoadingIndicator } from '@/components/loading-indicator';
import { useState } from 'react';
import type { LucideIcon } from '@/components/icons';
import {
  Platform,
  StyleSheet,
  Text,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { Pressable, type AppPressableProps } from '@/components/ui/pressable';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

type ButtonProps = Omit<AppPressableProps, 'style'> & {
  title: string;
  /** Pair an action icon with the visible title; its color follows the variant. */
  icon?: LucideIcon;
  variant?: ButtonVariant;
  loading?: boolean;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

export function Button({
  title,
  icon: Icon,
  variant = 'primary',
  loading = false,
  fullWidth = false,
  disabled,
  style,
  textStyle,
  ...rest
}: ButtonProps) {
  const [pressed, setPressed] = useState(false);
  const theme = useTheme();

  // Use button-specific tokens for transparent actions. Shared border/backgroundSelected
  // also style cards, menus and selections: changing them to fix buttons affects other UI.
  // Keep filled variants paired with their on-fill text tokens; caller overrides are
  // reserved for explicit semantic variants (e.g. premium), not contrast workarounds.
  const palette =
    variant === 'primary'
      ? {
          bg: theme.primary,
          bgPressed: theme.primaryPressed,
          color: theme.textOnPrimary,
          border: 'transparent',
        }
      : variant === 'danger'
        ? {
            bg: theme.danger,
            bgPressed: theme.dangerPressed,
            color: theme.textOnDanger,
            border: 'transparent',
          }
        : variant === 'secondary'
          ? {
              bg: 'transparent',
              bgPressed: theme.buttonPressedBackground,
              color: theme.buttonText,
              border: theme.buttonBorder,
            }
          : {
              bg: 'transparent',
              bgPressed: theme.buttonPressedBackground,
              color: theme.buttonText,
              border: 'transparent',
            };

  const bg = pressed ? palette.bgPressed : palette.bg;

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[
        styles.base,
        { backgroundColor: bg, borderColor: palette.border, opacity: disabled ? 0.4 : 1 },
        fullWidth && styles.fullWidth,
        style,
      ]}
      {...rest}
    >
      {loading ? (
        <LoadingIndicator color={palette.color} />
      ) : (
        <>
          {Icon && (
            <Icon
              size={16}
              color={palette.color}
              {...(Platform.OS === 'web'
                ? { 'aria-hidden': true as const }
                : { accessible: false })}
            />
          )}
          <Text style={[styles.text, { color: palette.color }, textStyle]}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    maxWidth: '100%',
    columnGap: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderRadius: 8,
    borderWidth: 1,
  },
  fullWidth: { alignSelf: 'stretch' },
  text: { fontWeight: '600', fontSize: 15, flexShrink: 1 },
});
