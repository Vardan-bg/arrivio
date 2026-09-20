import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { getQueueForecast, type QueueForecast } from '@/lib/api/forecast';

/**
 * Queue drift estimate for a scheduled booking.
 *
 * There is no walk-in mode, so "best time to come" does not apply: the customer
 * already holds a fixed slot and must not be nudged toward another time. What is
 * genuinely useful is how much the queue is expected to shift around their slot,
 * so they can size their arrival buffer. That is a subscriber perk; free users
 * see nothing here.
 */
export function QueueForecastCard({ queueId }: { queueId: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [forecast, setForecast] = useState<QueueForecast | null>(null);

  useEffect(() => {
    let cancelled = false;
    getQueueForecast(queueId).then((f) => {
      if (!cancelled) setForecast(f);
    });
    return () => {
      cancelled = true;
    };
  }, [queueId]);

  // Nothing to say without enough history, or without the entitlement.
  if (!forecast || forecast.samples === 0 || !forecast.unlocked) return null;

  const drift = forecast.driftSeconds;
  if (drift == null) return null;
  const minutes = Math.max(Math.round(drift / 60), 1);

  return (
    <ThemedView style={[styles.card, { borderColor: theme.border }]}>
      <ThemedText type="small" themeColor="textSecondary">
        {t('forecast.drift', { minutes })}
      </ThemedText>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: Spacing.two,
    borderWidth: 1,
    borderRadius: Spacing.three,
  },
});
