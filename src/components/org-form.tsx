import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLocale } from '@/contexts/locale';
import { QUEUE_CATEGORIES } from '@/lib/constants/categories';
import { COUNTRIES, getCountry } from '@/lib/constants/countries';
import { geocodeAddress } from '@/lib/api/geo';
import { translateGeoAddress } from '@/lib/geocode';
import { LocationPicker } from '@/components/location-picker';
import { PickerModal } from '@/components/picker-modal';

export type OrgFormValue = {
  name: string;
  description: string;
  category: string;
  country: string;
  countryCode: string;
  city: string;
  stateRegion: string;
  address: string;
  postcode: string;
  latitude: number | null;
  longitude: number | null;
  contactEmail: string;
  contactPhone: string;
  website: string;
  registrationId: string;
};

export const emptyOrgForm: OrgFormValue = {
  name: '',
  description: '',
  category: '',
  country: '',
  countryCode: '',
  city: '',
  stateRegion: '',
  address: '',
  postcode: '',
  latitude: null,
  longitude: null,
  contactEmail: '',
  contactPhone: '',
  website: '',
  registrationId: '',
};

type TextFieldProps = {
  field: keyof OrgFormValue;
  label: string;
  value: string;
  onPatch: (patch: Partial<OrgFormValue>) => void;
  placeholder?: string;
  keyboardType?: 'default' | 'email-address' | 'url';
  multiline?: boolean;
};

function OrgTextField({
  field,
  label,
  value,
  onPatch,
  placeholder,
  keyboardType,
  multiline,
}: TextFieldProps) {
  return (
    <ThemedInput
      label={label}
      value={value}
      onChangeText={(v) => onPatch({ [field]: v } as Partial<OrgFormValue>)}
      placeholder={placeholder}
      keyboardType={keyboardType}
      autoCapitalize={keyboardType && keyboardType !== 'default' ? 'none' : 'sentences'}
      multiline={multiline}
      style={multiline ? styles.textArea : undefined}
    />
  );
}

