import { lhref } from '@/lib/i18n/href';
import { Redirect, Stack, useGlobalSearchParams } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useAuth } from '@/contexts/auth';

export default function MonitorLayout() {
  const { activeView, user, isLoading, monitorQueueId } = useAuth();
  // The pathname carries the `[locale]` segment (`/en/monitor/<id>`), so index
  // parsing is wrong; the child `[id]` is reachable via the global params.
  const { id } = useGlobalSearchParams<{ id?: string | string[] }>();
  const queueId = Array.isArray(id) ? id[0] : id;

  if (isLoading) {
    return (
      <ThemedView style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ThemedText>...</ThemedText>
      </ThemedView>
    );
  }

  if (!user) {
    if (queueId) return <Redirect href={lhref(`/monitor/${queueId}/sign-in`) as any} />;
    return <Redirect href={lhref('/sign-in') as any} />;
  }

  const isMonitor = activeView === 'monitor' && !!queueId && monitorQueueId === queueId;

  if (!isMonitor) {
    return <Redirect href={lhref('/') as any} />;
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="[id]/sign-out" />
      <Stack.Screen name="[id]/index" />
      <Stack.Screen name="[id]/printer" />
      <Stack.Screen name="[id]/queue-monitor" />
    </Stack>
  );
}
