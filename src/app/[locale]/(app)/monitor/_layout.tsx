import { lhref } from '@/lib/i18n/href';
import { Redirect, Stack, usePathname } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useAuth } from '@/contexts/auth';

export default function MonitorLayout() {
  const { activeView, user, isLoading, monitorQueueId } = useAuth();
  const pathname = usePathname();

  if (isLoading) {
    return (
      <ThemedView style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ThemedText>...</ThemedText>
      </ThemedView>
    );
  }

  if (!user) {
    const parts = pathname.split('/');
    const queueId = parts[2];
    if (queueId) return <Redirect href={`${lhref('/')}monitor/${queueId}/sign-in` as any} />;
    return <Redirect href={lhref('/sign-in') as any} />;
  }

  const queueId = pathname.split('/')[2];
  const isMonitor =
    activeView === 'monitor' && !!queueId && monitorQueueId === queueId;

  if (!isMonitor) {
    return <Redirect href={lhref('/') as any} />;
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="[id]/sign-out" />
      <Stack.Screen name="[id]/index" />
      <Stack.Screen name="[id]/queue-monitor" />
    </Stack>
  );
}
