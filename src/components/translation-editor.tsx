import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { FlatList, Image, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { LocationPicker } from '@/components/location-picker';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLocale } from '@/contexts/locale';
import { flagUrl } from '@/lib/i18n/flags';
import {
  getOrgTranslations,
  getQueueTranslations,
  saveOrgTranslation,
  saveQueueTranslation,
  type TranslationBundle,
  type TranslationInput,
} from '@/lib/api/translations';
import type { GeoAddress } from '@/lib/geocode';

type Fields = {
  name: string;
  description: string;
  address: string;
  city: string;
  stateRegion: string;
  postcode: string;
  country: string;
  countryCode: string;
};

const EMPTY: Fields = {
  name: '',
  description: '',
  address: '',
  city: '',
  stateRegion: '',
  postcode: '',
  country: '',
  countryCode: '',
};

function fieldsFor(bundle: TranslationBundle, locale: string): Fields {
  const row =
    locale === bundle.defaultLocale
      ? bundle.canonical
      : bundle.translations.find((x) => x.locale === locale);
  return {
    name: row?.name ?? '',
    description: row?.description ?? '',
    address: row?.address ?? '',
    city: row?.city ?? '',
    stateRegion: row?.state_region ?? '',
    postcode: row?.postcode ?? '',
    country: row?.country ?? '',
    countryCode: row?.country_code ?? '',
  };
}

function Flag({ code }: { code: string }) {
  const uri = flagUrl(code);
  if (!uri) return null;
  return <Image source={{ uri }} style={{ width: 20, height: 15 }} />;
}

export type TranslationEditorHandle = { saveAll: () => Promise<void> };

/**
 * Content-language editor for an entity. Pick a language, edit its text; drafts
 * are kept per language so switching does not lose unsaved edits. The host
 * screen's Save calls `saveAll()` (via ref), which persists every edited
 * language at once (the default language writes the canonical columns).
 */
export const TranslationEditor = forwardRef<
  TranslationEditorHandle,
  { kind: 'org' | 'queue'; id: string; includeLocation?: boolean }
>(function TranslationEditor({ kind, id, includeLocation = false }, ref) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { languages } = useLocale();
  const [bundle, setBundle] = useState<TranslationBundle | null>(null);
  const [locale, setLocale] = useState('en');
  const [fields, setFields] = useState<Fields>(EMPTY);
  // Coordinates are canonical (one value for the entity), not per language.
  const [coords, setCoords] = useState<{ latitude: number | null; longitude: number | null }>({
    latitude: null,
    longitude: null,
  });
  const [open, setOpen] = useState(false);
  const drafts = useRef<Record<string, Fields>>({});
  const edited = useRef<Set<string>>(new Set());

  const load = kind === 'org' ? getOrgTranslations : getQueueTranslations;
  const save = kind === 'org' ? saveOrgTranslation : saveQueueTranslation;

  useEffect(() => {
    let cancelled = false;
    load(id)
      .then((b) => {
        if (cancelled) return;
        setBundle(b);
        setLocale(b.defaultLocale);
        setFields(fieldsFor(b, b.defaultLocale));
        setCoords({ latitude: b.canonical.latitude ?? null, longitude: b.canonical.longitude ?? null });
        drafts.current = {};
        edited.current = new Set();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id, load]);

  const isDefault = bundle ? locale === bundle.defaultLocale : false;

  /** Patch the current language's fields and mark it dirty. */
  function patch(p: Partial<Fields>) {
    setFields((prev) => ({ ...prev, ...p }));
    edited.current.add(locale);
  }

  /** Switch language, stashing the current draft and restoring the next one. */
  function changeLocale(next: string) {
    if (!bundle || next === locale) {
      setOpen(false);
      return;
    }
    drafts.current[locale] = fields;
    setLocale(next);
    setFields(drafts.current[next] ?? fieldsFor(bundle, next));
    setOpen(false);
  }

  /**
   * Map pick (the single location button). The geocoder returns one address
   * (English), so we store it as the canonical/default address — the fallback
   * every language falls back to — and switch the editor there so the owner
   * sees what was set. Per-language localized addresses are typed manually.
   */
  function handleLocationSelect(lat: number, lng: number, a: GeoAddress) {
    if (!bundle) return;
    setCoords({ latitude: lat, longitude: lng });
    const defaultLocale = bundle.defaultLocale;
    drafts.current[locale] = fields;
    setLocale(defaultLocale);
    setFields({
      ...fieldsFor(bundle, defaultLocale),
      address: a.address || '',
      city: a.city || '',
      stateRegion: a.stateRegion || '',
      postcode: a.postcode || '',
      country: a.country || '',
      countryCode: a.countryCode || '',
    });
    edited.current.add(defaultLocale);
  }

  /** Persist every edited language (called by the host screen's Save). */
  async function saveAll() {
    if (!bundle) return;
    const targets: [string, Fields][] = [];
    for (const loc of edited.current) {
      const f = loc === locale ? fields : drafts.current[loc];
      if (f) targets.push([loc, f]);
    }
    if (targets.length === 0) return;

    for (const [loc, f] of targets) {
      const location: TranslationInput = includeLocation
        ? {
            address: f.address,
            city: f.city,
            state_region: f.stateRegion,
            postcode: f.postcode,
            country: f.country,
            country_code: f.countryCode,
            latitude: coords.latitude,
            longitude: coords.longitude,
          }
        : {};
      await save(id, loc, { name: f.name, description: f.description, ...location });
    }

    const fresh = await load(id);
    setBundle(fresh);
    setFields(fieldsFor(fresh, locale));
    setCoords({
      latitude: fresh.canonical.latitude ?? null,
      longitude: fresh.canonical.longitude ?? null,
    });
    drafts.current = {};
    edited.current = new Set();
  }

  useImperativeHandle(ref, () => ({ saveAll }));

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
              data={languages}
              keyExtractor={(item) => item.code}
              style={styles.list}
              renderItem={({ item }) => (
                <Pressable onPress={() => changeLocale(item.code)} style={styles.row}>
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
      <ThemedInput
        value={fields.name}
        onChangeText={(v) => patch({ name: v })}
        placeholder={t('common.name', 'Name')}
      />
      <ThemedInput
        value={fields.description}
        onChangeText={(v) => patch({ description: v })}
        placeholder={t('queue.description', 'Description')}
        multiline
      />
      {includeLocation ? (
        <>
          <ThemedInput
            value={fields.address}
            onChangeText={(v) => patch({ address: v })}
            placeholder={t('org.address', 'Address')}
          />
          <ThemedInput
            value={fields.country}
            onChangeText={(v) => patch({ country: v })}
            placeholder={t('queue.country')}
          />
          <ThemedInput
            value={fields.city}
            onChangeText={(v) => patch({ city: v })}
            placeholder={t('queue.city')}
          />
          <ThemedInput
            value={fields.stateRegion}
            onChangeText={(v) => patch({ stateRegion: v })}
            placeholder={t('queue.stateRegion')}
          />
          <ThemedInput
            value={fields.postcode}
            onChangeText={(v) => patch({ postcode: v })}
            placeholder={t('queue.postcode')}
          />
          <LocationPicker
            latitude={coords.latitude}
            longitude={coords.longitude}
            onLocationSelect={handleLocationSelect}
          />
        </>
      ) : null}
    </ThemedView>
  );
});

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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: 8,
    paddingHorizontal: Spacing.three,
  },
  rowLabel: { flex: 1 },
  list: { maxHeight: 340 },
});
