import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Switch, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, Stack, router } from 'expo-router';
import { lhref } from '@/lib/i18n/href';
import { useTranslation } from 'react-i18next';
import * as Clipboard from 'expo-clipboard';

import { Button } from '@/components/button';
import { RefreshableScrollView } from '@/components/refreshable';
import { Segmented } from '@/components/segmented';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useRefresh } from '@/hooks/use-refresh';
import { useAuth } from '@/contexts/auth';
import { useLocale } from '@/contexts/locale';
import {
  useLocaleTranslationJob,
  type LocaleTranslatorStatus,
} from '@/hooks/use-locale-translation-job';
import {
  addLanguage,
  getLanguageResourceData,
  getLanguageResources,
  getSeoCatalog,
  publishAllLanguageResources,
  requestLocaleTranslations,
  setIndexable,
  setLanguageEnabled,
  stopLocaleTranslations,
  unpublishLanguageResource,
  type LanguageResourceMeta,
  type SeoCatalogItem,
  type SeoPageType,
} from '@/lib/api/seo-admin';

const PAGE_SIZE = 20;
const TYPES: (SeoPageType | 'all')[] = ['all', 'static', 'organization', 'queue', 'event'];

/** Admin-only: control whether each public page is eligible for indexing. */
export default function SeoAdminScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { profile, isLoading } = useAuth();
  const { allLanguages, refreshLanguages, locale: currentLocale } = useLocale();

  const [items, setItems] = useState<SeoCatalogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [q, setQ] = useState('');
  const [type, setType] = useState<SeoPageType | 'all'>('all');
  const [loading, setLoading] = useState(true);
  /** SEO tools and language tools live in separate tabs. */
  const [tab, setTab] = useState<'indexing' | 'languages'>('indexing');
  const [lang, setLang] = useState({ code: '', english: '', native: '', flag: '', rtl: false });
  const [adding, setAdding] = useState(false);

  const [selected, setSelected] = useState<string[]>([]);
  const translation = useLocaleTranslationJob(!!profile?.is_admin);
  const translating = translation.busy;
  /** Off (default): dedicated text-translation APIs only — no AI tokens. */
  const [useAi, setUseAi] = useState(false);
  /** Off (default): reuse validated translations for identical path + source. */
  const [forceTranslate, setForceTranslate] = useState(false);
  const [stopping, setStopping] = useState(false);
  /** Locales from the last run that failed (finished ones stay publishable). */
  const failed = Object.keys(
    (translation.job?.result?.errors ??
      (translation.job?.result?.progress as { errors?: Record<string, string> } | undefined)
        ?.errors ??
      {}) as Record<string, string>,
  );
  const [translateMsg, setTranslateMsg] = useState<string | null>(null);
  /** Stored drafts from the server (survive a refresh). */
  const [resources, setResources] = useState<LanguageResourceMeta[]>([]);
  /** Drafts checked for the next publish. */
  const [publishSelection, setPublishSelection] = useState<string[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [publishMsg, setPublishMsg] = useState<string | null>(null);
  const [savingLanguage, setSavingLanguage] = useState<string | null>(null);

  const translatable = allLanguages.filter((l) => l.code !== 'en' && l.enabled !== false);
  const allSelected = translatable.length > 0 && selected.length === translatable.length;

  const nameOf = (code: string) => allLanguages.find((l) => l.code === code)?.nativeName ?? code;
  const translatorLabel = (translator: LocaleTranslatorStatus) =>
    [
      translator.provider,
      translator.model,
      translator.locale ? nameOf(translator.locale) : null,
      translator.chunk ? t('admin.translationPart', { number: translator.chunk }) : null,
    ]
      .filter(Boolean)
      .join(' · ');

  /** Stored draft for a language code (undefined = never generated). */
  const resourceOf = (code: string) => resources.find((r) => r.code === code);

  const fieldPlaceholders: Record<'code' | 'english' | 'native' | 'flag', string> = {
    code: t('admin.fieldCode', 'code, e.g. hy'),
    english: t('admin.fieldEnglish', 'English name'),
    native: t('admin.fieldNative', 'Native name'),
    flag: t('admin.fieldFlag', 'flag, 1 emoji (e.g. 🇦🇲)'),
  };

  const loadResources = useCallback(async () => {
    const rows = await getLanguageResources();
    setResources(rows);
    // Default the publish selection to everything with unpublished changes.
    setPublishSelection(rows.filter((r) => r.version !== r.publishedVersion).map((r) => r.code));
    return rows;
  }, []);

  useEffect(() => {
    if (!profile?.is_admin) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadResources().catch(() => {});
  }, [profile?.is_admin, loadResources]);

  function togglePublish(code: string) {
    const resource = resourceOf(code);
    // Published drafts are not selectable — a language only re-enters the
    // publish list when a new draft version exists.
    if (resource && resource.version === resource.publishedVersion) return;
    setPublishSelection((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    );
  }

  function toggleLocale(code: string) {
    setSelected((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  }

  const completedKey = translation.completed.join(',');
  const translationId = translation.job?.id;
  const translationStatus = translation.job?.status;
  useEffect(() => {
    if (!translationId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadResources().catch(() => {});
  }, [translationId, translationStatus, completedKey, loadResources]);

  useEffect(() => {
    if (translation.job?.status !== 'cancelled') return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTranslateMsg(
      t(
        'admin.translateStopped',
        'Stopped. Completed chunks are saved; start again with Ignore cache off to resume.',
      ),
    );
  }, [translation.job?.status, t]);

  async function runTranslate(locales: string[] = selected) {
    if (locales.length === 0 || translating) return;
    setTranslateMsg(null);
    try {
      await translation.start(() => requestLocaleTranslations(locales, useAi, forceTranslate));
    } catch {
      setTranslateMsg(t('common.error'));
    }
  }

  async function stopTranslate() {
    const id = translation.job?.id;
    if (!id || stopping || !translating) return;
    setStopping(true);
    setTranslateMsg(t('admin.translateStopping'));
    try {
      await stopLocaleTranslations(id);
    } catch {
      setTranslateMsg(t('common.error'));
    } finally {
      setStopping(false);
    }
  }

  /** Download one stored draft (works after refresh; data comes from PG). */
  async function downloadResource(code: string) {
    try {
      const data = await getLanguageResourceData(code);
      const json = JSON.stringify(data, null, 2);
      if (Platform.OS === 'web') {
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${code}.json`;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        await Clipboard.setStringAsync(json);
        setPublishMsg(t('admin.translateCopied', { file: `${code}.json` }));
      }
    } catch {
      setPublishMsg(t('common.error'));
    }
  }

  /** Publish the checked drafts (one manifest rebuild server-side). */
  async function publishSelected() {
    if (publishSelection.length === 0) return;
    setPublishing(true);
    setPublishMsg(null);
    try {
      const codes = await publishAllLanguageResources(publishSelection);
      setPublishMsg(t('admin.publishedAll', { count: codes.length }));
      await loadResources();
      await refreshLanguages();
    } catch {
      setPublishMsg(t('common.error'));
    } finally {
      setPublishing(false);
    }
  }

  async function changeLanguageEnabled(code: string, enabled: boolean) {
    setSavingLanguage(code);
    setPublishMsg(null);
    try {
      await setLanguageEnabled(code, enabled);
      await Promise.all([loadResources(), refreshLanguages()]);
      setPublishMsg(
        t(enabled ? 'admin.languageEnabled' : 'admin.languageDisabled', {
          language: nameOf(code),
        }),
      );
    } catch {
      setPublishMsg(t('common.error'));
    } finally {
      setSavingLanguage(null);
    }
  }

  async function unpublishResource(code: string) {
    setSavingLanguage(code);
    setPublishMsg(null);
    try {
      await unpublishLanguageResource(code);
      await Promise.all([loadResources(), refreshLanguages()]);
      setPublishMsg(t('admin.languageUnpublished', { language: nameOf(code) }));
    } catch {
      setPublishMsg(t('common.error'));
    } finally {
      setSavingLanguage(null);
    }
  }

  const load = useCallback(
    async (nextOffset = offset, silent = false) => {
      if (!silent) setLoading(true);
      try {
        const { items: rows, total: count } = await getSeoCatalog({
          q: q || undefined,
          pageType: type === 'all' ? undefined : type,
          limit: PAGE_SIZE,
          offset: nextOffset,
        });
        setItems(rows);
        setTotal(count);
        setOffset(nextOffset);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [offset, q, type],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, type]);

  const { refreshing, onRefresh } = useRefresh(
    useCallback(() => load(offset, true), [load, offset]),
  );

  if (isLoading) return null;
  if (!profile?.is_admin) return <Redirect href={'/' as never} />;

  async function toggle(item: SeoCatalogItem) {
    const next = !item.isIndexable;
    setItems((prev) => prev.map((r) => (r.id === item.id ? { ...r, isIndexable: next } : r)));
    try {
      await setIndexable(item.pageType, item.id, next);
    } catch {
      setItems((prev) => prev.map((r) => (r.id === item.id ? { ...r, isIndexable: !next } : r)));
    }
  }

  const canPrev = offset > 0;
  const canNext = offset + PAGE_SIZE < total;

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: t('admin.seoTitle', 'Search indexing') }} />
      <RefreshableScrollView
        contentContainerStyle={styles.scroll}
        refreshing={refreshing}
        onRefresh={onRefresh}
      >
        <Segmented
          options={[
            { value: 'indexing', label: t('admin.tabIndexing', 'Indexing') },
            { value: 'languages', label: t('admin.tabLanguages', 'Languages') },
          ]}
          value={tab}
          onChange={setTab}
        />
        <Button
          title={t('discoverability.title')}
          variant="secondary"
          onPress={() => router.push(lhref('/admin/discoverability') as never)}
        />

        {tab === 'indexing' ? (
          <>
            <View style={styles.filters}>
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder="Search"
                placeholderTextColor={theme.textSecondary}
                style={[styles.search, { color: theme.text, borderColor: theme.border }]}
              />
              <View style={styles.chips}>
                {TYPES.map((value) => (
                  <Pressable
                    key={value}
                    onPress={() => setType(value)}
                    style={[
                      styles.chip,
                      { borderColor: theme.border },
                      type === value && { backgroundColor: theme.backgroundSelected },
                    ]}
                  >
                    <ThemedText type="small">{value}</ThemedText>
                  </Pressable>
                ))}
              </View>
            </View>

            {items.length === 0 ? (
              <ThemedView style={styles.center}>
                <ThemedText>{loading ? t('common.loading') : t('common.notFound')}</ThemedText>
              </ThemedView>
            ) : (
              items.map((item) => (
                <ThemedView
                  key={`${item.pageType}:${item.id}`}
                  style={[styles.row, { borderColor: theme.border }]}
                >
                  <View style={styles.rowText}>
                    <ThemedText type="smallBold">{item.name}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {item.pageType} · {item.path}
                    </ThemedText>
                  </View>
                  <Switch
                    value={item.isIndexable}
                    disabled={!item.toggleable}
                    onValueChange={() => toggle(item)}
                  />
                </ThemedView>
              ))
            )}

            <View style={styles.pager}>
              <Button
                title="‹"
                variant="secondary"
                disabled={!canPrev}
                onPress={() => load(offset - PAGE_SIZE)}
              />
              <ThemedText type="small">
                {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} / {total}
              </ThemedText>
              <Button
                title="›"
                variant="secondary"
                disabled={!canNext}
                onPress={() => load(offset + PAGE_SIZE)}
              />
            </View>
          </>
        ) : null}

        {tab === 'languages' ? (
          <>
            <ThemedView style={[styles.card, { borderColor: theme.border }]}>
              <ThemedText type="smallBold">{t('admin.addLanguage', 'Add language')}</ThemedText>
              <View style={styles.langRow}>
                {(['code', 'english', 'native', 'flag'] as const).map((field) => (
                  <TextInput
                    key={field}
                    value={lang[field]}
                    onChangeText={(v) => setLang((prev) => ({ ...prev, [field]: v }))}
                    placeholder={fieldPlaceholders[field]}
                    autoCapitalize="none"
                    placeholderTextColor={theme.textSecondary}
                    style={[styles.langInput, { color: theme.text, borderColor: theme.border }]}
                  />
                ))}
              </View>
              <View style={styles.langRow}>
                <ThemedText type="small">{t('admin.rtl', 'Right-to-left')}</ThemedText>
                <Switch
                  value={lang.rtl}
                  onValueChange={(v) => setLang((prev) => ({ ...prev, rtl: v }))}
                />
                <Button
                  title={t('common.add')}
                  loading={adding}
                  disabled={!lang.code || !lang.english || !lang.native}
                  onPress={async () => {
                    setAdding(true);
                    try {
                      await addLanguage({
                        code: lang.code,
                        englishName: lang.english,
                        nativeName: lang.native,
                        flag: lang.flag || undefined,
                        rtl: lang.rtl,
                      });
                      setLang({ code: '', english: '', native: '', flag: '', rtl: false });
                      await refreshLanguages();
                    } finally {
                      setAdding(false);
                    }
                  }}
                />
              </View>
            </ThemedView>

            <ThemedView style={[styles.card, { borderColor: theme.border }]}>
              <ThemedText type="smallBold">
                {t('admin.languageAvailability', 'Language availability')}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t(
                  'admin.languageAvailabilityHint',
                  'Disabling hides the language from the public app and removes it from the next SEO export. Published files stay stored so it can be re-enabled.',
                )}
              </ThemedText>
              {allLanguages.map((language) => (
                <View key={language.code} style={styles.langRow}>
                  <View style={styles.rowText}>
                    <ThemedText type="smallBold">
                      {[language.flag, language.nativeName].filter(Boolean).join(' ')}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {language.code} ·{' '}
                      {language.enabled === false
                        ? t('admin.languageDisabledState', 'Disabled')
                        : t('admin.languageEnabledState', 'Enabled')}
                    </ThemedText>
                  </View>
                  <Switch
                    value={language.enabled !== false}
                    disabled={language.code === 'en' || savingLanguage === language.code}
                    onValueChange={(value) => void changeLanguageEnabled(language.code, value)}
                  />
                </View>
              ))}
            </ThemedView>

            <ThemedView style={[styles.card, { borderColor: theme.border }]}>
              <ThemedText type="smallBold">{t('admin.translateTitle', 'Translate UI')}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t(
                  'admin.translateHint',
                  'Generate AI drafts for the selected languages — saved automatically; publish to make them live in the app.',
                )}
              </ThemedText>
              <View style={styles.chips}>
                <Pressable
                  onPress={() => setSelected(allSelected ? [] : translatable.map((l) => l.code))}
                  style={[styles.chip, { borderColor: theme.primary }]}
                >
                  <ThemedText type="small" style={{ color: theme.primary }}>
                    {allSelected
                      ? t('admin.clearAll', 'Clear')
                      : t('admin.selectAll', 'Select all')}
                  </ThemedText>
                </Pressable>
                {translatable.map((l) => {
                  const draft = resourceOf(l.code);
                  const isDraft = draft !== undefined && draft.version !== draft.publishedVersion;
                  return (
                    <Pressable
                      key={l.code}
                      onPress={() => toggleLocale(l.code)}
                      style={[
                        styles.chip,
                        {
                          borderColor: l.code === currentLocale ? theme.primary : theme.border,
                        },
                        selected.includes(l.code) && { backgroundColor: theme.backgroundSelected },
                        failed.includes(l.code) && { borderColor: theme.danger },
                      ]}
                    >
                      <ThemedText type="small">
                        {[l.flag, l.nativeName].filter(Boolean).join(' ')}
                      </ThemedText>
                      {selected.includes(l.code) ? (
                        <ThemedText type="small" style={{ color: theme.primary }}>
                          ✓
                        </ThemedText>
                      ) : null}
                      {translation.completed.includes(l.code) ? (
                        <ThemedText type="small">✓ {t('admin.translationReady')}</ThemedText>
                      ) : isDraft ? (
                        <ThemedText type="small" style={{ color: theme.primary }}>
                          ●
                        </ThemedText>
                      ) : draft ? (
                        <ThemedText type="small" themeColor="textSecondary">
                          ✓
                        </ThemedText>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
              <ThemedText type="small" accessibilityLiveRegion="polite">
                {translation.job?.status === 'failed'
                  ? t('common.error')
                  : translation.error
                    ? t('admin.translationStatusRetry')
                    : translation.job
                      ? t('admin.translationProgress', {
                          ready: translation.completed.length,
                          total: translation.job.locales,
                          failed: failed.length,
                          language: translation.currentLocale
                            ? nameOf(translation.currentLocale)
                            : '',
                        })
                      : ''}
              </ThemedText>
              {translation.chunkProgress ? (
                <ThemedText type="small" accessibilityLiveRegion="polite">
                  {t('admin.translationChunks', {
                    language: translation.currentLocale ? nameOf(translation.currentLocale) : '',
                    done: translation.chunkProgress.chunksDone,
                    total: translation.chunkProgress.chunksTotal,
                    strings: translation.chunkProgress.stringsDone,
                    allStrings: translation.chunkProgress.stringsTotal,
                  })}
                </ThemedText>
              ) : null}
              {translation.deferredChunks.length ? (
                <ThemedText type="small" accessibilityLiveRegion="polite">
                  {t('admin.translationDeferred', {
                    parts: translation.deferredChunks.join(', '),
                    strings: translation.deferredStrings,
                  })}
                </ThemedText>
              ) : null}
              {translation.retryingParts ? (
                <ThemedText type="small" accessibilityLiveRegion="polite">
                  {t('admin.translationRetryingParts')}
                </ThemedText>
              ) : null}
              {translation.currentTranslator ? (
                <ThemedText type="small" accessibilityLiveRegion="polite">
                  {t('admin.translationCurrentTranslator', {
                    translator: translatorLabel(translation.currentTranslator),
                  })}
                </ThemedText>
              ) : null}
              {translation.lastTranslator ? (
                <ThemedText type="small" accessibilityLiveRegion="polite">
                  {t('admin.translationLastTranslator', {
                    translator: translatorLabel(translation.lastTranslator),
                  })}
                </ThemedText>
              ) : null}
              <View style={styles.langRow}>
                <ThemedText type="small">{t('admin.useAi', 'Use AI')}</ThemedText>
                <Switch value={useAi} onValueChange={setUseAi} />
                <Button
                  title={t('admin.translateGenerate', 'Generate translation')}
                  accessibilityLabel={t('admin.translateGenerate', 'Generate translation')}
                  accessibilityState={{
                    disabled: translating || selected.length === 0,
                    busy: translating,
                  }}
                  loading={translating}
                  disabled={translating || selected.length === 0}
                  onPress={() => void runTranslate()}
                />
                {translating && (
                  <Button
                    title={
                      stopping
                        ? t('admin.translateStopping', 'Stopping…')
                        : t('admin.stopTranslate', 'Stop')
                    }
                    variant="secondary"
                    loading={stopping}
                    disabled={stopping}
                    onPress={() => void stopTranslate()}
                  />
                )}
                {failed.length > 0 && (
                  <Button
                    title={t('admin.translateRetryFailed', { count: failed.length })}
                    variant="secondary"
                    loading={translating}
                    disabled={translating}
                    onPress={() => void runTranslate(failed)}
                  />
                )}
              </View>
              <ThemedText type="small" themeColor="textSecondary">
                {t(
                  'admin.useAiHint',
                  'On: AI first; Google/Azure only for strings still failing after AI retries. Off: Google/Azure only, without AI.',
                )}
              </ThemedText>
              <View style={styles.langRow}>
                <ThemedText type="small">
                  {t('admin.ignoreCache', 'Ignore cache (translate from scratch)')}
                </ThemedText>
                <Switch
                  value={forceTranslate}
                  onValueChange={setForceTranslate}
                  disabled={translating}
                />
              </View>
              <ThemedText type="small" themeColor="textSecondary">
                {t(
                  'admin.ignoreCacheHint',
                  'On: translate the selected languages from scratch, ignoring the cache and saved checkpoints. Off: reuse the cache and resume a stopped job from its saved chunks.',
                )}
              </ThemedText>

              <ThemedText type="smallBold">{t('admin.draftsTitle', 'Drafts')}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t(
                  'admin.draftsHint',
                  'Saved in the database (survives refresh). Publish to make them live; ⬇ downloads a backup copy.',
                )}
              </ThemedText>
              {resources.length === 0 ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('admin.noDrafts', 'No generated translations yet.')}
                </ThemedText>
              ) : (
                <View style={styles.draftsGrid}>
                  {resources.map((r) => {
                    const published = r.publishedVersion === r.version;
                    const checked = !published && publishSelection.includes(r.code);
                    return (
                      <Pressable
                        key={r.code}
                        onPress={() => togglePublish(r.code)}
                        style={[
                          styles.draftCard,
                          { borderColor: theme.border },
                          published && { opacity: 0.65 },
                        ]}
                      >
                        <ThemedText>{published ? '✓' : checked ? '☑' : '☐'}</ThemedText>
                        <View style={styles.rowText}>
                          <ThemedText type="smallBold">{nameOf(r.code)}</ThemedText>
                          <ThemedText type="small" themeColor="textSecondary">
                            {published
                              ? t('admin.statusPublished', 'Published')
                              : t('admin.statusDraft', 'Draft')}
                            {' · '}
                            {r.version.slice(0, 8)}
                          </ThemedText>
                        </View>
                        <Pressable onPress={() => void downloadResource(r.code)} hitSlop={8}>
                          <ThemedText type="small">⬇</ThemedText>
                        </Pressable>
                        {published && r.code !== 'en' ? (
                          <Pressable
                            onPress={() => void unpublishResource(r.code)}
                            hitSlop={8}
                            disabled={savingLanguage === r.code}
                          >
                            <ThemedText type="small" style={{ color: theme.danger }}>
                              {t('admin.unpublish', 'Unpublish')}
                            </ThemedText>
                          </Pressable>
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
              )}
              <Button
                title={t('admin.publishSelected', { count: publishSelection.length })}
                variant="secondary"
                loading={publishing}
                disabled={publishing || publishSelection.length === 0}
                onPress={() => void publishSelected()}
              />
              {(publishMsg ?? translateMsg) && (
                <ThemedText type="small" themeColor="textSecondary">
                  {publishMsg ?? translateMsg}
                </ThemedText>
              )}
            </ThemedView>
          </>
        ) : null}
      </RefreshableScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: Spacing.three, gap: Spacing.two, ...contentColumn() },
  filters: { gap: Spacing.two },
  search: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  center: { padding: Spacing.three, alignItems: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.two,
    gap: Spacing.two,
  },
  rowText: { flex: 1, gap: 2 },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  card: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  langRow: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center', flexWrap: 'wrap' },
  draftsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  draftCard: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 200,
    minWidth: 140,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: 8,
    padding: Spacing.two,
  },
  langInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    minWidth: 90,
    flex: 1,
  },
});
