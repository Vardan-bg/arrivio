import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Printer } from '@/components/icons';
import { Button } from './button';
import { ThemedText } from './themed-text';
import { PrinterPaperSettings } from './printer-paper-settings';
import { KioskLauncherDownloads } from './kiosk-launcher-downloads';
import { useTheme } from '@/hooks/use-theme';
import { Spacing } from '@/constants/theme';
import { canSelectPrinter, printReceipt, selectReceiptPrinter } from '@/lib/print-receipt';
import {
  DEFAULT_PRINTING,
  getQueuePrinting,
  saveQueuePrinting,
  receiptPaper,
  type QueuePrintingPreferences,
} from '@/lib/ticket-printing';

export function QueuePrintingOptions({
  queueId,
  value,
  onChange,
  queueName,
  disabled = false,
  badges = false,
  showLaunchers = true,
  deviceScope,
}: {
  queueId: string;
  value: QueuePrintingPreferences;
  onChange: (value: QueuePrintingPreferences) => Promise<void>;
  queueName: string;
  disabled?: boolean;
  badges?: boolean;
  showLaunchers?: boolean;
  deviceScope?: 'terminal' | 'display';
}) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const [paperDirty, setPaperDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch {
      setError(t('queue.printing.setupError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.body}>
      <ThemedText type="small" themeColor="textSecondary">
        {t('queue.printing.deviceHint')}
      </ThemedText>
      <View style={styles.row}>
        <Printer size={20} color={theme.textSecondary} />
        <View style={{ flex: 1 }}>
          <ThemedText type="smallBold">{t('queue.printing.printer')}</ThemedText>
          <ThemedText type="small">
            {canSelectPrinter && value.printer
              ? value.printer.name
              : t('queue.printing.systemPrinter')}
          </ThemedText>
        </View>
      </View>
      <PrinterPaperSettings
        key={JSON.stringify(receiptPaper({ kind: badges ? 'badge' : 'ticket' }, value))}
        value={receiptPaper({ kind: badges ? 'badge' : 'ticket' }, value)}
        badges={badges}
        disabled={disabled || busy}
        onDirtyChange={setPaperDirty}
        onSave={(paper) =>
          run(async () => {
            await onChange({ ...value, paper });
            setPaperDirty(false);
          })
        }
      />
      <View style={styles.actions}>
        {canSelectPrinter && (
          <Button
            title={t('queue.printing.selectPrinter')}
            variant="secondary"
            disabled={disabled || busy}
            onPress={() =>
              run(async () => {
                const printer = await selectReceiptPrinter();
                await onChange({ ...value, printer });
              })
            }
          />
        )}
        <Button
          title={t(canSelectPrinter ? 'queue.printing.test' : 'queue.printing.chooseAndTest')}
          variant="secondary"
          disabled={disabled || busy || paperDirty}
          onPress={() =>
            run(() =>
              printReceipt(
                {
                  queueName: queueName || t('queue.printing.sampleQueue'),
                  number: 'TEST',
                  issuedAt: new Date().toISOString(),
                  locale: i18n.language || 'en',
                  heading: t('queue.printing.testHeading'),
                  kind: badges ? 'badge' : 'ticket',
                  attendeeName:
                    value.badgeName === 'attendee' ? t('queue.printing.sampleName') : '',
                },
                value,
              ),
            )
          }
        />
        {canSelectPrinter && value.printer && (
          <Button
            title={t('queue.printing.reset')}
            variant="ghost"
            disabled={disabled || busy}
            onPress={() => run(() => onChange({ ...value, printer: null }))}
          />
        )}
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {t(canSelectPrinter ? 'queue.printing.iosHint' : 'queue.printing.dialogHint')}
      </ThemedText>
      {!canSelectPrinter && (
        <ThemedText type="small" themeColor="textSecondary">
          {t('queue.printing.silentHint')}
        </ThemedText>
      )}
      {badges && (
        <View style={styles.body}>
          <ThemedText type="smallBold">{t('queue.printing.badgeName')}</ThemedText>
          <View style={styles.actions}>
            {(['attendee', 'blank'] as const).map((option) => (
              <Button
                key={option}
                title={t(`queue.printing.nameOption.${option}`)}
                variant="secondary"
                accessibilityRole="radio"
                accessibilityState={{ checked: value.badgeName === option }}
                aria-checked={value.badgeName === option}
                style={value.badgeName === option ? { borderColor: theme.primary } : undefined}
                disabled={disabled || busy}
                onPress={() => run(() => onChange({ ...value, badgeName: option }))}
              />
            ))}
          </View>
        </View>
      )}
      {error && (
        <ThemedText accessibilityRole="alert" style={{ color: theme.danger }}>
          {error}
        </ThemedText>
      )}
      {showLaunchers ? (
        <KioskLauncherDownloads
          queueId={queueId}
          deviceScope={deviceScope}
          paper={receiptPaper({ kind: badges ? 'badge' : 'ticket' }, value)}
        />
      ) : null}
    </View>
  );
}

/** Changes apply immediately on this device, independently of the queue form's Save. */
export function QueuePrintingSettings({
  onSettingsChange,
  queueId,
  queueName,
  badges = false,
  showLaunchers = true,
  deviceScope,
}: {
  queueId: string;
  queueName: string;
  badges?: boolean;
  showLaunchers?: boolean;
  deviceScope?: 'terminal' | 'display';
  onSettingsChange?: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [value, setValue] = useState<QueuePrintingPreferences>(DEFAULT_PRINTING);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadedId, setLoadedId] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    getQueuePrinting(queueId)
      .then((preferences) => {
        if (alive) {
          setValue(preferences);
          setState('ready');
          setLoadedId(queueId);
        }
      })
      .catch(() => {
        if (alive) {
          setState('error');
          setLoadedId(queueId);
        }
      });
    return () => {
      alive = false;
    };
  }, [queueId]);
  if (loadedId !== queueId || state === 'loading')
    return <ThemedText>{t('common.loading')}</ThemedText>;
  if (state === 'error')
    return <ThemedText style={{ color: theme.danger }}>{t('queue.printing.loadError')}</ThemedText>;
  return (
    <QueuePrintingOptions
      queueId={queueId}
      queueName={queueName}
      badges={badges}
      showLaunchers={showLaunchers}
      deviceScope={deviceScope}
      value={value}
      onChange={async (next) => {
        await saveQueuePrinting(queueId, next);
        setValue(next);
        onSettingsChange?.();
      }}
    />
  );
}

const styles = StyleSheet.create({
  body: { gap: Spacing.three },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
