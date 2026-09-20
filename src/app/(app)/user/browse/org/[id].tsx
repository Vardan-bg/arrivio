import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { getOrgActiveQueues } from '@/lib/api/browse';
import type { Tables } from '@/types/database';

type QueueWithCount = Tables<'queues'> & { waitingCount: number };

export default function OrgQueuesScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id, category } = useLocalSearchParams<{ id: string; category?: string }>();

  const [queues, setQueues] = useState<QueueWithCount[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      setLoading(true);
      getOrgActiveQueues(id, category).then((data) => {
        setQueues(data);
        setLoading(false);
      });
    }, [id, category])
  );

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: t('browse.queuesTitle'), headerBackTitle: t('common.back') }} />
      {loading ? (
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      ) : (
        <FlatList
          data={queues}
          keyExtractor={(q) => q.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<ThemedView style={styles.center}><ThemedText>{t('browse.noQueues')}</ThemedText></ThemedView>}
          renderItem={({ item }) => (
            <Pressable onPress={() => router.push(`/(app)/user/queues/${item.id}` as any)}>
              <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                <ThemedText type="subtitle">{item.name}</ThemedText>
                {item.description && <ThemedText type="small">{item.description}</ThemedText>}
                <ThemedView style={styles.metaRow}>
                  <ThemedText type="small">{t(`queue.modeName.${item.mode}`)}</ThemedText>
                  <ThemedText type="small">
                    {t('browse.waiting', { count: item.waitingCount })}
                  </ThemedText>
                </ThemedView>
              </ThemedView>
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  list: { padding: Spacing.four, gap: Spacing.three },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one, borderWidth: 1 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
