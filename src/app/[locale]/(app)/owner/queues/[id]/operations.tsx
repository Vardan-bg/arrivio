import { useCallback, useEffect, useRef, useState } from 'react';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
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
  const { id, date } = useLocalSearchParams<{ id: string; date?: string }>();
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const { width } = useWindowDimensions();
  const [model, setModel] = useState<OperationsTimeline | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [receivedAt, setReceivedAt] = useState(0);
  const request = useRef(0);
  const [mode, setMode] = useState<OperationsMode>('scene');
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
        `/api/orgs/${queue.organization_id}/operations/timeline?queueId=${id}&locale=${encodeURIComponent(i18n.language)}${date ? `&date=${encodeURIComponent(date)}` : ''}`,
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
              : e instanceof ApiError && e.code === 'queue_not_supported'
                ? 'notSupported'
                : e instanceof Error && e.message === 'standalone'
                  ? 'standalone'
                  : 'loadFailed',
        );
      }
    } finally {
      if (revision === request.current) setLoading(false);
    }
  }, [id, date, i18n.language]);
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
                      // The latest day is the server default: keeping it out of
                      // the URL stops a stale bookmark from pinning the room to
                      // a past day after a day rollover.
                      router.setParams({
                        date: value === (calendar.latestDate ?? calendar.today) ? undefined : value,
                      });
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
          allowApply
        />
      ) : (
        <View style={{ padding: 24, gap: 12 }}>
          <ThemedText>{t(error ? `operations.room.${error}` : 'common.loading')}</ThemedText>
          {error && (
            <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
              <Button title={t('common.retry')} onPress={() => void refresh()} loading={loading} />
              {date && (
                <Button
                  title={t('operations.room.backToToday')}
                  variant="secondary"
                  onPress={() => {
                    request.current++;
                    setModel(null);
                    setError(null);
                    router.setParams({ date: undefined });
                  }}
                />
              )}
            </View>
          )}
        </View>
      )}
    </SafeAreaView>
  );
}
