import { Redirect, Stack, useLocalSearchParams } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useAuth } from '@/contexts/auth';

export default function MonitorLayout() {
  const { activeView, user, isLoading } = useAuth();
  const { id } = useLocalSearchParams<{ id: string }>();

  if (isLoading) {
    return (
      <ThemedView style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ThemedText>...</ThemedText>
      </ThemedView>
    );
  }

  if (!user) return <Redirect href={'/(auth)/sign-in' as any} />;

  const isMonitor = activeView === 'monitor' ||
    user.user_metadata?.app_role === 'monitor' ||
    !!(user.email?.startsWith('qm-') && user.email?.endsWith('@arrivio.app'));

  if (!isMonitor) {
    return <Redirect href={'/(app)/user' as any} />;
  }

  return (
    <Stack>
      <Stack.Screen name="[id]/index" options={{ title: 'Monitor Console' }} />
    </Stack>
  );
}
