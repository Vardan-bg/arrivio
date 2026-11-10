import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { LocationPicker } from '@/components/location-picker';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLocale } from '@/contexts/locale';
import { LanguageFlag } from '@/components/language-flag';
import { ApiError } from '@/lib/api-client';
import { waitForAiJob } from '@/lib/api/ai';
import {
  aiTranslateOrg,
  aiTranslateQueue,
  getOrgTranslations,
  getQueueTranslations,
  saveOrgTranslations,
  saveQueueTranslations,
  type TranslationBundle,
  type TranslationSaveEntry,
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

/** A generated draft row as returned in a draft-only job's result. */
type GeneratedRow = Partial<
  Record<'name' | 'description' | 'address' | 'city' | 'state_region' | 'postcode' | 'country' | 'country_code', string>
> & { contentHash?: unknown };

function fieldsFrom(row: GeneratedRow): Fields {
  return {
    name: row.name ?? '',
    description: row.description ?? '',
    address: row.address ?? '',
    city: row.city ?? '',
    stateRegion: row.state_region ?? '',
    postcode: row.postcode ?? '',
    country: row.country ?? '',
    countryCode: row.country_code ?? '',
  };
}

/** Editor fields → the wire shape used for AI sources and saves. */
function contentOf(fields: Fields) {
  return {
    name: fields.name,
    description: fields.description,
    address: fields.address,
    city: fields.city,
    state_region: fields.stateRegion,
    postcode: fields.postcode,
    country: fields.country,
    country_code: fields.countryCode,
  };
}


export type TranslationEditorHandle = { saveAll: () => Promise<void> };

/**
 * Content-language editor for an entity. Pick a language, edit its text; drafts
 * are kept per language so switching does not lose unsaved edits. AI generation
 * is just another way of filling the target language's fields: it translates
 * the current canonical-language draft (unsaved edits included) and returns the
 * text as an unsaved draft — only the host screen's Save persists anything,
 * atomically via the batch endpoint.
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
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMsg, setAiMsg] = useState<string | null>(null);
  /** Unsaved drafts per language (the current one lives in `fields`). */
  const drafts = useRef<Record<string, Fields>>({});
  /** Languages with unsaved edits; Save persists exactly these. */
  const edited = useRef<Set<string>>(new Set());
  /** Draft-only AI job each language's generated text came from (Save origin). */
  const aiJobIds = useRef<Record<string, string>>({});
  /** Per-language edit counter: a generation whose target was edited while the
   *  job ran is discarded instead of overwriting the newer text. */
  const revisions = useRef<Record<string, number>>({});
  /** False after unmount: ends an in-flight generation poll. */
  const alive = useRef(true);
  // Initial content language: the topbar language when it is editable, captured
  // once so a later topbar change never discards unsaved drafts.
  const initialLocaleRef = useRef(
    languages.some((lang) => lang.code === uiLocale) ? uiLocale : null,
  );

  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  const load = kind === 'org' ? getOrgTranslations : getQueueTranslations;
  const saveBatch = kind === 'org' ? saveOrgTranslations : saveQueueTranslations;
  const requestAi = kind === 'org' ? aiTranslateOrg : aiTranslateQueue;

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
        setAiMsg(null);
        drafts.current = {};
        edited.current = new Set();
        aiJobIds.current = {};
        revisions.current = {};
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

  /** Patch the current language's fields, marking it dirty for Save. */
  function patch(p: Partial<Fields>) {
    setFields((prev) => ({ ...prev, ...p }));
    edited.current.add(locale);
    revisions.current[locale] = (revisions.current[locale] ?? 0) + 1;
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

  /** The canonical-language editor state, unsaved edits included — the source
   *  AI generation translates from. */
  function sourceSnapshot(): Fields {
    if (!bundle) return EMPTY;
    return drafts.current[bundle.defaultLocale] ?? fieldsFor(bundle, bundle.defaultLocale);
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

  /**
   * Persist every edited language (called by the host screen's Save). One
   * atomic batch: either all languages land or none — on failure the drafts
   * stay intact for a retry. AI-generated drafts carry the job they came from
   * so the backend can stamp the AI origin.
   */
  async function saveAll() {
    if (!bundle) return;
    const entries: TranslationSaveEntry[] = [];
    for (const loc of edited.current) {
      const f = loc === locale ? fields : drafts.current[loc];
      if (!f) continue;
      const jobId = aiJobIds.current[loc];
      entries.push({
        locale: loc,
        ...contentOf(f),
        ...(includeLocation ? { latitude: coords.latitude, longitude: coords.longitude } : {}),
        ...(jobId ? { aiJobId: jobId } : {}),
      });
    }
    if (entries.length === 0) return;

    await saveBatch(id, entries);

    const fresh = await load(id);
    setBundle(fresh);
    setFields(fieldsFor(fresh, locale));
    setCoords({
      latitude: fresh.canonical.latitude ?? null,
      longitude: fresh.canonical.longitude ?? null,
    });
    setAiMsg(null);
    drafts.current = {};
    edited.current = new Set();
    aiJobIds.current = {};
    revisions.current = {};
  }

  /** Origin label for a translation row. */
  function statusLabel(status: TranslationStatus | undefined): string {
    switch (status) {
      case 'ai':
        return t('translations.statusAi', 'AI translation');
      case 'manual':
        return t('translations.statusManual', 'Edited manually');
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
      case 'manual':
        return t('translations.markerManual', '✎');
      default:
        return null;
    }
  }

  /**
   * Generate the current language as an unsaved draft (one job, shared worker).
   * The job translates the current canonical editor fields — unsaved source
   * edits included — and returns the text in its result; nothing is persisted.
   * A result for a target that was edited while the job ran is discarded.
   */
  async function runAi() {
    if (!bundle || isDefault) return;
    const target = locale;
    setAiBusy(true);
    setAiMsg(null);
    try {
      const revisionAtStart = revisions.current[target] ?? 0;
      const { jobId } = await requestAi(id, {
        locales: [target],
        draftOnly: true,
        source: contentOf(sourceSnapshot()),
      });
      // Entity jobs are small rows and were never the egress problem: keep the
      // snappy 2.5 s poll here (the 10 s default exists for fat locale jobs).
      const job = await waitForAiJob(jobId, {
        intervalMs: 2500,
        stopped: () => !alive.current,
      });
      const result = (job.result ?? {}) as {
        translations?: Record<string, GeneratedRow | undefined>;
      };
      const generated = result.translations?.[target];
      if (!generated) {
        setAiMsg(t('translations.aiSkipped', 'Skipped.'));
        return;
      }
      if ((revisions.current[target] ?? 0) !== revisionAtStart) {
        // The user typed in this language while the job ran: their text wins.
        setAiMsg(
          t(
            'translations.aiDiscarded',
            'You edited this language while it was generating — the result was discarded. Translate again to replace it.',
          ),
        );
        return;
      }
      const generatedFields = fieldsFrom(generated);
      aiJobIds.current[target] = jobId;
      edited.current.add(target);
      // The user may have switched languages while the job ran.
      if (target === locale) setFields(generatedFields);
      else drafts.current[target] = generatedFields;
    } catch (err) {
      if (!alive.current) return; // unmounted: the poll cancellation is not an error
      setAiMsg(
        err instanceof ApiError && err.code === 'translate_limit'
          ? t('translations.aiLimit', 'Weekly AI translation limit reached.')
          : err instanceof ApiError && err.code === 'ai_not_configured'
            ? t('translations.aiNotConfigured', 'AI is not configured on the server.')
            : t('common.error'),
      );
    } finally {
      if (alive.current) setAiBusy(false);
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
        testID="content-locale-trigger"
      >
        <View style={styles.triggerInner}>
          <LanguageFlag code={locale} />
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
                <Pressable
                  onPress={() => changeLocale(item.code)}
                  style={styles.row}
                  testID={`content-locale-${item.code}`}
                >
                  <LanguageFlag code={item.code} />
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
              currentStatus === 'manual'
                ? t('translations.aiRetranslate', 'Re-translate with AI (overwrites manual edits)')
                : t('translations.aiTranslate', 'Translate with AI')
            }
            variant="secondary"
            loading={aiBusy}
            disabled={aiBusy}
            onPress={() => void runAi()}
          />
          {aiMsg ? (
            <ThemedText type="small" themeColor="textSecondary">
              {aiMsg}
            </ThemedText>
          ) : null}
        </>
      ) : null}
      {/*
        While a generation runs, the whole text block is locked: typing into the
        target would only make the incoming result get discarded, and switching
        language would hide the language being generated. Locking makes the card
        read as "work in progress" (the button spinner explains why).
      */}
      <View
        style={[styles.fields, aiBusy ? styles.fieldsLocked : null]}
        pointerEvents={aiBusy ? 'none' : 'auto'}
      >
        <ThemedInput
          value={fields.name}
          onChangeText={(v) => patch({ name: v })}
          placeholder={t('common.name', 'Name')}
          editable={!aiBusy}
        />
        <ThemedInput
          value={fields.description}
          onChangeText={(v) => patch({ description: v })}
          placeholder={t('queue.description', 'Description')}
          multiline
          editable={!aiBusy}
        />
        {includeLocation ? (
          <>
            <ThemedInput
              value={fields.address}
              onChangeText={(v) => patch({ address: v })}
              placeholder={t('org.address', 'Address')}
              editable={!aiBusy}
            />
            <ThemedInput
              value={fields.country}
              onChangeText={(v) => patch({ country: v })}
              placeholder={t('queue.country')}
              editable={!aiBusy}
            />
            <ThemedInput
              value={fields.city}
              onChangeText={(v) => patch({ city: v })}
              placeholder={t('queue.city')}
              editable={!aiBusy}
            />
            <ThemedInput
              value={fields.stateRegion}
              onChangeText={(v) => patch({ stateRegion: v })}
              placeholder={t('queue.stateRegion')}
              editable={!aiBusy}
            />
            <ThemedInput
              value={fields.postcode}
              onChangeText={(v) => patch({ postcode: v })}
              placeholder={t('queue.postcode')}
              editable={!aiBusy}
            />
            <LocationPicker
              latitude={coords.latitude}
              longitude={coords.longitude}
              onLocationSelect={handleLocationSelect}
            />
          </>
        ) : null}
      </View>
    </ThemedView>
  );
});

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  fields: { gap: Spacing.two },
  fieldsLocked: { opacity: 0.6 },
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
