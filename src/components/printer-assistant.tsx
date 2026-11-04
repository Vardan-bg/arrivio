import { useState } from 'react';
import { Platform, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { QueuePrintingSettings } from '@/components/queue-printing-settings';
import { Spacing } from '@/constants/theme';

export function PrinterAssistant({
  queueId,
  queueName,
  badges = false,
  legacy = false,
  deviceScope,
  initialAutomaticPrint = false,
  onAutomaticPrintChange,
}: {
  queueId: string;
  queueName: string;
  badges?: boolean;
  legacy?: boolean;
  deviceScope?: 'terminal';
  initialAutomaticPrint?: boolean;
  onAutomaticPrintChange?: (enabled: boolean) => void;
}) {
  const { t } = useTranslation();
  const [method, setMethod] = useState<'none' | 'system' | 'silent'>(
    initialAutomaticPrint ? 'system' : 'none',
  );
  const [confirmed, setConfirmed] = useState(false);
  const selectedMethod = onAutomaticPrintChange ? (initialAutomaticPrint ? (method === 'silent' ? 'silent' : 'system') : 'none') : method;
  return (
    <View style={{ gap: Spacing.three }}>
      <ThemedText type="subtitle">{t('launch.print.title')}</ThemedText>
      <ThemedText>{t('launch.print.optional')}</ThemedText>
      <ThemedText type="small">
        {t(
          `launch.print.platform.${Platform.OS === 'web' ? 'web' : Platform.OS === 'ios' ? 'ios' : 'android'}`,
        )}
      </ThemedText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
        {(
          [
            'none',
            'system',
            ...((legacy || deviceScope) && Platform.OS === 'web' ? ['silent'] : []),
          ] as const
        ).map((value) => (
          <Button
            key={value}
            title={t(
              legacy && value === 'none'
                ? 'launch.print.skipSetup'
                : `launch.print.method.${value}`,
            )}
            variant="secondary"
            accessibilityRole="radio"
            accessibilityState={{ checked: selectedMethod === value }}
            onPress={() => {
              setMethod(value as typeof method);
              setConfirmed(false);
              onAutomaticPrintChange?.(value !== 'none');
            }}
          />
        ))}
      </View>
      {selectedMethod !== 'none' ? (
        <>
          <ThemedText>{t('launch.print.testHint')}</ThemedText>
          <QueuePrintingSettings
            queueId={queueId}
            queueName={queueName}
            badges={badges}
            showLaunchers={selectedMethod === 'silent'}
            deviceScope={deviceScope}
            onSettingsChange={() => setConfirmed(false)}
          />
          <Button
            title={t(confirmed ? 'launch.print.confirmed' : 'launch.print.confirm')}
            variant="secondary"
            accessibilityRole="checkbox"
            accessibilityState={{ checked: confirmed }}
            onPress={() => setConfirmed(!confirmed)}
          />
          <ThemedText type="small">{t('launch.print.selfReported')}</ThemedText>
          {selectedMethod === 'silent' ? (
            <>
              <ThemedText>{t('launch.print.silentHint')}</ThemedText>
            </>
          ) : null}
        </>
      ) : (
        <ThemedText>
          {t(legacy ? 'launch.print.legacyPolicy' : 'launch.print.noPrinter')}
        </ThemedText>
      )}
    </View>
  );
}