export function OrgForm({
  value,
  onPatch,
  hideText = false,
  hideLocation = false,
}: {
  value: OrgFormValue;
  onPatch: (patch: Partial<OrgFormValue>) => void;
  /** Hide the translatable text fields (name/description); the
   *  TranslationEditor owns text on edit screens. */
  hideText?: boolean;
  /** Hide the whole location block (structured address + map); the
   *  TranslationEditor owns the translatable location on edit screens. */
  hideLocation?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { locale } = useLocale();
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState(false);

  // Country/city pickers mirror the queue location section (K2 parity).
  const countryCities = value.countryCode ? (getCountry(value.countryCode)?.cities ?? []) : [];
  const countryOptions = (() => {
    const opts = COUNTRIES.map((c) => ({ label: c.name, value: c.code }));
    if (value.countryCode && !opts.some((o) => o.value === value.countryCode)) {
      opts.push({ label: value.country, value: value.countryCode });
    }
    return opts;
  })();
  const cityOptions =
    value.countryCode && countryCities.length > 0
      ? [...new Set([...countryCities, value.city])]
      : value.city
        ? [value.city]
        : [];

  async function locate() {
    const parts = [value.address, value.city, value.country].filter((s) => s.trim());
    if (parts.length < 2) return;
    setLocating(true);
    setGeoError(false);
    const res = await geocodeAddress(parts.join(', '));
    setLocating(false);
    if (!res) {
      setGeoError(true);
      return;
    }
    onPatch({
      latitude: res.latitude,
      longitude: res.longitude,
      country: value.country.trim() || res.country || '',
      countryCode: value.countryCode.trim() || res.country_code || '',
      city: value.city.trim() || res.city || '',
      stateRegion: value.stateRegion.trim() || res.state_region || '',
      postcode: value.postcode.trim() || res.postcode || '',
    });
  }

  async function handleLocationSelect(
    lat: number,
    lng: number,
    addr: {
      address: string;
      city: string;
      postcode: string;
      stateRegion: string;
      country: string;
      countryCode: string;
    },
  ) {
    // Map pick → structured location + coordinates. The geocoder answers in
    // English; the address is translated into the current UI language before it
    // fills the fields, while the ISO code and the country match are derived
    // from the original English result.
    const cc = addr.countryCode || value.countryCode;
    let match = cc ? COUNTRIES.find((c) => c.code === cc) : null;
    if (!match && addr.country) {
      match = COUNTRIES.find((c) => c.name.toLowerCase() === addr.country.toLowerCase()) ?? null;
    }
    const localized = await translateGeoAddress(addr, locale);
    const city =
      match && localized.city && match.cities.includes(localized.city)
        ? localized.city
        : localized.city || value.city;
    onPatch({
      latitude: lat,
      longitude: lng,
      address: localized.address || value.address,
      city,
      postcode: localized.postcode || value.postcode,
      stateRegion: localized.stateRegion || value.stateRegion,
      country: localized.country || (match ? match.name : '') || value.country,
      countryCode: cc,
    });
  }

  return (
    <View style={styles.form}>
      {!hideText && (
        <>
          <OrgTextField field="name" label={t('org.name')} value={value.name} onPatch={onPatch} />
          <OrgTextField
            field="description"
            label={t('org.description')}
            value={value.description}
            onPatch={onPatch}
            multiline
          />
        </>
      )}

      <View style={styles.block}>
        <ThemedText type="small">{t('queue.categoryLabel')}</ThemedText>
        <View style={styles.chips}>
          {QUEUE_CATEGORIES.map((cat) => {
            const active = value.category === cat.value;
            return (
              <Pressable
                key={cat.value}
                accessibilityRole="button"
                onPress={() => onPatch({ category: cat.value })}
                style={[
                  styles.chip,
                  { borderColor: theme.border },
                  active && { backgroundColor: cat.color, borderColor: cat.color },
                ]}
              >
                <ThemedText type="small" style={active ? styles.chipActiveText : undefined}>
                  {t(cat.labelKey)}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
      </View>

      {!hideLocation && (
        <>
          <View style={styles.block}>
            <ThemedText type="small">{t('queue.country')}</ThemedText>
            <PickerModal
              value={value.countryCode}
              options={countryOptions}
              onSelect={(code) => {
                const c = countryOptions.find((x) => x.value === code);
                onPatch({ countryCode: code, country: c?.label ?? '', city: '' });
              }}
              placeholder={t('queue.selectCountry')}
            />
          </View>
          <View style={styles.block}>
            <ThemedText type="small">{t('queue.city')}</ThemedText>
            <PickerModal
              value={value.city}
              options={cityOptions.map((c) => ({ label: c, value: c }))}
              onSelect={(city) => onPatch({ city })}
              placeholder={t('queue.selectCity')}
            />
          </View>
          <OrgTextField
            field="stateRegion"
            label={t('queue.stateRegion')}
            value={value.stateRegion}
            onPatch={onPatch}
          />
          <OrgTextField
            field="postcode"
            label={t('queue.postcode')}
            value={value.postcode}
            onPatch={onPatch}
          />
          <LocationPicker
            onLocationSelect={handleLocationSelect}
            latitude={value.latitude}
            longitude={value.longitude}
          />
          <View style={styles.block}>
            <Pressable
              accessibilityRole="button"
              onPress={locate}
              disabled={locating}
              style={[
                styles.chip,
                {
                  borderColor: theme.primary,
                  alignSelf: 'flex-start',
                  opacity: locating ? 0.5 : 1,
                },
              ]}
            >
              <ThemedText type="small" style={{ color: theme.primary }}>
                {locating ? t('common.loading') : t('org.locate')}
              </ThemedText>
            </Pressable>
            {value.latitude != null && value.longitude != null && (
              <ThemedText type="small" themeColor="textSecondary">
                {t('org.locatedAt', {
                  coords: `${value.latitude.toFixed(5)}, ${value.longitude.toFixed(5)}`,
                })}
              </ThemedText>
            )}
            {geoError && (
              <ThemedText type="small" themeColor="warning">
                {t('org.locateFailed')}
              </ThemedText>
            )}
          </View>
        </>
      )}

      <OrgTextField
        field="contactEmail"
        label={t('org.contactEmail')}
        value={value.contactEmail}
        onPatch={onPatch}
        keyboardType="email-address"
      />
      <OrgTextField
        field="contactPhone"
        label={t('org.contactPhone')}
        value={value.contactPhone}
        onPatch={onPatch}
      />
      <OrgTextField
        field="website"
        label={t('org.website')}
        value={value.website}
        onPatch={onPatch}
        keyboardType="url"
      />
      <OrgTextField
        field="registrationId"
        label={t('org.registrationId')}
        value={value.registrationId}
        onPatch={onPatch}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: Spacing.three },
  block: { gap: Spacing.one },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  chip: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipActiveText: { color: '#fff' },
  textArea: { height: 100, textAlignVertical: 'top' },
});
