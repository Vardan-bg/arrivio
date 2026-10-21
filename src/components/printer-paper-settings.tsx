import { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button } from './button';
import { ThemedInput } from './themed-input';
import { ThemedText } from './themed-text';
import { Spacing } from '@/constants/theme';
import { validReceiptPaper, type ReceiptPaper } from '@/lib/ticket-printing';

const presets = [
  { key: 'ticket58', widthMm: 58, heightMm: 100, marginMm: 3 },
  { key: 'ticket80', widthMm: 80, heightMm: 100, marginMm: 3 },
  { key: 'badge', widthMm: 90, heightMm: 60, marginMm: 3 },
  { key: 'businessCard', widthMm: 50.8, heightMm: 88.9, marginMm: 3 },
  { key: 'a4', widthMm: 210, heightMm: 297, marginMm: 8 },
] as const;

/** Device-local document dimensions; the printer driver owns physical media. */
export function PrinterPaperSettings({
  value,
  onSave,
  disabled,
  badges,
  onDirtyChange,
}: {
  value: ReceiptPaper;
  onSave: (paper: ReceiptPaper) => Promise<void>;
  disabled: boolean;
  badges: boolean;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState({
    widthMm: String(value.widthMm),
    heightMm: String(value.heightMm),
    marginMm: String(value.marginMm),
  });
  const numeric = (text: string) =>
    /^\d+(?:[.,]\d{1,2})?$/.test(text) ? Number(text.replace(',', '.')) : NaN;
  const paper = {
    widthMm: numeric(draft.widthMm),
    heightMm: numeric(draft.heightMm),
    marginMm: numeric(draft.marginMm),
  };
  const valid = validReceiptPaper(paper);
  const changed = (Object.keys(paper) as (keyof ReceiptPaper)[]).some(
    (key) => paper[key] !== value[key],
  );
  function edit(next: typeof draft) {
    setDraft(next);
    onDirtyChange(
      (Object.keys(next) as (keyof ReceiptPaper)[]).some(
        (key) => numeric(next[key]) !== value[key],
      ),
    );
  }
  return (
    <View style={{ gap: Spacing.two }}>
      <ThemedText type="smallBold">{t('queue.printing.paperTitle')}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {t('queue.printing.paperHint')}
      </ThemedText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
        {presets
          .filter((preset) => badges || preset.key !== 'badge')
          .map(({ key, ...preset }) => (
            <Button
              key={key}
              title={t(`queue.printing.paperPreset.${key}`)}
              variant="secondary"
              accessibilityRole="radio"
              accessibilityState={{
                checked: Object.keys(preset).every(
                  (field) =>
                    value[field as keyof ReceiptPaper] === preset[field as keyof ReceiptPaper],
                ),
              }}
              disabled={disabled}
              onPress={() => {
                edit({
                  widthMm: String(preset.widthMm),
                  heightMm: String(preset.heightMm),
                  marginMm: String(preset.marginMm),
                });
                return onSave(preset);
              }}
            />
          ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
        {(['widthMm', 'heightMm', 'marginMm'] as const).map((key) => (
          <View key={key} style={{ flexGrow: 1, flexBasis: 100 }}>
            <ThemedInput
              label={t(`queue.printing.paperField.${key}`)}
              accessibilityLabel={t(`queue.printing.paperField.${key}`)}
              value={draft[key]}
              keyboardType="decimal-pad"
              editable={!disabled}
              onChangeText={(text) => edit({ ...draft, [key]: text })}
            />
          </View>
        ))}
      </View>
      {changed && !valid && (
        <ThemedText accessibilityRole="alert">{t('queue.printing.invalidPaper')}</ThemedText>
      )}
      <Button
        title={t('queue.printing.savePaper')}
        variant="secondary"
        disabled={disabled || !valid || !changed}
        onPress={() => onSave(paper)}
      />
      <ThemedText type="small" themeColor="textSecondary">
        {t('queue.printing.paperDriverHint', {
          width: value.widthMm,
          height: value.heightMm,
        })}
      </ThemedText>
    </View>
  );
}
