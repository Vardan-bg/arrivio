import { useCallback, useEffect, useRef, useState } from 'react';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';
import { View, useWindowDimensions } from 'react-native';
import { OperationsDateNavigator } from '@/components/operations-date-navigator';
import { HeaderLeft } from '@/components/header-left';
import { OperationsRoom, type OperationsMode } from '@/components/operations-room';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/button';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getQueueById } from '@/lib/api/queues';
import { useOperationsRealtimeSignal } from '@/hooks/use-operations-realtime';
import { useOperationsClock } from '@/hooks/use-operations-clock';
import type { OperationsTimeline } from '@/lib/operations';

export default function QueueOperationsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const [model, setModel] = useState<OperationsTimeline | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [receivedAt, setReceivedAt] = useState(0);
  const request = useRef(0);
  const [mode, setMode] = useState<OperationsMode>('scene');
  const [selection, setSelection] = useState<{ queueId: string; date: string } | null>(null);
  const date = selection?.queueId === id ? selection.date : undefined;
  const [calendar, setCalendar] = useState<{
    queueId: string;
    date: string;
    today: string;
    latestDate?: string;
  } | null>(null);
  const refresh = useCallback(async () => {
    const revision = ++request.current;
    setLoading(true);
    try {
      const queue = await getQueueById(id);
      if (!queue?.organization_id) throw new Error('standalone');
      const result = await apiFetch<OperationsTimeline>(
        `/api/orgs/${queue.organization_id}/operations/timeline?queueId=${id}${date ? `&date=${date}` : ''}`,
      );
      if (revision === request.current) {
        setReceivedAt(performance.now());
        setModel(result);
        if (result.date && result.today)
          setCalendar({
            queueId: id,
            date: result.date,
            today: result.today,
            latestDate: result.latestDate,
          });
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
  }, [id, date]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      return () => {
        request.current++;
      };
    }, [refresh]),
  );
  const historical = !!(model?.date && model.today && model.date < model.today);
  useOperationsRealtimeSignal(historical ? undefined : model?.orgId, () => void refresh());
  const liveNow = useOperationsClock(
    historical ? undefined : model?.now,
    model?.dayEnd,
    receivedAt,
  );
  useEffect(() => {
    if (!model || (historical && (date || !model.nextDayAvailableAt))) return;
    const timer = setTimeout(
      () => void refresh(),
      Math.max(
        1000,
        new Date(historical ? model.nextDayAvailableAt! : model.dayEnd).getTime() -
          new Date(model.serverNow ?? model.now).getTime() +
          1000,
      ),
    );
    return () => clearTimeout(timer);
  }, [model, refresh, historical, date]);
  return (
    <SafeAreaView edges={['left', 'right', 'bottom']} style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: t('operations.room.title'),
          headerTitleAlign: 'center',
          headerLeft:
            width >= 760
              ? () => (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <HeaderLeft />
                    <ThemedText type="smallBold">{t('operations.room.title')}</ThemedText>
                  </View>
                )
              : undefined,
          headerTitle: () => (
            <View
              testID="operations-header"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}
            >
              {calendar?.queueId === id && (
                <View style={{ width: Math.min(240, width - 152) }}>
                  <OperationsDateNavigator
                    compact={width < 480}
                    date={date ?? calendar.date}
                    today={calendar.latestDate ?? calendar.today}
                    onChange={(value) => {
                      request.current++;
                      setModel(null);
                      setSelection(
                        value === (calendar.latestDate ?? calendar.today)
                          ? null
                          : { queueId: id, date: value },
                      );
                    }}
                  />
                </View>
              )}
            </View>
          ),
        }}
      />
      {model ? (
        <OperationsRoom
          key={`${id}:${model.dayStart}`}
          model={model}
          queueId={id}
          onRefresh={() => void refresh()}
          refreshing={loading}
          liveNow={liveNow}
          initialMode={mode}
          onModeChange={setMode}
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
