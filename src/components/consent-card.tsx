import type { PropsWithChildren } from 'react';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** Shared visual contract for first-visit cookie and location prompts. */
export function ConsentCard({ children, testID }: PropsWithChildren<{ testID: string }>) {
  const theme = useTheme();
  return (
    <ThemedView
      testID={testID}
      style={{
        width: '100%',
        maxWidth: 560,
        padding: Spacing.three,
        gap: Spacing.two,
        borderWidth: 1,
        borderRadius: 12,
        borderColor: theme.border,
      }}
    >
      {children}
    </ThemedView>
  );
}
