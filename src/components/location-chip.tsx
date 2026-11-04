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
import { LocationPicker } from '@/components/location-picker';

/**
 * Compact location control for the top bar.
 *
 * The chip shows only the country (the city is still used for discovery); the
 * full country/city value and the picker live in the dialog that opens on tap.
 * Long country names must not widen the header, so the label truncates with an
 * ellipsis and its width is capped.
 */
const MAX_CHIP_WIDTH = 264;

export function LocationChip({
  requireSelection = false,
  labelOverride,
  startOnMap = false,
}: {
  requireSelection?: boolean;
  labelOverride?: string;
  startOnMap?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { location, locating, locationError, setManualLocation, detectLocation } = useLocation();
  const [open, setOpen] = useState(requireSelection);
  const [showMap, setShowMap] = useState(requireSelection || startOnMap);
  const [pickCountry, setPickCountry] = useState<string | null>(null);

  const selectedCountry = COUNTRIES.find((c) => c.name === pickCountry) ?? null;
  const label =
    labelOverride ??
    (locating
      ? t('common.loading')
      : location.source === 'default'
        ? t('location.choose')
        : location.country || location.city);

  return (
    <>
      <Pressable
        testID={labelOverride ? undefined : 'header-location'}
        style={[styles.chip, { borderColor: theme.border }]}
        onPress={() => {
          setPickCountry(location.country);
          setOpen(true);
        }}
        accessibilityRole="button"
        accessibilityLabel={label}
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
            <ScrollView testID="location-dialog-scroll" contentContainerStyle={styles.content}>
              <ThemedText type="subtitle">{t('location.choose')}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t('location.regionHint')}
              </ThemedText>

              {/* Full current location — the chip only shows a truncated form. */}
              <ThemedView style={[styles.current, { borderColor: theme.border }]}>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('location.current')}
                </ThemedText>
                <ThemedText type="smallBold">
                  {location.source === 'default'
                    ? t('location.notSelected')
                    : [location.country, location.city].filter(Boolean).join(' / ')}
                </ThemedText>
              </ThemedView>

              <Button
                title={t('location.useGps')}
                variant="secondary"
                loading={locating}
                onPress={async () => {
                  if (await detectLocation()) setOpen(false);
                }}
              />
              {locationError ? (
                <ThemedText type="small" accessibilityRole="alert">
                  {t(`location.gpsError.${locationError}`)}
                </ThemedText>
              ) : null}
              <Button
                title={t(showMap ? 'location.chooseFromList' : 'location.chooseOnMap')}
                variant="secondary"
                onPress={() => setShowMap((value) => !value)}
              />
              <View>
                {showMap ? (
                  <LocationPicker
                    latitude={location.source === 'default' ? null : location.latitude}
                    longitude={location.source === 'default' ? null : location.longitude}
                    onLocationSelect={(latitude, longitude, address) => {
                      if (!address.countryCode) return;
                      setManualLocation(
                        address.country,
                        address.city || address.stateRegion,
                        address.countryCode,
                        Math.round(latitude * 100) / 100,
                        Math.round(longitude * 100) / 100,
                      );
                      setOpen(false);
                    }}
                  />
                ) : (
                  (selectedCountry ? selectedCountry.cities : COUNTRIES.map((c) => c.name)).map(
                    (name) => (
                      <Pressable
                        key={name}
                        style={styles.option}
                        onPress={() => {
                          if (selectedCountry) {
                            setManualLocation(selectedCountry.name, name, selectedCountry.code);
                            setOpen(false);
                            setPickCountry(null);
                          } else {
                            setPickCountry(name);
                          }
                        }}
                      >
                        <ThemedText>{name}</ThemedText>
                      </Pressable>
                    ),
                  )
                )}
              </View>
              {selectedCountry && !showMap && (
                <Button
                  title={t('common.back')}
                  variant="ghost"
                  onPress={() => setPickCountry(null)}
                />
              )}
            </ScrollView>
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
  sheet: { borderRadius: 12, overflow: 'hidden', maxHeight: '90%' },
  content: { padding: Spacing.three, gap: Spacing.two },
  current: { borderWidth: 1, borderRadius: 8, padding: Spacing.two, gap: 2 },
  option: { paddingVertical: Spacing.two, paddingHorizontal: Spacing.one },
});
