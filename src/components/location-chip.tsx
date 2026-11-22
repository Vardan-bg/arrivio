import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { LocationPicker } from '@/components/location-picker';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useLocation } from '@/contexts/location';
import { useTheme } from '@/hooks/use-theme';
import { COUNTRIES, type Country } from '@/lib/constants/countries';
import { mapsEnabled } from '@/lib/maps';

/**
 * Compact location control for the top bar.
 *
 * The chip shows the current country and city (the city is the discovery
 * filter); the full value and the picker live in the dialog that opens on tap.
 * The dialog asks for a country and a city explicitly — both look like dropdown
 * rows and open an in-sheet picker — instead of assuming the detected country
 * and showing only its cities. The map is an optional extra: Android builds
 * without Google Maps billing never depend on it.
 *
 * Long country names must not widen the header, so the label truncates with an
 * ellipsis and its width is capped.
 */
const MAX_CHIP_WIDTH = 264;

type View_ = 'form' | 'country' | 'city' | 'map';

export function LocationChip({
  requireSelection = false,
  labelOverride,
  startOnMap = false,
  trigger = 'chip',
}: {
  requireSelection?: boolean;
  labelOverride?: string;
  startOnMap?: boolean;
  /** `button` makes the picker a full-width action where a chip would be missed. */
  trigger?: 'chip' | 'button';
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { location, locating, locationError, setManualLocation, detectLocation } = useLocation();
  const mapsReady = mapsEnabled();
  const [open, setOpen] = useState(requireSelection);
  const [view, setView] = useState<View_>(startOnMap && mapsReady ? 'map' : 'form');
  const [pickCountry, setPickCountry] = useState<Country | null>(null);
  const [pickCity, setPickCity] = useState('');
  const [query, setQuery] = useState('');
  const seeded = useRef(false);

  // Seed the draft once per opening. The detected region is a suggestion the
  // visitor can replace in either dropdown; it is never assumed.
  useEffect(() => {
    if (!open) {
      seeded.current = false;
      return;
    }
    if (seeded.current) return;
    seeded.current = true;
    const currentCountry = COUNTRIES.find((country) => country.name === location.country) ?? null;
    setPickCountry(currentCountry);
    setPickCity(currentCountry ? location.city : '');
    setView(startOnMap && mapsReady ? 'map' : 'form');
  }, [open, location.country, location.city, startOnMap, mapsReady]);

  const label =
    labelOverride ??
    (locating
      ? t('common.loading')
      : location.source === 'default'
        ? t('location.choose')
        : [location.country, location.city].filter(Boolean).join(' / '));

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const countryMatches = normalizedQuery
    ? COUNTRIES.filter(
        (country) =>
          country.name.toLocaleLowerCase().includes(normalizedQuery) ||
          country.code.toLocaleLowerCase().includes(normalizedQuery),
      )
    : COUNTRIES;
  const cityMatches = (pickCountry?.cities ?? []).filter((city) =>
    normalizedQuery ? city.toLocaleLowerCase().includes(normalizedQuery) : true,
  );
  const customCity = query.trim();
  const showCustomCity =
    customCity.length > 0 &&
    !cityMatches.some((city) => city.toLocaleLowerCase() === customCity.toLocaleLowerCase());

  function openPicker() {
    setQuery('');
    setOpen(true);
  }

  function close() {
    setOpen(false);
  }

  function chooseCountry(country: Country) {
    setPickCountry(country);
    setPickCity((previous) => (country.cities.includes(previous) ? previous : ''));
    setQuery('');
    setView('form');
  }

  function chooseCity(city: string) {
    setPickCity(city);
    setQuery('');
    setView('form');
  }

  function applyLocation() {
    if (!pickCountry || !pickCity.trim()) return;
    setManualLocation(pickCountry.name, pickCity.trim(), pickCountry.code);
    close();
  }

  return (
    <>
      {trigger === 'button' ? (
        <Button
          title={label}
          variant="secondary"
          onPress={openPicker}
          accessibilityLabel={label}
          fullWidth
        />
      ) : (
        <Pressable
          testID={labelOverride ? undefined : 'header-location'}
          style={[styles.chip, { borderColor: theme.border }]}
          onPress={openPicker}
          accessibilityRole="button"
          accessibilityLabel={label}
          hitSlop={6}
        >
          <ThemedText type="smallBold" numberOfLines={1} style={styles.chipText}>
            {label}
          </ThemedText>
          <ThemedText type="smallBold">▽</ThemedText>
        </Pressable>
      )}

      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <View style={styles.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close} />
          <ThemedView type="backgroundElement" style={styles.sheet}>
            <ScrollView
              testID="location-dialog-scroll"
              contentContainerStyle={styles.content}
              // Let the Android map receive taps/drags; the sheet still scrolls
              // in the list and form views.
              scrollEnabled={view !== 'map'}
            >
              {view === 'form' && (
                <>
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

                  <Pressable
                    testID="location-country-field"
                    accessibilityRole="button"
                    accessibilityLabel={t('location.chooseCountry')}
                    style={[
                      styles.field,
                      { backgroundColor: theme.inputBackground, borderColor: theme.border },
                    ]}
                    onPress={() => {
                      setQuery('');
                      setView('country');
                    }}
                  >
                    <View style={styles.fieldText}>
                      <ThemedText type="small" themeColor="textSecondary">
                        {t('location.country')}
                      </ThemedText>
                      <ThemedText type="smallBold" numberOfLines={1}>
                        {pickCountry?.name ?? t('location.chooseCountry')}
                      </ThemedText>
                    </View>
                    <ThemedText>▽</ThemedText>
                  </Pressable>

                  <Pressable
                    testID="location-city-field"
                    accessibilityRole="button"
                    accessibilityLabel={t('location.chooseCity')}
                    accessibilityState={{ disabled: !pickCountry }}
                    disabled={!pickCountry}
                    style={[
                      styles.field,
                      {
                        backgroundColor: theme.inputBackground,
                        borderColor: theme.border,
                        opacity: pickCountry ? 1 : 0.5,
                      },
                    ]}
                    onPress={() => {
                      setQuery('');
                      setView('city');
                    }}
                  >
                    <View style={styles.fieldText}>
                      <ThemedText type="small" themeColor="textSecondary">
                        {t('location.city')}
                      </ThemedText>
                      <ThemedText type="smallBold" numberOfLines={1}>
                        {pickCity || t('location.chooseCity')}
                      </ThemedText>
                    </View>
                    <ThemedText>▽</ThemedText>
                  </Pressable>

                  <Button
                    title={t('location.apply')}
                    onPress={applyLocation}
                    disabled={!pickCountry || !pickCity.trim()}
                  />
                  <Button
                    title={t('location.useGps')}
                    variant="secondary"
                    loading={locating}
                    onPress={async () => {
                      if (await detectLocation()) close();
                    }}
                  />
                  {locationError ? (
                    <ThemedText type="small" accessibilityRole="alert">
                      {t(`location.gpsError.${locationError}`)}
                    </ThemedText>
                  ) : null}
                  {mapsReady ? (
                    <Button
                      title={t('location.chooseOnMap')}
                      variant="secondary"
                      onPress={() => setView('map')}
                    />
                  ) : (
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('locationPicker.unavailable')}
                    </ThemedText>
                  )}
                </>
              )}

              {view === 'country' && (
                <>
                  <Button
                    title={t('common.back')}
                    variant="ghost"
                    onPress={() => setView('form')}
                  />
                  <ThemedText type="subtitle">{t('location.chooseCountry')}</ThemedText>
                  <ThemedInput
                    accessibilityLabel={t('location.searchCountries')}
                    placeholder={t('location.searchCountries')}
                    value={query}
                    onChangeText={setQuery}
                    autoFocus
                  />
                  {countryMatches.length === 0 ? (
                    <ThemedText type="small">{t('picker.noResults')}</ThemedText>
                  ) : (
                    countryMatches.map((country) => (
                      <Pressable
                        key={country.code}
                        testID={`location-country-${country.code}`}
                        accessibilityRole="button"
                        accessibilityState={{ selected: country.code === pickCountry?.code }}
                        style={[
                          styles.option,
                          country.code === pickCountry?.code && {
                            backgroundColor: theme.backgroundSelected,
                          },
                        ]}
                        onPress={() => chooseCountry(country)}
                      >
                        <ThemedText>{country.name}</ThemedText>
                      </Pressable>
                    ))
                  )}
                </>
              )}

              {view === 'city' && (
                <>
                  <Button
                    title={t('common.back')}
                    variant="ghost"
                    onPress={() => setView('form')}
                  />
                  <ThemedText type="subtitle">
                    {pickCountry ? `${t('location.chooseCity')} · ${pickCountry.name}` : t('location.chooseCity')}
                  </ThemedText>
                  <ThemedInput
                    accessibilityLabel={t('location.searchCities')}
                    placeholder={t('location.searchCities')}
                    value={query}
                    onChangeText={setQuery}
                    autoFocus
                  />
                  {showCustomCity ? (
                    <Pressable
                      testID="location-custom-city"
                      accessibilityRole="button"
                      style={[styles.option, { backgroundColor: theme.backgroundSelected }]}
                      onPress={() => chooseCity(customCity)}
                    >
                      <ThemedText>{t('location.useCity', { city: customCity })}</ThemedText>
                    </Pressable>
                  ) : null}
                  {cityMatches.map((city) => (
                    <Pressable
                      key={city}
                      testID={`location-city-${city}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected: city === pickCity }}
                      style={[styles.option, city === pickCity && { backgroundColor: theme.backgroundSelected }]}
                      onPress={() => chooseCity(city)}
                    >
                      <ThemedText>{city}</ThemedText>
                    </Pressable>
                  ))}
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('location.citySuggestions')}
                  </ThemedText>
                </>
              )}

              {view === 'map' && (
                <>
                  <Button
                    title={t('location.chooseFromList')}
                    variant="ghost"
                    onPress={() => setView('form')}
                  />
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
                      close();
                    }}
                  />
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('locationPicker.blankHint')}
                  </ThemedText>
                </>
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
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    padding: Spacing.two,
    borderRadius: 8,
    borderWidth: 1,
  },
  fieldText: { flexShrink: 1, gap: 2 },
  option: { paddingVertical: Spacing.two, paddingHorizontal: Spacing.one, borderRadius: 6 },
});
