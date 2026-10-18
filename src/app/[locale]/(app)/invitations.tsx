import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Stack, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { RefreshableFlatList } from '@/components/refreshable';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useRefresh } from '@/hooks/use-refresh';
import {
  getMyPendingInvitations,
  redeemInvitation,
  type PendingInvitation,
} from '@/lib/api/invitations';

export default function InvitationsPage() {
  const { t } = useTranslation();
  const theme = useTheme();
  const [invitations, setInvitations] = useState<PendingInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [redeeming, setRedeeming] = useState<string | null>(null);

  const load = useCallback(
    () =>
      getMyPendingInvitations()
        .then((data) => setInvitations(data))
        .finally(() => setLoading(false)),
    [],
  );

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load();
    }, [load]),
  );

  const { refreshing, onRefresh } = useRefresh(load);

  async function handleAccept(inv: PendingInvitation) {
    setRedeeming(inv.id);
    const result = await redeemInvitation(inv.token);
    setRedeeming(null);
    if (result === 'ok') {
      setInvitations((prev) => prev.filter((i) => i.id !== inv.id));
      Alert.alert(t('common.success'));
    } else {
      Alert.alert(t('common.error'), '');
    }
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.backgroundElement }]} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: t('queue.manage.pendingInvites'), headerBackTitle: t('common.back') }} />
      <RefreshableFlatList
        data={invitations}
        keyExtractor={(i) => i.id}
        contentContainerStyle={styles.list}
        refreshing={refreshing}
        onRefresh={onRefresh}
        ListEmptyComponent={
          <ThemedView style={styles.center}>
            <ThemedText>{loading ? t('common.loading') : t('home.noQueues')}</ThemedText>
          </ThemedView>
        }
        renderItem={({ item }) => (
          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="subtitle">{item.queue_name}</ThemedText>
            <ThemedText>{item.org_name}</ThemedText>
            <ThemedText type="small">
              {t('queue.manage.inviteBtn')} {item.invited_by_name}
            </ThemedText>
            <Pressable
              style={[styles.acceptBtn, redeeming === item.id && { opacity: 0.5 }]}
              onPress={() => handleAccept(item)}
              disabled={redeeming === item.id}
            >
              <ThemedText style={styles.btnText}>{t('common.accept')}</ThemedText>
            </Pressable>
          </ThemedView>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  list: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one },
  acceptBtn: {
    backgroundColor: '#4a7c59',
    padding: Spacing.two,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: Spacing.one,
  },
  btnText: { color: '#fff', fontWeight: '600' },
});
