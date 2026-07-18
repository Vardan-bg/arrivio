import { Redirect, Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { HeaderRight } from '@/components/header-right';
import { useAuth } from '@/contexts/auth';
import { useTheme } from '@/hooks/use-theme';

export default function AppLayout() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <ThemedView style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ThemedText>{t('common.loading')}</ThemedText>
      </ThemedView>
    );
  }

  if (!user) {
    return <Redirect href={'/(auth)/sign-in' as any} />;
  }

  return (
    <Stack screenOptions={{ headerRight: () => <HeaderRight />, headerStyle: { backgroundColor: theme.background }, headerTintColor: theme.text, headerShadowVisible: false }}>
      <Stack.Screen name="index" options={{ title: t('common.appName'), headerShown: false }} />
      <Stack.Screen name="create-org" options={{ title: t('org.create'), headerBackTitle: t('common.back') }} />
      <Stack.Screen name="queues/create" options={{ title: t('queue.create'), headerBackTitle: t('common.back') }} />
      <Stack.Screen name="organizations/[id]" options={{ title: t('org.detail'), headerBackTitle: t('common.back') }} />
      <Stack.Screen name="owner" options={{ title: t('role.owner'), headerShown: false }} />
      <Stack.Screen name="user" options={{ title: t('role.user'), headerShown: false }} />
      <Stack.Screen name="operator" options={{ title: t('role.operator'), headerShown: false }} />
      <Stack.Screen name="invitations" options={{ title: t('queue.manage.pendingInvites'), headerBackTitle: t('common.back') }} />
      <Stack.Screen name="operator/queues/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="owner/queues/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="user/queues/[id]" options={{ headerShown: false }} />
    </Stack>
  );
}
