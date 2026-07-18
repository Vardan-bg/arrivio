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
import { AppColors, type ButtonVariant } from '@/constants/colors';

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

  const palette =
    variant === 'primary'
      ? { bg: AppColors.primary, bgPressed: AppColors.primaryPressed, color: AppColors.textOnPrimary, border: 'transparent' }
      : variant === 'danger'
        ? { bg: AppColors.danger, bgPressed: AppColors.dangerPressed, color: AppColors.textOnDanger, border: 'transparent' }
        : variant === 'secondary'
          ? { bg: 'transparent', bgPressed: AppColors.border, color: AppColors.primary, border: AppColors.border }
          : { bg: 'transparent', bgPressed: AppColors.border, color: '#ffffff', border: 'transparent' };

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
