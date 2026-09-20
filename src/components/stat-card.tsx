import { StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function StatCard({ value, label, sub }: { value: number; label: string; sub?: string }) {
  const theme = useTheme();
  return (
    <ThemedView style={[styles.card, { borderColor: theme.border }]}>
      <ThemedText style={styles.value}>{value}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">{label}</ThemedText>
      {sub ? <ThemedText type="small" themeColor="textSecondary">{sub}</ThemedText> : null}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  card: { flexGrow: 1, flexBasis: 130, padding: Spacing.three, borderRadius: Spacing.three, borderWidth: 1, gap: Spacing.half },
  value: { fontSize: 26, fontWeight: '700', lineHeight: 30 },
});
