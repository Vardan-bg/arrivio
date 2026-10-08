import { forwardRef } from 'react';
import { TextInput, type TextInputProps } from 'react-native';

import { Spacing } from '@/constants/theme';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

interface ThemedInputProps extends TextInputProps {
  label?: string;
}

export const ThemedInput = forwardRef<TextInput, ThemedInputProps>(function ThemedInput(
  { label, ...props },
  ref,
) {
  const theme = useTheme();

  return (
    <>
      {label && (
        <ThemedText type="small" style={{ marginBottom: Spacing.half }}>
          {label}
        </ThemedText>
      )}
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
          props.style,
        ]}
      />
    </>
  );
});
