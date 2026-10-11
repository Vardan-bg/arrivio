/* eslint-disable react-hooks/set-state-in-effect -- fields are loaded from the fetched bundle */
import { useEffect, useState } from 'react';
import { FlatList, Image, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { LocationPicker } from '@/components/location-picker';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { DEFAULT_LANGUAGES } from '@/lib/i18n/languages';
import { flagUrl } from '@/lib/i18n/flags';
import {
  getOrgTranslations,
  getQueueTranslations,
  saveOrgTranslation,
  saveQueueTranslation,
  type TranslationBundle,
} from '@/lib/api/translations';
import { geocodeAddress } from '@/lib/api/geo';
import type { GeoAddress } from '@/lib/geocode';

/**
 * Content-language editor for an entity. Pick a language, edit its text, Save.
 * Editing the entity's default language writes the canonical columns; any other
 * language writes a translation row (see the backend translations route).
 *
 * When `includeLocation`, the same block (structured address + map + "Use this
 * location") is shown for organizations and queues, under this dropdown.
 */
function Flag({ code }: { code: string }) {
  const uri = flagUrl(code);
  if (!uri) return null;
  return <Image source={{ uri }} style={{ width: 20, height: 15 }} />;
}

export function TranslationEditor({
  kind,
  id,
  includeLocation = false,
}: {
  kind: 'org' | 'queue';
  id: string;
  includeLocation?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [bundle, setBundle] = useState<TranslationBundle | null>(null);
  const [locale, setLocale] = useState('en');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [postcode, setPostcode] = useState('');
  const [country, setCountry] = useState('');
  const [countryCode, setCountryCode] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [open, setOpen] = useState(false);
  const [locating, setLocating] = useState(false);

  const load = kind === 'org' ? getOrgTranslations : getQueueTranslations;
  const save = kind === 'org' ? saveOrgTranslation : saveQueueTranslation;

  useEffect(() => {
    let cancelled = false;
    load(id)
      .then((b) => {
        if (cancelled) return;
        setBundle(b);
        setLocale(b.defaultLocale);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id, load]);

  useEffect(() => {
    if (!bundle) return;
    const row =
      locale === bundle.defaultLocale
        ? bundle.canonical
        : bundle.translations.find((x) => x.locale === locale);
    setName(row?.name ?? '');
    setDescription(row?.description ?? '');
    setAddress(row?.address ?? '');
    setCity(row?.city ?? '');
    setStateRegion(row?.state_region ?? '');
    setPostcode(row?.postcode ?? '');
    setCountry(row?.country ?? '');
    setCountryCode(row?.country_code ?? '');
    // Coordinates are canonical (language-independent).
    setLatitude(bundle.canonical.latitude ?? null);
    setLongitude(bundle.canonical.longitude ?? null);
    setSaved(false);
  }, [bundle, locale]);

  const isDefault = bundle ? locale === bundle.defaultLocale : false;

  function fillAddress(a: GeoAddress) {
    setAddress(a.address || '');
    setCity(a.city || '');
    setStateRegion(a.stateRegion || '');
    setPostcode(a.postcode || '');
    setCountry(a.country || '');
    setCountryCode(a.countryCode || '');
  }

  /** Map pick → fill the current language's fields + canonical coordinates. */
  function handleLocationSelect(lat: number, lng: number, a: GeoAddress) {
    setLatitude(lat);
    setLongitude(lng);
    fillAddress(a);
  }

  /**
   * Resolve the location text, then switch the editor to the default language
   * (English) and populate its structured address fields + coordinates.
   */
  async function useLocation() {
    setLocating(true);
    try {
      const res = await geocodeAddress(address || name);
      if (!res) return;
      const defaultLocale = bundle?.defaultLocale ?? 'en';
      await save(id, defaultLocale, {
        address: res.label,
        city: res.city ?? '',
        state_region: res.state_region ?? '',
        postcode: res.postcode ?? '',
        country: res.country ?? '',
        country_code: res.country_code ?? '',
        latitude: res.latitude,
        longitude: res.longitude,
      });
      setLocale(defaultLocale);
      setBundle(await load(id));
      setSaved(true);
    } finally {
      setLocating(false);
    }
  }

  async function onSave() {
    setSaving(true);
    setSaved(false);
    try {
      await save(id, locale, {
        name,
        description,
        ...(includeLocation
          ? {
              address,
              city,
              state_region: stateRegion,
              postcode,
              country,
              country_code: countryCode,
              latitude,
              longitude,
            }
          : {}),
      });
      setSaved(true);
      setBundle(await load(id));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ThemedView style={[styles.card, { borderColor: theme.border }]}>
      <ThemedText type="smallBold">{t('translations.title', 'Content language')}</ThemedText>
      <Pressable
        onPress={() => setOpen(true)}
        style={[styles.trigger, { borderColor: theme.border }]}
        accessibilityRole="button"
      >
        <View style={styles.triggerInner}>
          <Flag code={locale} />
          <ThemedText>
            {locale}
            {bundle && locale === bundle.defaultLocale ? ' •' : ''}
          </ThemedText>
        </View>
        <ThemedText themeColor="textSecondary">▾</ThemedText>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
          <ThemedView style={[styles.sheet, { borderColor: theme.border }]}>
            <FlatList
              data={DEFAULT_LANGUAGES}
              keyExtractor={(item) => item.code}
              style={styles.list}
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => {
                    setLocale(item.code);
                    setOpen(false);
                  }}
                  style={styles.row}
                >
                  <Flag code={item.code} />
                  <ThemedText style={styles.rowLabel}>{item.nativeName}</ThemedText>
                  {item.code === locale ? <ThemedText>✓</ThemedText> : null}
                </Pressable>
              )}
            />
          </ThemedView>
        </View>
      </Modal>
      <ThemedText type="small" themeColor="textSecondary">
        {isDefault
          ? t('translations.editingDefault', 'Editing the default language')
          : t('translations.editingTranslation', 'Editing a translation')}
      </ThemedText>
      <ThemedInput value={name} onChangeText={setName} placeholder={t('common.name', 'Name')} />
      <ThemedInput
        value={description}
        onChangeText={setDescription}
        placeholder={t('queue.description', 'Description')}
        multiline
      />
      {includeLocation ? (
        <>
          <ThemedInput value={address} onChangeText={setAddress} placeholder={t('org.address', 'Address')} />
          <ThemedInput value={country} onChangeText={setCountry} placeholder={t('queue.country')} />
          <ThemedInput value={city} onChangeText={setCity} placeholder={t('queue.city')} />
          <ThemedInput
            value={stateRegion}
            onChangeText={setStateRegion}
            placeholder={t('queue.stateRegion')}
          />
          <ThemedInput value={postcode} onChangeText={setPostcode} placeholder={t('queue.postcode')} />
          <Button
            title={t('org.useLocation', 'Use this location')}
            variant="secondary"
            loading={locating}
            onPress={useLocation}
          />
          <LocationPicker
            latitude={latitude}
            longitude={longitude}
            onLocationSelect={handleLocationSelect}
          />
        </>
      ) : null}
      <View style={styles.actions}>
        <Button
          title={saved ? t('common.success', 'Saved') : t('common.save', 'Save')}
          loading={saving}
          onPress={onSave}
        />
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  triggerInner: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sheet: { width: 260, maxHeight: 420, borderWidth: 1, borderRadius: 12, paddingVertical: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: 8, paddingHorizontal: Spacing.three },
  rowLabel: { flex: 1 },
  list: { maxHeight: 340 },
  actions: { alignItems: 'flex-start' },
});
