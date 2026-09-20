import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

type ButtonProps = Omit<PressableProps, 'style'> & {
  title: string;
  variant?: ButtonVariant;
  loading?: boolean;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

export function Button({
  title,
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

  const palette =
    variant === 'primary'
      ? { bg: theme.primary, bgPressed: theme.primaryPressed, color: theme.textOnPrimary, border: 'transparent' }
      : variant === 'danger'
        ? { bg: theme.danger, bgPressed: theme.dangerPressed, color: theme.textOnDanger, border: 'transparent' }
        : variant === 'secondary'
          ? { bg: 'transparent', bgPressed: theme.backgroundSelected, color: theme.primary, border: theme.border }
          : { bg: 'transparent', bgPressed: theme.backgroundSelected, color: theme.primary, border: 'transparent' };

  const bg = pressed ? palette.bgPressed : palette.bg;

  return (
    <Pressable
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
        <ActivityIndicator color={palette.color} />
      ) : (
        <Text style={[styles.text, { color: palette.color }, textStyle]}>{title}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderRadius: 8,
    borderWidth: 1,
  },
  fullWidth: { alignSelf: 'stretch' },
  text: { fontWeight: '600', fontSize: 15 },
});
