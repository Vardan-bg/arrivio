import { LoadingIndicator } from '@/components/loading-indicator';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { getLatestEntityJob, waitForAiJob } from '@/lib/api/ai';

type Status = 'idle' | 'generating' | 'done' | 'failed';

/**
 * Inline translation status banner for an org/queue page. On mount it asks for
 * the newest entity-translation job, so the banner reappears after a refresh
 * while the job is still queued/running; it polls the job, reports the outcome
 * and hides itself. Purely informational — nothing blocks the page.
 */
export function EntityTranslationsStatus({ entity, id }: { entity: 'org' | 'queue'; id: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [status, setStatus] = useState<Status>('idle');
  const [count, setCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const hideLater = (delay: number) => {
      timers.push(
        setTimeout(() => {
          if (!cancelled) setStatus('idle');
        }, delay),
      );
    };

    void (async () => {
      let job;
      try {
        job = await getLatestEntityJob(entity, id);
      } catch {
        return; // no permission / offline: stay silent
      }
      if (cancelled || !job || (job.status !== 'queued' && job.status !== 'running')) return;

      setCount(job.locales);
      setStatus('generating');
      try {
        // `stopped` ends the poll on unmount: a page visit must not leave a
        // request loop running (visits used to stack polls on the same job).
        // Entity jobs are small rows and were never the egress problem: keep
        // the snappy 2.5 s poll (the 10 s default exists for fat locale jobs).
        const done = await waitForAiJob(job.id, {
          intervalMs: 2500,
          stopped: () => cancelled,
        });
        if (cancelled) return;
        const applied = (done.result as { applied?: unknown } | null)?.applied;
        if (Array.isArray(applied)) setCount(applied.length);
        setStatus('done');
        hideLater(6000);
      } catch {
        if (cancelled) return;
        setStatus('failed');
        hideLater(8000);
      }
    })();

    return () => {
      cancelled = true;
      for (const timer of timers) clearTimeout(timer);
    };
  }, [entity, id]);

  if (status === 'idle') return null;

  return (
    <ThemedView style={[styles.card, { borderColor: theme.border }]}>
      <View style={styles.row}>
        {status === 'generating' ? <LoadingIndicator color={theme.text} /> : null}
        <ThemedText style={styles.flex}>
          {status === 'generating'
            ? t('translations.generating', { count })
            : status === 'done'
              ? t('translations.generated', { count })
              : t('translations.generateFailed')}
        </ThemedText>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: Spacing.three },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  flex: { flexShrink: 1 },
});
