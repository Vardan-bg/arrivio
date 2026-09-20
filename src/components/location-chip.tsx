import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLocation } from '@/contexts/location';
import { COUNTRIES } from '@/lib/constants/countries';

/**
 * Compact location control for the top bar.
 *
 * Long country/city names must not widen the header, so the label truncates
 * with an ellipsis and its width is capped. The full value (and the picker) is
 * shown in the dialog that opens on tap.
 */
const MAX_CHIP_WIDTH = 264;

export function LocationChip() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { location, locating, setManualLocation, detectLocation } = useLocation();
  const [open, setOpen] = useState(false);
  const [pickCountry, setPickCountry] = useState<string | null>(null);

  const selectedCountry = COUNTRIES.find((c) => c.name === pickCountry) ?? null;
  const label = locating ? t('common.loading') : `${location.country} / ${location.city}`;

  return (
    <>
      <Pressable
        style={[styles.chip, { borderColor: theme.border }]}
        onPress={() => {
          setPickCountry(location.country);
          setOpen(true);
        }}
        hitSlop={6}
      >
        <ThemedText type="smallBold" numberOfLines={1} style={styles.chipText}>
          {label}
        </ThemedText>
        <ThemedText type="smallBold">▽</ThemedText>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
          <ThemedView type="backgroundElement" style={styles.sheet}>
            <ThemedText type="subtitle">{t('location.choose')}</ThemedText>

            {/* Full current location — the chip only shows a truncated form. */}
            <ThemedView style={[styles.current, { borderColor: theme.border }]}>
              <ThemedText type="small" themeColor="textSecondary">
                {t('location.current')}
              </ThemedText>
              <ThemedText type="smallBold">
                {location.country} / {location.city}
              </ThemedText>
            </ThemedView>

            <Button
              title={t('location.useGps')}
              variant="secondary"
              onPress={() => {
                void detectLocation();
                setOpen(false);
              }}
            />
            <ScrollView style={styles.list}>
              {(selectedCountry ? selectedCountry.cities : COUNTRIES.map((c) => c.name)).map((name) => (
                <Pressable
                  key={name}
                  style={styles.option}
                  onPress={() => {
                    if (selectedCountry) {
                      setManualLocation(selectedCountry.name, name);
                      setOpen(false);
                      setPickCountry(null);
                    } else {
                      setPickCountry(name);
                    }
                  }}
                >
                  <ThemedText>{name}</ThemedText>
                </Pressable>
              ))}
            </ScrollView>
            {selectedCountry && (
              <Button title={t('common.back')} variant="ghost" onPress={() => setPickCountry(null)} />
            )}
          </ThemedView>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.half,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
    maxWidth: MAX_CHIP_WIDTH,
  },
  chipText: { flexShrink: 1 },
  overlay: {
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.four,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  sheet: { borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  current: { borderWidth: 1, borderRadius: 8, padding: Spacing.two, gap: 2 },
  list: { maxHeight: 300 },
  option: { paddingVertical: Spacing.two, paddingHorizontal: Spacing.one },
});
