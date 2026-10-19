import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/button';
import { Pressable } from '@/components/ui/pressable';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import {
  COVER_IMAGE_FITS,
  COVER_IMAGE_REPEATS,
  type CoverImageOptions,
} from '@/lib/attendance-page';

const positions = [
  ['topLeft', 0, 0],
  ['topCenter', 50, 0],
  ['topRight', 100, 0],
  ['centerLeft', 0, 50],
  ['center', 50, 50],
  ['centerRight', 100, 50],
  ['bottomLeft', 0, 100],
  ['bottomCenter', 50, 100],
  ['bottomRight', 100, 100],
] as const;

function PositionInput({
  value,
  label,
  disabled,
  onChange,
}: {
  value: number;
  label: string;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const [input, setInput] = useState({ value, text: String(value) });
  // A grid pick or Undo can change the value while a native input still has focus.
  if (input.value !== value) setInput({ value, text: String(value) });
  return (
    <ThemedInput
      label={label}
      accessibilityLabel={label}
      value={input.text}
      keyboardType="numeric"
      editable={!disabled}
      maxLength={3}
      onChangeText={(next) => {
        setInput({ value, text: next });
        // Incomplete input stays local; an autosave never receives an invalid percentage.
        if (/^\d{1,3}$/.test(next) && Number(next) <= 100) onChange(Number(next));
      }}
      onBlur={() => setInput({ value, text: String(value) })}
    />
  );
}

export function CoverImageControls({
  value = {},
  disabled = false,
  onChange,
}: {
  value?: CoverImageOptions;
  disabled?: boolean;
  onChange: (value: CoverImageOptions) => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const fit = value.fit ?? 'cover';
  const x = value.positionX ?? 50;
  const y = value.positionY ?? 50;
  const update = (changes: CoverImageOptions) => onChange({ ...value, ...changes });
  return (
    <View testID="cover-image-controls" style={styles.root}>
      <ThemedText type="smallBold">{t('attendancePage.coverDisplay.fit')}</ThemedText>
      <View style={styles.row}>
        {COVER_IMAGE_FITS.map((mode) => (
          <Button
            key={mode}
            title={t(`attendancePage.coverDisplay.fits.${mode}`)}
            accessibilityRole="button"
            variant={fit === mode ? 'primary' : 'secondary'}
            textStyle={styles.buttonText}
            disabled={disabled}
            onPress={() => update({ fit: mode })}
          />
        ))}
      </View>
      <ThemedText type="small">{t(`attendancePage.coverDisplay.hints.${fit}`)}</ThemedText>
      {fit === 'repeat' && (
        <>
          <ThemedText type="smallBold">{t('attendancePage.coverDisplay.repeat')}</ThemedText>
          <View style={styles.row}>
            {COVER_IMAGE_REPEATS.map((mode) => (
              <Button
                key={mode}
                title={t(`attendancePage.coverDisplay.repeats.${mode}`)}
                accessibilityRole="button"
                variant={(value.repeat ?? 'repeat') === mode ? 'primary' : 'secondary'}
                textStyle={styles.buttonText}
                disabled={disabled}
                onPress={() => update({ repeat: mode })}
              />
            ))}
          </View>
          <ThemedText type="smallBold">{t('attendancePage.coverDisplay.tileWidth')}</ThemedText>
          <View style={styles.row}>
            {[32, 64, 128, 256, 512].map((tileWidth) => (
              <Button
                key={tileWidth}
                title={`${tileWidth} px`}
                accessibilityRole="button"
                variant={(value.tileWidth ?? 128) === tileWidth ? 'primary' : 'secondary'}
                textStyle={styles.buttonText}
                disabled={disabled}
                onPress={() => update({ tileWidth })}
              />
            ))}
          </View>
        </>
      )}
      <ThemedText type="smallBold">{t('attendancePage.coverDisplay.position')}</ThemedText>
      <View style={styles.positionGrid}>
        {positions.map(([name, positionX, positionY]) => {
          const label = t(`attendancePage.coverDisplay.positions.${name}`);
          const active = x === positionX && y === positionY;
          return (
            <Pressable
              key={name}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected: active, disabled: disabled || fit === 'fill' }}
              {...(Platform.OS === 'web' ? { title: label, 'aria-pressed': active } : {})}
              disabled={disabled || fit === 'fill'}
              onPress={() => update({ positionX, positionY })}
              style={({ pressed }) => [
                styles.positionButton,
                {
                  borderColor: active ? theme.primary : theme.buttonBorder,
                  backgroundColor: pressed ? theme.buttonPressedBackground : 'transparent',
                  opacity: disabled || fit === 'fill' ? 0.4 : 1,
                },
              ]}
            >
              <View style={{ width: 22, height: 22 }} pointerEvents="none">
                <View
                  style={{
                    position: 'absolute',
                    left: (positionX / 100) * 16,
                    top: (positionY / 100) * 16,
                    width: 6,
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: active ? theme.primary : theme.buttonText,
                  }}
                />
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.row}>
        <View style={styles.input}>
          <PositionInput
            value={x}
            label={t('attendancePage.coverDisplay.horizontal')}
            disabled={disabled || fit === 'fill'}
            onChange={(positionX) => update({ positionX })}
          />
        </View>
        <View style={styles.input}>
          <PositionInput
            value={y}
            label={t('attendancePage.coverDisplay.vertical')}
            disabled={disabled || fit === 'fill'}
            onChange={(positionY) => update({ positionY })}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  buttonText: { fontSize: 12, lineHeight: 16 },
  positionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, width: 140 },
  positionButton: {
    width: 44,
    height: 44,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: { flex: 1, minWidth: 110 },
});
