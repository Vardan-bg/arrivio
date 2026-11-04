import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router } from 'expo-router';

import { Button } from '@/components/button';
import { OwnerQueueSections } from '@/components/owner-queues';
import { RefreshableScrollView } from '@/components/refreshable';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useBottomTabsContentInset } from '@/hooks/use-bottom-tabs-content-inset';
import { useOwnerQueues } from '@/hooks/use-owner-queues';
import { lhref } from '@/lib/i18n/href';
import { RequireRole } from '@/lib/guards';

/** Queue list behind the owner "Queues" tab. */
export default function OwnerQueuesScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const bottomInset = useBottomTabsContentInset();
  const { org, queues, counts, operatorQueueIds, loading, refreshing, refresh } = useOwnerQueues();

  const openQueue = useCallback((id: string) => {
    router.push(`${lhref('')}/owner/queues/${id}` as any);
  }, []);

  return (
    <RequireRole role="owner">
      <SafeAreaView style={styles.container} edges={['left', 'right']}>
        <Stack.Screen options={{ title: t('nav.queues'), headerBackTitle: t('common.back') }} />
        <RefreshableScrollView
          contentContainerStyle={[
            styles.list,
            bottomInset > 0 && { paddingBottom: Spacing.four + bottomInset },
          ]}
          refreshing={refreshing}
          onRefresh={refresh}
        >
          <View style={styles.head}>
            <Button
              title={t('queue.create')}
              onPress={() => router.push(`${lhref('')}/queues/create` as any)}
            />
          </View>

          {loading ? (
            <ThemedText>{t('common.loading')}</ThemedText>
          ) : queues.length === 0 ? (
            <ThemedView style={[styles.emptyCard, { borderColor: theme.border }]}>
              <ThemedText>{t('home.noQueues')}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t('home.noQueuesDesc')}
              </ThemedText>
              <Button
                title={t('launch.how')}
                variant="secondary"
                onPress={() => router.push(lhref('/how-it-works') as never)}
              />
              <Button
                title={t('queue.create')}
                onPress={() => router.push(`${lhref('')}/queues/create` as any)}
              />
            </ThemedView>
          ) : (
            <OwnerQueueSections
              org={org}
              queues={queues}
              counts={counts}
              operatorQueueIds={operatorQueueIds}
              onOpenQueue={openQueue}
            />
          )}
        </RefreshableScrollView>
      </SafeAreaView>
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  head: { flexDirection: 'row', justifyContent: 'flex-end' },
  emptyCard: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
    gap: Spacing.two,
    alignItems: 'flex-start',
  },
});
