import { useCallback, useState } from 'react';
import { Redirect, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ScrollView } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/button';
import { MonitorThemeSetting } from '@/components/monitor-theme-setting';
import { PrinterAssistant } from '@/components/printer-assistant';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { getQueueById, saveMonitorTheme, type MonitorTheme, type Queue } from '@/lib/api/queues';
import { getQueueModeConfig } from '@/lib/queue-modes';
import { lhref } from '@/lib/i18n/href';
import { Spacing, contentColumn } from '@/constants/theme';

/** Protected by MonitorLayout; accessible only while the queue enables printing. */
export default function MonitorPrinterScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const [queue, setQueue] = useState<Queue | null>(null);
  const [monitorTheme, setMonitorTheme] = useState<MonitorTheme>('auto');
  const [themeError, setThemeError] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const load = useCallback(async () => {
    setState('loading');
    try {
      const value = await getQueueById(id);
      setQueue(value);
      setMonitorTheme(
        ((value as { monitor_theme?: string } | null)?.monitor_theme as MonitorTheme) ?? 'auto',
      );
      setState('ready');
    } catch {
      setState('error');
    }
  }, [id]);

  async function changeTheme(next: MonitorTheme) {
    const previous = monitorTheme;
    setMonitorTheme(next);
    setThemeError(false);
    try {
      await saveMonitorTheme(id, next);
    } catch {
      setMonitorTheme(previous);
      setThemeError(true);
    }
  }
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  if (state === 'ready' && !queue?.monitor_auto_print)
    return <Redirect href={lhref(`/monitor/${id}`) as any} />;
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Stack.Screen options={{ title: t('queue.printing.setupTitle') }} />
      <ScrollView
        contentContainerStyle={{ padding: Spacing.four, gap: Spacing.three, ...contentColumn() }}
      >
        <ThemedText type="title">{t('queue.printing.setupTitle')}</ThemedText>
        {state === 'loading' && <ThemedText>{t('common.loading')}</ThemedText>}
        {state === 'error' && (
          <ThemedView>
            <ThemedText accessibilityRole="alert">{t('queue.printing.loadError')}</ThemedText>
            <Button title={t('common.retry')} onPress={load} />
          </ThemedView>
        )}
        {state === 'ready' && queue && (
          <>
            <ThemedText>{queue.name}</ThemedText>
            <MonitorThemeSetting value={monitorTheme} onChange={changeTheme} />
            {themeError && (
              <ThemedText accessibilityRole="alert" style={{ color: 'red' }}>
                {t('queue.monitorThemeError')}
              </ThemedText>
            )}
            <PrinterAssistant
              legacy
              queueId={id}
              queueName={queue.name ?? ''}
              badges={getQueueModeConfig(queue.mode).occurrences}
            />
          </>
        )}
        <ThemedText type="small" themeColor="textSecondary">
          {t('queue.printing.setupCloseHint')}
        </ThemedText>
      </ScrollView>
    </SafeAreaView>
  );
}
