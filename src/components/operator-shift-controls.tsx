import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Play, Pause, Square, RefreshCw } from 'lucide-react-native';
import { apiFetch, ApiError } from '@/lib/api-client';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';

type Shift = { id: string; available: boolean; serving?: boolean };

export function OperatorShiftControls({
  queueId,
  refreshKey,
}: {
  queueId: string;
  refreshKey?: unknown;
}) {
  const { t } = useTranslation();
  const [shift, setShift] = useState<Shift | null>(null);
  const [busy, setBusy] = useState(true);
  const [known, setKnown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const path = `/api/queues/${queueId}/operations/shift`;
  const load = useCallback(async () => {
    const data = await apiFetch<{ shift: Shift | null }>(path);
    setShift(data.shift);
    setKnown(true);
  }, [path]);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      setBusy(true);
      setKnown(false);
      setError(null);
      void apiFetch<{ shift: Shift | null }>(path)
        .then((data) => {
          if (active) {
            setShift(data.shift);
            setKnown(true);
          }
        })
        .catch(() => {
          if (active) setError('failed');
        })
        .finally(() => {
          if (active) setBusy(false);
        });
      return () => {
        active = false;
      };
      // Ticket changes invalidate the server's serving/available state.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [path, refreshKey]),
  );
  async function change(action: 'start' | 'pause' | 'resume' | 'end') {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(path, { method: 'POST', body: { action } });
      await load();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      setError(
        code === 'operator_serving'
          ? 'serving'
          : code === 'shift_other_organization'
            ? 'otherScope'
            : 'failed',
      );
      // Another device may have changed this shift; reconcile after conflicts.
      await load().catch(() => setKnown(false));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: 8 }}>
      <ThemedText>
        {t(
          `operations.shift.${!known ? 'unknown' : !shift ? 'off' : shift.serving ? 'busy' : shift.available ? 'available' : 'paused'}`,
        )}
      </ThemedText>
      {error && <ThemedText accessibilityRole="alert">{t(`operations.shift.${error}`)}</ThemedText>}
      {!known && !busy && (
        <Button
          title={t('common.retry')}
          icon={RefreshCw}
          onPress={() => {
            setBusy(true);
            void load()
              .then(() => setError(null))
              .catch(() => setError('failed'))
              .finally(() => setBusy(false));
          }}
        />
      )}
      {known && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {!shift ? (
            <Button
              title={t('operations.shift.start')}
              icon={Play}
              disabled={busy}
              onPress={() => void change('start')}
            />
          ) : (
            <>
              <Button
                title={t(`operations.shift.${shift.available ? 'pause' : 'resume'}`)}
                icon={shift.available ? Pause : Play}
                disabled={busy}
                onPress={() => void change(shift.available ? 'pause' : 'resume')}
              />
              <Button
                title={t('operations.shift.end')}
                icon={Square}
                disabled={busy}
                onPress={() => void change('end')}
              />
            </>
          )}
        </View>
      )}
    </View>
  );
}
