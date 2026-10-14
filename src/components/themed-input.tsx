import { forwardRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff } from 'lucide-react-native';
import {
  Pressable,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { Spacing } from '@/constants/theme';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

interface ThemedInputProps extends TextInputProps {
  label?: string;
}

export const ThemedInput = forwardRef<TextInput, ThemedInputProps>(function ThemedInput(
  { label, secureTextEntry, style, ...props },
  ref,
) {
  const theme = useTheme();
  const { t } = useTranslation();
  const [hidden, setHidden] = useState(true);

  const labelEl = label ? (
    <ThemedText type="small" style={{ marginBottom: Spacing.half }}>
      {label}
    </ThemedText>
  ) : null;

  if (!secureTextEntry) {
    return (
      <>
        {labelEl}
        <TextInput
          ref={ref}
          placeholderTextColor={theme.textSecondary}
          className="text-black dark:text-white"
          {...props}
          style={[
            {
              color: theme.text,
              borderWidth: 1,
              borderColor: theme.border,
              backgroundColor: theme.inputBackground,
              borderRadius: 8,
              padding: Spacing.two,
              fontSize: 16,
            },
            style,
          ]}
        />
      </>
    );
  }

  return (
    <>
      {labelEl}
      <View
        style={[
          {
            flexDirection: 'row',
            alignItems: 'center',
            borderWidth: 1,
            borderColor: theme.border,
            backgroundColor: theme.inputBackground,
            borderRadius: 8,
            padding: Spacing.two,
          },
          style as StyleProp<ViewStyle>,
        ]}
      >
        <TextInput
          ref={ref}
          placeholderTextColor={theme.textSecondary}
          className="text-black dark:text-white"
          {...props}
          secureTextEntry={hidden}
          style={{ flex: 1, color: theme.text, fontSize: 16, padding: 0 }}
        />
        <Pressable
          onPressIn={() => setHidden(false)}
          onPressOut={() => setHidden(true)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('auth.showPassword')}
          style={{ paddingLeft: Spacing.two }}
        >
          {hidden ? (
            <Eye size={20} color={theme.textSecondary} />
          ) : (
            <EyeOff size={20} color={theme.textSecondary} />
          )}
        </Pressable>
      </View>
    </>
  );
});
