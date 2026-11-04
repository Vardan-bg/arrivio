import type { PropsWithChildren } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
export function LaunchLayout({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title }} />
      <ScrollView
        contentContainerStyle={{ padding: Spacing.four, gap: Spacing.three, ...contentColumn() }}
        keyboardShouldPersistTaps="handled"
      >
        <ThemedText type="title">{title}</ThemedText>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}
export function LaunchCard({ title, children }: PropsWithChildren<{ title: string }>) {
  const theme = useTheme();
  return (
    <ThemedView
      style={{
        borderWidth: 1,
        borderColor: theme.border,
        borderRadius: 12,
        padding: Spacing.three,
        gap: Spacing.two,
      }}
    >
      <ThemedText type="subtitle">{title}</ThemedText>
      {children}
    </ThemedView>
  );
}
export function LaunchActions({ children }: PropsWithChildren) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>{children}</View>
  );
}
