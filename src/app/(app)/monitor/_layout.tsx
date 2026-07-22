import { Redirect, Stack, usePathname } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useAuth } from '@/contexts/auth';

export default function MonitorLayout() {
  const { activeView, user, isLoading } = useAuth();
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
    if (queueId) return <Redirect href={`/(auth)/monitor/${queueId}/sign-in` as any} />;
    return <Redirect href={'/(auth)/sign-in' as any} />;
  }

  const isMonitor = activeView === 'monitor' ||
    user.user_metadata?.app_role === 'monitor' ||
    !!(user.email?.startsWith('qm-') && user.email?.endsWith('@arrivio.app'));

  if (!isMonitor) {
    return <Redirect href={'/(app)/user' as any} />;
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="[id]/sign-out" />
      <Stack.Screen name="[id]/index" />
      <Stack.Screen name="[id]/queue-monitor" />
    </Stack>
  );
}
