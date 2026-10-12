import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { FlatList, Image, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { LocationPicker } from '@/components/location-picker';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLocale } from '@/contexts/locale';
import { flagUrl } from '@/lib/i18n/flags';
import { ApiError } from '@/lib/api-client';
import { waitForAiJob } from '@/lib/api/ai';
import {
  aiTranslateOrg,
  aiTranslateQueue,
  getOrgTranslations,
  getQueueTranslations,
  saveOrgTranslation,
  saveQueueTranslation,
  type TranslationBundle,
  type TranslationInput,
  type TranslationStatus,
} from '@/lib/api/translations';
import { translateGeoAddress, type GeoAddress } from '@/lib/geocode';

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
  const { locale: uiLocale, languages } = useLocale();
  const [bundle, setBundle] = useState<TranslationBundle | null>(null);
  const [locale, setLocale] = useState('en');
  const [fields, setFields] = useState<Fields>(EMPTY);
  // Coordinates are canonical (one value for the entity), not per language.
  const [coords, setCoords] = useState<{ latitude: number | null; longitude: number | null }>({
    latitude: null,
    longitude: null,
  });
  const [open, setOpen] = useState(false);
  /** Unsaved edits exist for the current language (blocks AI translate). */
  const [dirty, setDirty] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMsg, setAiMsg] = useState<string | null>(null);
  const drafts = useRef<Record<string, Fields>>({});
  const edited = useRef<Set<string>>(new Set());
  // Initial content language: the topbar language when it is editable, captured
  // once so a later topbar change never discards unsaved drafts.
  const initialLocaleRef = useRef(
    languages.some((lang) => lang.code === uiLocale) ? uiLocale : null,
  );

  const load = kind === 'org' ? getOrgTranslations : getQueueTranslations;
  const save = kind === 'org' ? saveOrgTranslation : saveQueueTranslation;

  useEffect(() => {
    let cancelled = false;
    load(id)
      .then((b) => {
        if (cancelled) return;
        const start = initialLocaleRef.current ?? b.defaultLocale;
        setBundle(b);
        setLocale(start);
        setFields(fieldsFor(b, start));
        setCoords({
          latitude: b.canonical.latitude ?? null,
          longitude: b.canonical.longitude ?? null,
        });
        setDirty(false);
        setAiMsg(null);
        drafts.current = {};
        edited.current = new Set();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id, load]);

  const isDefault = bundle ? locale === bundle.defaultLocale : false;
  const currentRow =
    bundle && !isDefault ? bundle.translations.find((x) => x.locale === locale) : null;
  const currentStatus = currentRow?.status;

  /** Patch the current language's fields and mark it dirty. */
  function patch(p: Partial<Fields>) {
    setFields((prev) => ({ ...prev, ...p }));
    edited.current.add(locale);
    setDirty(true);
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
   * Map pick (the single location button). The geocoder returns one English
   * address; it is translated into the language currently being edited and
   * merged into the fields (the editor never jumps to another language). The
   * coordinates are canonical, so they always target the entity row. Merging
   * into the live fields is deliberate: a stale server snapshot here used to
   * resurrect text the user had just cleared.
   */
  async function handleLocationSelect(lat: number, lng: number, a: GeoAddress) {
    if (!bundle) return;
    setCoords({ latitude: lat, longitude: lng });
    const localized = await translateGeoAddress(a, locale);
    patch({
      address: localized.address || '',
      city: localized.city || '',
      stateRegion: localized.stateRegion || '',
      postcode: localized.postcode || '',
      country: localized.country || '',
      countryCode: localized.countryCode || '',
    });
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
    setDirty(false);
    setAiMsg(null);
    drafts.current = {};
    edited.current = new Set();
  }

  /** Lifecycle label for a translation row (the current language). */
  function statusLabel(status: TranslationStatus | undefined): string {
    switch (status) {
      case 'ai':
        return t('translations.statusAi', 'AI translation');
      case 'ai_outdated':
        return t('translations.statusAiOutdated', 'AI translation · source changed');
      case 'manual':
        return t('translations.statusManual', 'Edited manually');
      case 'manual_outdated':
        return t('translations.statusManualOutdated', 'Edited manually · source changed');
      default:
        return t('translations.statusMissing', 'No translation yet');
    }
  }

  /** Compact marker shown next to each language in the picker. */
  function markerFor(code: string): string | null {
    if (!bundle || code === bundle.defaultLocale) return null;
    const row = bundle.translations.find((x) => x.locale === code);
    switch (row?.status) {
      case 'ai':
        return t('translations.markerAi', 'AI');
      case 'ai_outdated':
        return t('translations.markerAiOutdated', 'AI!');
      case 'manual':
        return t('translations.markerManual', '✎');
      case 'manual_outdated':
        return t('translations.markerManualOutdated', '✎!');
      default:
        return null;
    }
  }

  /**
   * Queue an AI translation of the current language (one job, shared worker).
   * A manually edited row is only overwritten with the explicit re-translate
   * button; the job result is applied server-side, then the bundle is reloaded.
   */
  async function runAi() {
    if (!bundle || isDefault) return;
    setAiBusy(true);
    setAiMsg(null);
    try {
      const overwrite = currentStatus === 'manual' || currentStatus === 'manual_outdated';
      const { jobId } =
        kind === 'org'
          ? await aiTranslateOrg(id, { locales: [locale], overwrite })
          : await aiTranslateQueue(id, { locales: [locale], overwrite });
      const job = await waitForAiJob(jobId);
      const result = (job.result ?? {}) as {
        applied?: string[];
        skipped?: { locale: string; reason: string }[];
      };
      const fresh = await load(id);
      setBundle(fresh);
      setFields(fieldsFor(fresh, locale));
      setCoords({
        latitude: fresh.canonical.latitude ?? null,
        longitude: fresh.canonical.longitude ?? null,
      });
      setDirty(false);
      drafts.current = {};
      edited.current = new Set();
      const skip = result.skipped?.find((entry) => entry.locale === locale);
      if (skip?.reason === 'manual_edits') {
        setAiMsg(
          t(
            'translations.aiSkippedManual',
            'Skipped: this translation was edited manually. Re-translate to overwrite it.',
          ),
        );
      } else if (!result.applied?.includes(locale)) {
        setAiMsg(t('translations.aiSkipped', 'Skipped.'));
      }
    } catch (err) {
      setAiMsg(
        err instanceof ApiError && err.code === 'translate_limit'
          ? t('translations.aiLimit', 'Weekly AI translation limit reached.')
          : err instanceof ApiError && err.code === 'ai_not_configured'
            ? t('translations.aiNotConfigured', 'AI is not configured on the server.')
            : t('common.error'),
      );
    } finally {
      setAiBusy(false);
    }
  }

  useImperativeHandle(ref, () => ({ saveAll }));

  return (
    <ThemedView style={[styles.card, { borderColor: theme.border }]}>
      <ThemedText type="smallBold">{t('translations.title', 'Content language')}</ThemedText>
      <Pressable
        onPress={() => setOpen(true)}
        disabled={aiBusy}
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
              extraData={bundle}
              keyExtractor={(item) => item.code}
              style={styles.list}
              renderItem={({ item }) => (
                <Pressable onPress={() => changeLocale(item.code)} style={styles.row}>
                  <Flag code={item.code} />
                  <ThemedText style={styles.rowLabel}>{item.nativeName}</ThemedText>
                  {markerFor(item.code) ? (
                    <ThemedText type="small" themeColor="textSecondary">
                      {markerFor(item.code)}
                    </ThemedText>
                  ) : null}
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
          : statusLabel(currentStatus)}
      </ThemedText>
      {!isDefault ? (
        <>
          <Button
            title={
              currentStatus === 'manual' || currentStatus === 'manual_outdated'
                ? t('translations.aiRetranslate', 'Re-translate with AI (overwrites manual edits)')
                : t('translations.aiTranslate', 'Translate with AI')
            }
            variant="secondary"
            loading={aiBusy}
            disabled={dirty || aiBusy}
            onPress={() => void runAi()}
          />
          {dirty ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('translations.aiSaveFirst', 'Save your edits first.')}
            </ThemedText>
          ) : null}
          {aiMsg ? (
            <ThemedText type="small" themeColor="textSecondary">
              {aiMsg}
            </ThemedText>
          ) : null}
        </>
      ) : null}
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
  sheet: {
    width: 260,
    maxHeight: 420,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: Spacing.two,
  },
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
