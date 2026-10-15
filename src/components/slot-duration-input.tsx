import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ThemedInput } from './themed-input';
import { ThemedText } from './themed-text';
import { Button } from './button';
import { DEFAULT_SLOT_DURATION, validSlotDuration } from '@/lib/slot-duration';

export function SlotDurationInput({
  value = String(DEFAULT_SLOT_DURATION),
  onChange,
}: {
  value?: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const current = validSlotDuration(value) ? Number(value) : DEFAULT_SLOT_DURATION;
  return (
    <View style={{ gap: 8 }}>
      <ThemedText type="small">
        {t('queue.slotDuration')} · {t('queue.slotDurationRequired')}
      </ThemedText>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Button
          title="−"
          accessibilityLabel={t('queue.decreaseSlotDuration')}
          variant="secondary"
          onPress={() => onChange(String(Math.max(5, current - 5)))}
        />
        <ThemedInput
          accessibilityLabel={t('queue.slotDuration')}
          value={value}
          keyboardType="number-pad"
          onChangeText={onChange}
          style={{ width: 80, textAlign: 'center' }}
        />
        <Button
          title="+"
          accessibilityLabel={t('queue.increaseSlotDuration')}
          variant="secondary"
          onPress={() => onChange(String(current + 5))}
        />
      </View>
      {!validSlotDuration(value) && (
        <ThemedText type="small">{t('queue.errSlotDuration')}</ThemedText>
      )}
    </View>
  );
}
