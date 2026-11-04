import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { getQueueModeConfig } from '@/lib/queue-modes';
import { useTheme } from '@/hooks/use-theme';

/** Entirely local example: no bookings, messages, printing or account changes. */
export function ProcessGuide({ mode = 'booking' }: { mode?: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [step, setStep] = useState(0);
  const kind = getQueueModeConfig(mode).occurrences ? 'attendance' : 'booking';
  return (
    <ThemedView
      style={{
        borderWidth: 1,
        borderColor: theme.border,
        borderRadius: 12,
        padding: Spacing.three,
        gap: Spacing.two,
      }}
    >
      <ThemedText type="subtitle">{t('launch.demo.title')}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {t('launch.demo.safe')}
      </ThemedText>
      <ThemedText type="smallBold">
        {t('launch.demo.step', { current: step + 1, total: 4 })}
      </ThemedText>
      <ThemedText accessibilityLiveRegion="polite">{t(`launch.demo.${kind}.${step}`)}</ThemedText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
        <Button
          title={t('common.back')}
          variant="secondary"
          disabled={step === 0}
          onPress={() => setStep(step - 1)}
        />
        <Button
          title={t(step === 3 ? 'launch.demo.restart' : 'common.next')}
          onPress={() => setStep(step === 3 ? 0 : step + 1)}
        />
      </View>
    </ThemedView>
  );
}
