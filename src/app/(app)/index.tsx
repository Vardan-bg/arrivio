import { Redirect } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useAuth } from '@/contexts/auth';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export default function AppIndex() {
  const { activeView, isLoading, monitorQueueId, profile, user } = useAuth();
  const [fallbackQueueId, setFallbackQueueId] = useState<string | null>(null);

  useEffect(() => {
    if (user?.email?.endsWith('@arrivio.app')) {
      supabase.from('queue_monitors').select('queue_id').eq('email', user.email).maybeSingle().then((r) => {
        if (r.data) setFallbackQueueId(r.data.queue_id);
      });
    }
  }, [user?.email]);

  if (isLoading) {
    return (
      <ThemedView style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ThemedText>...</ThemedText>
      </ThemedView>
    );
  }

  const qid = monitorQueueId ?? user?.user_metadata?.queue_id ?? fallbackQueueId;
  if (activeView === 'monitor' && qid) {
    return <Redirect href={`/(app)/monitor/${qid}` as any} />;
  }

  const isMonitor = user?.email?.startsWith('qm-') && user?.email?.endsWith('@arrivio.app');
  if (isMonitor && qid) {
    return <Redirect href={`/(app)/monitor/${qid}` as any} />;
  }

  const profileReady = !!profile && !!user && profile.id === user.id;

  if (!profileReady) {
    return (
      <ThemedView style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ThemedText>...</ThemedText>
      </ThemedView>
    );
  }

  return <Redirect href={`/(app)/${activeView}` as any} />;
}
