import { TextInput, type TextInputProps } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function ThemedInput(props: TextInputProps) {
  const theme = useTheme();

  return (
    <TextInput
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
  );
}
