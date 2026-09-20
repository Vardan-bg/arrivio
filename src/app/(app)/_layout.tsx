import { Redirect, Stack, usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { HeaderRight } from '@/components/header-right';
import { HeaderLeft } from '@/components/header-left';
import { useAuth } from '@/contexts/auth';

export default function AppLayout() {
  const { t } = useTranslation();
  const pathname = usePathname();
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <ThemedView style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ThemedText>{t('common.loading')}</ThemedText>
      </ThemedView>
    );
  }

  if (!user) {
    if (pathname.startsWith('/monitor/')) {
      const parts = pathname.split('/');
      const queueId = parts[2];
      if (queueId) return <Redirect href={`/(auth)/monitor/${queueId}/sign-in` as any} />;
    }
    return <Redirect href={'/(auth)/sign-in' as any} />;
  }

  return (
    <Stack screenOptions={{ headerRight: () => <HeaderRight />, headerLeft: () => <HeaderLeft /> }}>
      <Stack.Screen name="index" options={{ title: t('common.appName'), headerShown: false }} />
      <Stack.Screen name="create-org" options={{ title: t('org.create'), headerBackTitle: t('common.back') }} />
      <Stack.Screen name="queues/create" options={{ title: t('queue.create'), headerBackTitle: t('common.back') }} />
      <Stack.Screen name="organizations/[id]" options={{ title: t('org.detail'), headerBackTitle: t('common.back') }} />
      <Stack.Screen name="owner" options={{ headerShown: false }} />
      <Stack.Screen name="user" options={{ title: t('role.user') }} />
      <Stack.Screen name="operator" options={{ headerShown: false }} />
      <Stack.Screen name="monitor" options={{ headerShown: false }} />
      <Stack.Screen name="invitations" options={{ title: t('queue.manage.pendingInvites'), headerBackTitle: t('common.back') }} />
      <Stack.Screen name="admin/orgs" options={{ title: t('admin.title'), headerBackTitle: t('common.back') }} />
      <Stack.Screen name="account/subscription" options={{ title: t('account.subscription'), headerBackTitle: t('common.back') }} />
      <Stack.Screen name="user/browse/[category]" options={{ title: '', headerBackTitle: t('common.back') }} />
      <Stack.Screen name="user/browse/org/[id]" options={{ title: t('browse.queuesTitle'), headerBackTitle: t('common.back') }} />
      <Stack.Screen name="user/queues/[id]" options={{ title: '', headerBackTitle: t('common.back') }} />
      <Stack.Screen name="user/queues/[id]/book" options={{ title: t('book.title'), headerBackTitle: t('common.back') }} />
      <Stack.Screen name="payment/callback" options={{ title: t('payment.title'), headerBackTitle: t('common.back') }} />
    </Stack>
  );
}
