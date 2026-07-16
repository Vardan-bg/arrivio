import { Redirect, Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useAuth } from '@/contexts/auth';

export default function AppLayout() {
  const { t } = useTranslation();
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
    <Stack>
      <Stack.Screen name="index" options={{ title: t('common.appName'), headerShown: false }} />
      <Stack.Screen name="create-org" options={{ title: t('org.create'), headerBackTitle: t('common.back') }} />
    </Stack>
  );
}
