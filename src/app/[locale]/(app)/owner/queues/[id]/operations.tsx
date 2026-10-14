import { useCallback, useEffect, useRef, useState } from 'react';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';
import { OperationsRoom } from '@/components/operations-room';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/button';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getQueueById } from '@/lib/api/queues';
import { useQueueRealtimeSignal } from '@/hooks/use-queue-realtime';
import type { OperationsTimeline } from '@/lib/operations';

export default function QueueOperationsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const [model, setModel] = useState<OperationsTimeline | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const revision = ++request.current;
    setLoading(true);
    try {
      const queue = await getQueueById(id);
      if (!queue?.organization_id) throw new Error('standalone');
      const result = await apiFetch<OperationsTimeline>(
        `/api/orgs/${queue.organization_id}/operations/timeline?queueId=${id}`,
      );
      if (revision === request.current) {
        setModel(result);
        setError(null);
      }
    } catch (e) {
      if (revision === request.current) {
        setModel(null);
        setError(
          e instanceof ApiError && e.status === 402
            ? 'premiumRequired'
            : e instanceof ApiError && e.status === 403
              ? 'forbidden'
              : e instanceof Error && e.message === 'standalone'
                ? 'standalone'
                : 'loadFailed',
        );
      }
    } finally {
      if (revision === request.current) setLoading(false);
    }
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      return () => {
        request.current++;
      };
    }, [refresh]),
  );
  useQueueRealtimeSignal(id, () => void refresh());
  useEffect(() => {
    if (!model) return;
    const timer = setTimeout(
      () => void refresh(),
      Math.max(1000, new Date(model.dayEnd).getTime() - new Date(model.now).getTime() + 1000),
    );
    return () => clearTimeout(timer);
  }, [model, refresh]);
  return (
    <SafeAreaView edges={['left', 'right', 'bottom']} style={{ flex: 1 }}>
      <Stack.Screen options={{ title: t('operations.room.title') }} />
      {model ? (
        <OperationsRoom
          model={model}
          queueId={id}
          onRefresh={() => void refresh()}
          refreshing={loading}
        />
      ) : (
        <>
          <ThemedText style={{ padding: 24 }}>
            {t(error ? `operations.room.${error}` : 'common.loading')}
          </ThemedText>
          {error && (
            <Button title={t('common.retry')} onPress={() => void refresh()} loading={loading} />
          )}
        </>
      )}
    </SafeAreaView>
  );
}
