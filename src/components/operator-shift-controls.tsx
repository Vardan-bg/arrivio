import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Play, Pause, Square, RefreshCw } from '@/components/icons';
import { apiFetch, ApiError } from '@/lib/api-client';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';

type OtherShift = {
  id: string;
  scope: 'orgs' | 'queues';
  scopeId: string;
  serving: boolean;
  stale?: boolean;
};
type ShiftState = { shift: Shift | null; otherShift?: OtherShift | null };
type Shift = { id: string; available: boolean; serving?: boolean };

export function OperatorShiftControls({
  queueId,
  refreshKey,
  onAvailabilityChange,
}: {
  queueId: string;
  refreshKey?: unknown;
  onAvailabilityChange?: (available: boolean) => void;
}) {
  const { t } = useTranslation();
  const [shift, setShift] = useState<Shift | null>(null);
  const [otherShift, setOtherShift] = useState<OtherShift | null>(null);
  const [busy, setBusy] = useState(true);
  const [known, setKnown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const path = `/api/queues/${queueId}/operations/shift`;
  const load = useCallback(async () => {
    const data = await apiFetch<ShiftState>(path);
    setShift(data.shift);
    setOtherShift(data.otherShift ?? null);
    setKnown(true);
  }, [path]);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      setBusy(true);
      setKnown(false);
      setError(null);
      void apiFetch<ShiftState>(path)
        .then((data) => {
          if (active) {
            setShift(data.shift);
            setOtherShift(data.otherShift ?? null);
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
  useEffect(() => {
    onAvailabilityChange?.(known && !busy && !!shift?.available);
  }, [known, busy, shift, onAvailabilityChange]);
  async function endPrevious() {
    if (!otherShift) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/${otherShift.scope}/${otherShift.scopeId}/operations/shift`, {
        method: 'POST',
        body: { action: 'end' },
      });
      await load();
    } catch (error) {
      setError(
        error instanceof ApiError && error.code === 'operator_serving' ? 'serving' : 'failed',
      );
      await load().catch(() => setKnown(false));
    } finally {
      setBusy(false);
    }
  }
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
      {otherShift?.stale ? (
        <ThemedText>
          {t(otherShift.serving ? 'operations.shift.serving' : 'operations.shift.stale')}
        </ThemedText>
      ) : null}
      {known && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {otherShift && !otherShift.stale ? (
            <>
              <ThemedText>{t('operations.shift.otherScope')}</ThemedText>
              {otherShift.serving ? <ThemedText>{t('operations.shift.serving')}</ThemedText> : null}
              <Button
                title={t('operations.shift.endPrevious')}
                disabled={busy || otherShift.serving}
                onPress={() => void endPrevious()}
              />
            </>
          ) : !shift ? (
            <Button
              title={t('operations.shift.start')}
              icon={Play}
              disabled={busy || otherShift?.serving}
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
