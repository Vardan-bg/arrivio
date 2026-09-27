import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, Stack, useFocusEffect } from 'expo-router';

import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { getPendingOrganizations, reviewOrganization } from '@/lib/api/organizations';
import { formatDateTime } from '@/lib/datetime';
import type { Tables } from '@/types/database';

type Organization = Tables<'organizations'>;

export default function AdminOrgsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { profile, user, isLoading } = useAuth();
  const [orgs, setOrgs] = useState<(Organization & { owner_email: string })[]>([]);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const data = await getPendingOrganizations();
    setOrgs(data);
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!profile?.is_admin) return;
      load()
        .catch(() => {})
        .finally(() => setLoading(false));
    }, [profile, load]),
  );

  async function review(id: string, status: 'confirmed' | 'rejected') {
    setBusy(id);
    try {
      await reviewOrganization(id, status, notes[id]?.trim() || undefined);
      await load();
    } catch {
      // leave the row for a retry
    }
    setBusy(null);
  }

  if (isLoading) return null;
  if (!user) return <Redirect href={'/(auth)/sign-in' as any} />;
  if (!profile?.is_admin) return <Redirect href={'/(app)/user' as any} />;

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: t('admin.title'), headerBackTitle: t('common.back') }} />
      <FlatList
        data={orgs}
        keyExtractor={(i) => i.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <View style={styles.center}>
            <ThemedText>{loading ? t('common.loading') : t('admin.noPending')}</ThemedText>
          </View>
        }
        renderItem={({ item }) => (
          <ThemedView style={[styles.card, { borderColor: theme.border }]}>
            <ThemedText style={styles.orgName}>{item.name}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {item.owner_email}
            </ThemedText>
            {item.description && <ThemedText type="small">{item.description}</ThemedText>}
            {item.address && (
              <ThemedText type="small" themeColor="textSecondary">
                {item.address}
              </ThemedText>
            )}
            {item.submitted_at && (
              <ThemedText type="small" themeColor="textSecondary">
                {t('admin.submittedAt', { date: formatDateTime(item.submitted_at) })}
              </ThemedText>
            )}
            <ThemedInput
              value={notes[item.id] ?? ''}
              onChangeText={(v) => setNotes((prev) => ({ ...prev, [item.id]: v }))}
              placeholder={t('admin.notePlaceholder')}
            />
            <View style={styles.actions}>
              <Button
                title={t('admin.confirm')}
                onPress={() => review(item.id, 'confirmed')}
                disabled={busy === item.id}
              />
              <Button
                title={t('admin.reject')}
                variant="danger"
                onPress={() => review(item.id, 'rejected')}
                disabled={busy === item.id}
              />
            </View>
          </ThemedView>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { justifyContent: 'center', alignItems: 'center', padding: Spacing.four },
  list: {
    padding: Spacing.four,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  card: { padding: Spacing.three, borderRadius: Spacing.three, borderWidth: 1, gap: Spacing.two },
  orgName: { fontSize: 18, fontWeight: '700', lineHeight: 24 },
  actions: { flexDirection: 'row', gap: Spacing.two },
});
