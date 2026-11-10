import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Plus,
  RefreshCw,
  SlidersHorizontal,
} from '@/components/icons';
import { Platform, Pressable, StyleSheet, Switch, TextInput, View, ScrollView } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useLocale } from '@/contexts/locale';
import { useTheme } from '@/hooks/use-theme';
import { waitForAiJob, getLatestLocaleJob, stopLocaleJob, type AiJob } from '@/lib/api/ai';
import {
  addLanguage,
  getLanguageResourceData,
  getLanguageResources,
  partitionGeneratedLocales,
  publishAllLanguageResources,
  requestLocaleTranslations,
  setLanguageEnabled,
  unpublishLanguageResource,
  type LanguageResourceMeta,
} from '@/lib/api/seo-admin';
import { copyText } from '@/lib/clipboard';
import { LanguageFlag } from '@/components/language-flag';
import {
  AdminLanguageTerms,
  type LanguageTermsTarget,
} from '@/components/admin-language-terms';
import { AdminLanguageFix, type LanguageFixTarget } from '@/components/admin-language-fix';

const FILTERS = ['all', 'draft', 'published', 'missing', 'disabled', 'selected'] as const;
type LanguageFilter = (typeof FILTERS)[number];

/** One row and one selection per language, shared by all language operations. */
export function AdminLanguageManager() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { allLanguages, refreshLanguages } = useLocale();
  const [resources, setResources] = useState<LanguageResourceMeta[]>([]);
  const [resourceLoading, setResourceLoading] = useState(true);
  const [resourceError, setResourceError] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<LanguageFilter>('all');
  const [selected, setSelected] = useState<string[]>([]);
  const [useAi, setUseAi] = useState(false);
  const [force, setForce] = useState(false);
  const [generationOptionsOpen, setGenerationOptionsOpen] = useState(false);
  const [bulkMore, setBulkMore] = useState(false);
  const [activeCodes, setActiveCodes] = useState<string[]>([]);
  const [operation, setOperation] = useState<
    'generate' | 'publish' | 'visibility' | 'unpublish' | 'add' | null
  >(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [latestJob, setLatestJob] = useState<AiJob | null>(null);
  const [jobReadError, setJobReadError] = useState(false);
  const [observedAt, setObservedAt] = useState(0);
  const [stopping, setStopping] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  // Mirror for poll callbacks (waitForAiJob loop, refresh interval) so they can
  // request heavy failure details only while the panel is open, without
  // restarting loops on each toggle.
  const diagnosticsOpenRef = useRef(false);
  useEffect(() => {
    diagnosticsOpenRef.current = diagnosticsOpen;
  }, [diagnosticsOpen]);
  const [termsTarget, setTermsTarget] = useState<LanguageTermsTarget | null>(null);
  const [termsPrefill, setTermsPrefill] = useState<string | undefined>(undefined);
  const [fixTarget, setFixTarget] = useState<LanguageFixTarget | null>(null);
  const operationLock = useRef(false);
  const mounted = useRef(true);
  const watchingJob = useRef(false);
  const completedSignature = useRef('');
  const [addOpen, setAddOpen] = useState(false);
  const [lang, setLang] = useState({ code: '', english: '', native: '', flag: '', rtl: false });

  const loadResources = useCallback(async () => {
    setResourceLoading(true);
    try {
      const rows = await getLanguageResources();
      setResources(rows);
      setResourceError(false);
      return rows;
    } catch (error) {
      setResourceError(true);
      throw error;
    } finally {
      setResourceLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadResources().catch(() => {});
  }, [loadResources]);

  useEffect(() => {
    mounted.current = true;
    let disposed = false;
    let reading = false;
    let lastReadAt = 0;
    let active = true;
    const refresh = async () => {
      if (reading || watchingJob.current || Date.now() - lastReadAt < (active ? 5000 : 30000))
        return;
      lastReadAt = Date.now();
      reading = true;
      try {
        const job = await getLatestLocaleJob({ details: diagnosticsOpenRef.current });
        active = job?.status === 'running' || job?.status === 'queued';
        if (!disposed) {
          setLatestJob(job);
          setObservedAt(Date.now());
          setJobReadError(false);
          const progress = job?.result?.progress as
            { completed?: string[]; errors?: Record<string, string> } | undefined;
          setFailed(Object.keys(progress?.errors ?? {}));
          const signature = `${job?.id}:${progress?.completed?.join(',')}`;
          if (progress?.completed?.length && signature !== completedSignature.current) {
            completedSignature.current = signature;
            await loadResources();
          }
        }
      } catch {
        active = true;
        if (!disposed) setJobReadError(true);
      } finally {
        reading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 5000);
    return () => {
      disposed = true;
      mounted.current = false;
      clearInterval(interval);
    };
  }, [loadResources]);
  const jobRunning = latestJob?.status === 'running' || latestJob?.status === 'queued';
  const jobProgress = latestJob?.result?.progress as
    | {
        currentLocale?: string;
        stringsDone?: number;
        stringsTotal?: number;
        completed?: string[];
        errors?: Record<string, string>;
        failures?: Record<
          string,
          Record<
            string,
            {
              category: string;
              issue: string;
              attempts: number;
              providers: { provider: string; model: string | null }[];
            }
          >
        >;
        lastFailure?: { provider: string; reason: string };
        updatedAt?: string;
      }
    | undefined;
  // While a job runs the backend sends a compact failures summary
  // ({ total, categories }) instead of the per-key records; finished jobs send
  // the full per-locale map. Only entries that look like failure records render
  // as rows — the summary's `categories` map must not become a locale row for
  // one poll between opening the panel and the next details=1 response.
  const failureRows = Object.entries(jobProgress?.failures ?? {}).flatMap(([code, failures]) =>
    typeof failures === 'object' && failures !== null
      ? Object.entries(failures).flatMap(([key, failure]) =>
          failure && typeof failure === 'object' && 'category' in failure
            ? [{ code, key, failure }]
            : [],
        )
      : [],
  );
  const failureCategories = failureRows.reduce<Record<string, number>>((counts, row) => {
    counts[row.failure.category] = (counts[row.failure.category] ?? 0) + 1;
    return counts;
  }, {});
  async function stopGeneration() {
    if (!latestJob || stopping) return;
    setStopping(true);
    try {
      await stopLocaleJob(latestJob.id);
      setMessage(t('admin.translationStopping'));
    } catch {
      setMessage(t('common.error'));
    } finally {
      setStopping(false);
    }
  }

  const resourceByCode = new Map(resources.map((resource) => [resource.code, resource]));
  const rows = allLanguages.map((language) => {
    const resource = resourceByCode.get(language.code);
    return {
      ...language,
      resource,
      source: language.code === 'en',
      enabled: language.enabled !== false,
      draft: !!resource && resource.version !== resource.publishedVersion,
      published: !!resource?.publishedVersion,
    };
  });
  const selectedRows = rows.filter((row) => !row.source && selected.includes(row.code));
  const generateCodes = selectedRows.filter((row) => row.enabled).map((row) => row.code);
  const publishCodes = selectedRows
    .filter((row) => row.enabled && row.draft)
    .map((row) => row.code);
  const enableCodes = selectedRows.filter((row) => !row.enabled).map((row) => row.code);
  const disableCodes = selectedRows.filter((row) => row.enabled).map((row) => row.code);
  const retryCodes = rows
    .filter((row) => !row.source && row.enabled && failed.includes(row.code))
    .map((row) => row.code);
  const matchesFilter = (row: (typeof rows)[number], value: LanguageFilter) => {
    switch (value) {
      case 'draft':
        return row.draft;
      case 'published':
        return row.published;
      case 'missing':
        return !row.resource && !row.source;
      case 'disabled':
        return !row.enabled;
      case 'selected':
        return selected.includes(row.code) && !row.source;
      default:
        return true;
    }
  };
  const normalizedQuery = query.trim().toLowerCase();
  const visibleRows = rows.filter(
    (row) =>
      matchesFilter(row, filter) &&
      [row.code, row.nativeName, row.englishName].some((value) =>
        value.toLowerCase().includes(normalizedQuery),
      ),
  );
  const visibleCodes = visibleRows.filter((row) => !row.source).map((row) => row.code);
  const allVisibleSelected =
    visibleCodes.length > 0 && visibleCodes.every((code) => selected.includes(code));
  const hiddenSelected = selectedRows.filter((row) => !visibleCodes.includes(row.code)).length;
  const busy = operation !== null || resourceLoading || resourceError || jobRunning;
  const nameOf = (code: string) =>
    allLanguages.find((language) => language.code === code)?.nativeName ?? code;
  const openTerms = (code: string, prefillSource?: string) => {
    setTermsTarget({ code, name: nameOf(code) });
    setTermsPrefill(prefillSource);
  };
  /** First rejected Latin word of an 'untranslated' failure, e.g. "web" from "…: web, push". */
  const untranslatedTermOf = (issue: string) =>
    issue.match(/^untranslated Latin words: (.+)$/)?.[1]?.split(',')[0]?.trim() || undefined;

  function begin(kind: NonNullable<typeof operation>, codes: string[] = []) {
    if (operationLock.current || resourceLoading || resourceError) return false;
    operationLock.current = true;
    setOperation(kind);
    setActiveCodes(codes);
    setMessage(null);
    return true;
  }
  function finish() {
    operationLock.current = false;
    setOperation(null);
    setActiveCodes([]);
  }

  async function generate(codes: string[]) {
    // Recheck eligibility for row actions and retries as well as bulk actions.
    const eligible = rows
      .filter((row) => !row.source && row.enabled && codes.includes(row.code))
      .map((row) => row.code);
    if (eligible.length === 0 || !begin('generate', eligible)) return;
    try {
      const jobId = await requestLocaleTranslations(eligible, useAi, force);
      setMessage(t('admin.translateQueued'));
      setLatestJob(await getLatestLocaleJob());
      watchingJob.current = true;
      const job = await waitForAiJob(jobId, {
        intervalMs: 5000,
        details: () => diagnosticsOpenRef.current,
        onUpdate: (update) => {
          if (!mounted.current) return;
          setLatestJob(update);
          setObservedAt(Date.now());
          const progress = update.result?.progress as
            { errors?: Record<string, string> } | undefined;
          setFailed(Object.keys(progress?.errors ?? {}));
        },
        timeoutMs: Number.POSITIVE_INFINITY,
        stopped: () => !mounted.current,
      });
      const result = (job.result ?? {}) as {
        files?: Record<string, unknown>;
        errors?: Record<string, string>;
      };
      const failedCodes = Object.keys(result.errors ?? {});
      setFailed((previous) => [
        ...new Set([...previous.filter((code) => !eligible.includes(code)), ...failedCodes]),
      ]);
      const updated = await loadResources();
      const { saved, unchanged } = partitionGeneratedLocales(
        Object.keys(result.files ?? {}),
        updated,
      );
      setMessage(
        [
          failedCodes.length
            ? t('admin.translatePartial', {
                ready: saved.length,
                failed: failedCodes.length,
                codes: failedCodes.map(nameOf).join(', '),
              })
            : saved.length
              ? t('admin.translateSaved', { count: saved.length })
              : null,
          unchanged.length
            ? t('admin.translateUnchanged', { codes: unchanged.map(nameOf).join(', ') })
            : null,
        ]
          .filter(Boolean)
          .join(' · ') || t('common.notFound'),
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t('common.error'));
    } finally {
      watchingJob.current = false;
      void loadResources().catch(() => {});
      finish();
    }
  }

  async function publish(codes: string[]) {
    const eligible = rows
      .filter((row) => !row.source && row.enabled && row.draft && codes.includes(row.code))
      .map((row) => row.code);
    // Never send an empty list: an omitted list means "publish all" to the API.
    if (eligible.length === 0 || !begin('publish', eligible)) return;
    try {
      const published = await publishAllLanguageResources(eligible);
      await Promise.all([loadResources(), refreshLanguages()]);
      setMessage(t('admin.publishedAll', { count: published.length }));
    } catch {
      setMessage(t('common.error'));
    } finally {
      finish();
    }
  }

  async function changeVisibility(codes: string[], enabled: boolean) {
    const eligible = rows
      .filter((row) => !row.source && row.enabled !== enabled && codes.includes(row.code))
      .map((row) => row.code);
    if (eligible.length === 0 || !begin('visibility', eligible)) return;
    const failedCodes: string[] = [];
    try {
      // Each existing endpoint rebuilds the manifest; serialize the bulk updates.
      for (const code of eligible) {
        try {
          await setLanguageEnabled(code, enabled);
        } catch {
          failedCodes.push(code);
        }
      }
      await Promise.all([loadResources(), refreshLanguages()]);
      setMessage(
        failedCodes.length
          ? t('admin.languageBulkFailed', { codes: failedCodes.map(nameOf).join(', ') })
          : t(enabled ? 'admin.languagesEnabled' : 'admin.languagesDisabled', {
              count: eligible.length,
            }),
      );
    } catch {
      setMessage(t('common.error'));
    } finally {
      finish();
    }
  }

  async function unpublish(code: string) {
    if (code === 'en' || !resourceByCode.get(code)?.publishedVersion || !begin('unpublish', [code]))
      return;
    try {
      await unpublishLanguageResource(code);
      await Promise.all([loadResources(), refreshLanguages()]);
      setMessage(t('admin.languageUnpublished', { language: nameOf(code) }));
    } catch {
      setMessage(t('common.error'));
    } finally {
      finish();
    }
  }

  async function download(code: string) {
    try {
      const data = await getLanguageResourceData(code);
      const json = JSON.stringify(data, null, 2);
      if (Platform.OS === 'web') {
        const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = `${code}.json`;
        link.click();
        URL.revokeObjectURL(url);
      } else {
        await copyText(json);
        setMessage(t('admin.translateCopied', { file: `${code}.json` }));
      }
    } catch {
      setMessage(t('common.error'));
    }
  }

  async function createLanguage() {
    if (!begin('add')) return;
    try {
      await addLanguage({
        code: lang.code.trim(),
        englishName: lang.english.trim(),
        nativeName: lang.native.trim(),
        flag: lang.flag.trim() || undefined,
        rtl: lang.rtl,
      });
      await refreshLanguages();
      setLang({ code: '', english: '', native: '', flag: '', rtl: false });
      setAddOpen(false);
    } catch {
      setMessage(t('common.error'));
    } finally {
      finish();
    }
  }

  return (
    <>
      <View style={styles.toolbar}>
        <View style={styles.headingText}>
          <ThemedText style={styles.heading}>{t('admin.languagesHeading')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('admin.languageWorkspaceHint')}
          </ThemedText>
        </View>
        <Button
          title={t('admin.addLanguage')}
          icon={Plus}
          variant="secondary"
          accessibilityRole="button"
          accessibilityState={{ expanded: addOpen }}
          onPress={() => setAddOpen((open) => !open)}
        />
      </View>
      {addOpen ? (
        <ThemedView style={[styles.panel, { borderColor: theme.border }]}>
          <ThemedText type="smallBold">{t('admin.addLanguage')}</ThemedText>
          <View style={styles.toolbar}>
            {(['code', 'english', 'native', 'flag'] as const).map((field) => {
              const label = t(
                `admin.${{ code: 'fieldCode', english: 'fieldEnglish', native: 'fieldNative', flag: 'fieldFlag' }[field]}`,
              );
              return (
                <TextInput
                  key={field}
                  value={lang[field]}
                  onChangeText={(value) => setLang((previous) => ({ ...previous, [field]: value }))}
                  placeholder={label}
                  accessibilityLabel={label}
                  autoCapitalize="none"
                  editable={operation !== 'add'}
                  placeholderTextColor={theme.textSecondary}
                  style={[
                    styles.input,
                    styles.addInput,
                    { color: theme.text, borderColor: theme.border },
                  ]}
                />
              );
            })}
          </View>
          <View style={styles.toolbar}>
            <Switch
              accessibilityLabel={t('admin.rtl')}
              value={lang.rtl}
              disabled={operation === 'add'}
              onValueChange={(rtl) => setLang((previous) => ({ ...previous, rtl }))}
            />
            <ThemedText type="small">{t('admin.rtl')}</ThemedText>
            <Button
              title={t('common.add')}
              accessibilityRole="button"
              loading={operation === 'add'}
              disabled={busy || !lang.code.trim() || !lang.english.trim() || !lang.native.trim()}
              onPress={() => void createLanguage()}
            />
            <Button
              title={t('common.cancel')}
              variant="ghost"
              accessibilityRole="button"
              disabled={operation === 'add'}
              onPress={() => setAddOpen(false)}
            />
          </View>
        </ThemedView>
      ) : null}

      <View style={styles.toolbar}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t('admin.searchLanguages')}
          accessibilityLabel={t('admin.searchLanguages')}
          placeholderTextColor={theme.textSecondary}
          style={[styles.input, styles.search, { color: theme.text, borderColor: theme.border }]}
        />
        <Button
          title={t(useAi ? 'admin.translationAiMode' : 'admin.translationStandardMode')}
          icon={SlidersHorizontal}
          variant="secondary"
          accessibilityRole="button"
          accessibilityLabel={t('admin.translationSettings')}
          accessibilityState={{ expanded: generationOptionsOpen }}
          onPress={() => setGenerationOptionsOpen((open) => !open)}
        />
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={t('admin.forceRegenerate')}
          accessibilityHint={t('admin.forceRegenerateHint')}
          accessibilityState={{ checked: force, disabled: operation === 'generate' }}
          disabled={operation === 'generate'}
          onPress={() => setForce((value) => !value)}
          style={({ pressed }) => [
            styles.forceControl,
            pressed && { backgroundColor: theme.buttonPressedBackground },
          ]}
        >
          <View
            style={[
              styles.forceCheckbox,
              { borderColor: theme.buttonBorder },
              force && { backgroundColor: theme.primary },
            ]}
          >
            <ThemedText style={{ color: theme.textOnPrimary }} accessible={false}>
              {force ? '✓' : ''}
            </ThemedText>
          </View>
          <ThemedText type="small">{t('admin.forceRegenerate')}</ThemedText>
        </Pressable>
        <Button
          title={t('admin.refreshLanguages')}
          icon={RefreshCw}
          variant="ghost"
          accessibilityRole="button"
          disabled={operation !== null || resourceLoading}
          onPress={() => {
            void Promise.all([loadResources(), refreshLanguages()]).catch(() => {});
          }}
        />
      </View>
      {generationOptionsOpen ? (
        <ThemedView style={[styles.panel, { borderColor: theme.border }]}>
          <View style={styles.toolbar}>
            <Switch
              accessibilityLabel={t('admin.useAi')}
              value={useAi}
              disabled={operation === 'generate'}
              onValueChange={setUseAi}
            />
            <ThemedText type="small">{t('admin.useAi')}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
              {t('admin.generationModeHint')}
            </ThemedText>
          </View>
          <ThemedText type="small" themeColor="textSecondary">
            {t('admin.forceRegenerateHint')}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('admin.languageActionHint')}
          </ThemedText>
        </ThemedView>
      ) : null}
      <View style={styles.toolbar}>
        {FILTERS.map((value) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityLabel={t(`admin.languageFilters.${value}`)}
            accessibilityState={{ selected: filter === value }}
            onPress={() => setFilter(value)}
            style={[
              styles.filter,
              { borderColor: theme.buttonBorder },
              filter === value && { backgroundColor: theme.backgroundSelected },
            ]}
          >
            <ThemedText type="small">
              {t(`admin.languageFilters.${value}`)} ·{' '}
              {rows.filter((row) => matchesFilter(row, value)).length}
            </ThemedText>
          </Pressable>
        ))}
      </View>

      <ThemedView style={[styles.workspace, { borderColor: theme.border }]}>
        <View style={styles.selectionBar}>
          <View style={styles.toolbar}>
            <ThemedText type="smallBold">
              {selectedRows.length
                ? t('admin.selectedLanguages', { count: selectedRows.length })
                : t('admin.selectForBulk')}
            </ThemedText>
            {hiddenSelected > 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                {t('admin.hiddenSelectedLanguages', { count: hiddenSelected })}
              </ThemedText>
            ) : null}
            <Button
              title={t(allVisibleSelected ? 'admin.deselectVisible' : 'admin.selectVisible')}
              variant="ghost"
              accessibilityRole="button"
              disabled={visibleCodes.length === 0}
              onPress={() =>
                setSelected((previous) =>
                  allVisibleSelected
                    ? previous.filter((code) => !visibleCodes.includes(code))
                    : [...new Set([...previous, ...visibleCodes])],
                )
              }
            />
            {selectedRows.length > 0 ? (
              <Button
                title={t('admin.clearSelection')}
                variant="ghost"
                accessibilityRole="button"
                onPress={() => setSelected([])}
              />
            ) : null}
          </View>
          {selectedRows.length > 0 ? (
            <>
              <View style={styles.toolbar}>
                <Button
                  title={t('admin.generateSelected', { count: generateCodes.length })}
                  variant="secondary"
                  accessibilityRole="button"
                  loading={operation === 'generate'}
                  disabled={busy || generateCodes.length === 0}
                  onPress={() => void generate(generateCodes)}
                />
                <Button
                  title={t('admin.publishSelected', { count: publishCodes.length })}
                  accessibilityRole="button"
                  loading={operation === 'publish'}
                  disabled={busy || publishCodes.length === 0}
                  onPress={() => void publish(publishCodes)}
                />
                <Button
                  title={t('admin.bulkVisibility')}
                  icon={bulkMore ? ChevronUp : ChevronDown}
                  variant="ghost"
                  accessibilityRole="button"
                  accessibilityState={{ expanded: bulkMore }}
                  disabled={selectedRows.length === 0}
                  onPress={() => setBulkMore((open) => !open)}
                />
              </View>
              {bulkMore && selectedRows.length > 0 ? (
                <View style={styles.toolbar}>
                  <Button
                    title={t('admin.enableSelected', { count: enableCodes.length })}
                    variant="secondary"
                    accessibilityRole="button"
                    disabled={busy || !enableCodes.length}
                    onPress={() => void changeVisibility(enableCodes, true)}
                  />
                  <Button
                    title={t('admin.disableSelected', { count: disableCodes.length })}
                    variant="secondary"
                    accessibilityRole="button"
                    disabled={busy || !disableCodes.length}
                    onPress={() => void changeVisibility(disableCodes, false)}
                  />
                </View>
              ) : null}
              <ThemedText type="small" themeColor="textSecondary">
                {t('admin.languageBulkEligibility')}
              </ThemedText>
            </>
          ) : null}
          {retryCodes.length > 0 ? (
            <Button
              title={t('admin.translateRetryFailed', { count: retryCodes.length })}
              variant="secondary"
              accessibilityRole="button"
              disabled={busy}
              onPress={() => void generate(retryCodes)}
            />
          ) : null}
          {resourceLoading ? (
            <ThemedText accessibilityLiveRegion="polite" type="small">
              {t('common.loading')}
            </ThemedText>
          ) : null}
          {resourceError ? (
            <ThemedText
              accessibilityLiveRegion="polite"
              type="small"
              style={{ color: theme.danger }}
            >
              {t('admin.languageLoadError')}
            </ThemedText>
          ) : null}
          {jobReadError ? (
            <ThemedText style={{ color: theme.danger }}>
              {t('admin.translationStatusUnavailable')}
            </ThemedText>
          ) : null}
          {latestJob ? (
            <View accessibilityLiveRegion="polite" style={{ gap: Spacing.two }}>
              <ThemedText>
                {t('admin.translationJobStatus', {
                  status: latestJob.status,
                  locale: jobProgress?.currentLocale ?? '—',
                  done: jobProgress?.stringsDone ?? 0,
                  total: jobProgress?.stringsTotal ?? 0,
                  completed: jobProgress?.completed?.length ?? 0,
                  languages: latestJob.locales,
                })}
              </ThemedText>
              {jobProgress?.updatedAt ? (
                <ThemedText type="small">
                  {t('admin.translationUpdatedAt', {
                    time: new Date(jobProgress.updatedAt).toLocaleTimeString(),
                  })}
                </ThemedText>
              ) : null}
              {jobRunning &&
              jobProgress?.updatedAt &&
              observedAt - Date.parse(jobProgress.updatedAt) > 3 * 60_000 ? (
                <ThemedText style={{ color: theme.danger }}>
                  {t('admin.translationNoProgress')}
                </ThemedText>
              ) : null}
              {latestJob.error ||
              jobProgress?.lastFailure ||
              Object.keys(jobProgress?.errors ?? {}).length ||
              failureRows.length ? (
                <View style={{ gap: Spacing.two }}>
                  <Button
                    title={t('admin.translationDiagnostics')}
                    variant="secondary"
                    icon={diagnosticsOpen ? ChevronUp : ChevronDown}
                    accessibilityState={{ expanded: diagnosticsOpen }}
                    onPress={() => setDiagnosticsOpen((open) => !open)}
                  />
                  {diagnosticsOpen ? (
                    <ScrollView
                      testID="translation-diagnostics-scroll"
                      nestedScrollEnabled
                      style={{
                        maxHeight: 240,
                        borderWidth: 1,
                        borderColor: theme.border,
                        borderRadius: 8,
                      }}
                      contentContainerStyle={{ gap: Spacing.two, padding: Spacing.two }}
                    >
                      {latestJob.error ? (
                        <ThemedText style={{ color: theme.danger }}>{latestJob.error}</ThemedText>
                      ) : null}
                      {jobProgress?.lastFailure ? (
                        <ThemedText type="small">
                          {jobProgress.lastFailure.provider}: {jobProgress.lastFailure.reason}
                        </ThemedText>
                      ) : null}
                      {failureRows.length ? (
                        <View style={{ gap: Spacing.one }}>
                          <ThemedText type="smallBold">
                            {t('admin.translationUnresolvedStrings')}
                          </ThemedText>
                          <ThemedText type="small" themeColor="textSecondary">
                            {Object.entries(failureCategories)
                              .map(
                                ([category, count]) =>
                                  `${t(`admin.translationFailureCategories.${category}`)}: ${count}`,
                              )
                              .join(' · ')}
                          </ThemedText>
                          {failureRows.map(({ code, key, failure }) => (
                            <View key={`${code}:${key}`} style={{ gap: Spacing.one }}>
                              <ThemedText type="small" style={{ color: theme.danger }}>
                                {nameOf(code)} · {key}: {failure.issue} ·{' '}
                                {t('admin.translationFailureAttempts', {
                                  count: failure.attempts,
                                  provider:
                                    failure.providers[failure.providers.length - 1]?.provider ??
                                    '—',
                                })}
                              </ThemedText>
                              {failure.category === 'untranslated' ? (
                                <Button
                                  title={t('admin.languageTermFix')}
                                  variant="ghost"
                                  accessibilityRole="button"
                                  accessibilityLabel={t('admin.languageTermFix')}
                                  onPress={() => openTerms(code, untranslatedTermOf(failure.issue))}
                                />
                              ) : null}
                            </View>
                          ))}
                        </View>
                      ) : null}
                      {Object.entries(jobProgress?.errors ?? {}).map(([code, reason]) => (
                        <ThemedText key={code} type="small" style={{ color: theme.danger }}>
                          {nameOf(code)}: {reason}
                        </ThemedText>
                      ))}
                    </ScrollView>
                  ) : null}
                </View>
              ) : null}
              {jobRunning ? (
                <Button
                  title={t('admin.stopTranslation')}
                  variant="secondary"
                  disabled={stopping}
                  onPress={() => void stopGeneration()}
                />
              ) : null}
            </View>
          ) : null}
          {message ? (
            <ThemedText accessibilityLiveRegion="polite" type="small">
              {message}
            </ThemedText>
          ) : null}
        </View>

        <View style={styles.list}>
          {visibleRows.map((row) => {
            const checked = selected.includes(row.code) && !row.source;
            const active = activeCodes.includes(row.code);
            return (
              <ThemedView
                key={row.code}
                style={[
                  styles.languageRow,
                  { borderColor: theme.border },
                  checked && { backgroundColor: theme.backgroundSelected },
                ]}
              >
                <View style={styles.rowLayout}>
                  <View style={styles.languageMain}>
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityLabel={t('admin.selectLanguage', { language: row.nativeName })}
                      accessibilityState={{ checked, disabled: row.source }}
                      disabled={row.source}
                      onPress={() =>
                        setSelected((previous) =>
                          checked
                            ? previous.filter((code) => code !== row.code)
                            : [...previous, row.code],
                        )
                      }
                      style={[
                        styles.checkbox,
                        { borderColor: row.source ? theme.border : theme.buttonBorder },
                        checked && { backgroundColor: theme.primary },
                      ]}
                    >
                      <ThemedText
                        style={{ color: checked ? theme.textOnPrimary : theme.textSecondary }}
                      >
                        {checked ? '✓' : row.source ? '—' : ''}
                      </ThemedText>
                    </Pressable>
                    <View style={styles.languageName}>
                      <View style={styles.languageTitle}>
                        <LanguageFlag
                          code={row.code}
                          flag={row.flag}
                          size={24}
                          testID={`language-flag-${row.code}`}
                        />
                        <ThemedText type="smallBold" style={styles.nativeName}>
                          {row.nativeName}
                        </ThemedText>
                      </View>
                      <ThemedText type="small" themeColor="textSecondary">
                        {row.englishName} · {row.code}
                      </ThemedText>
                      <View style={styles.statuses}>
                        {row.resource?.total !== undefined &&
                        row.resource.translated !== undefined &&
                        row.resource.translated < row.resource.total ? (
                          <ThemedText type="small" themeColor="textSecondary">
                            {t('admin.partialLanguageCoverage', {
                              translated: row.resource.translated,
                              total: row.resource.total,
                            })}
                          </ThemedText>
                        ) : null}
                        <ThemedText
                          type="small"
                          style={{ color: row.draft ? theme.primary : theme.textSecondary }}
                        >
                          {t(
                            row.source
                              ? 'admin.languageSource'
                              : row.draft
                                ? 'admin.statusDraft'
                                : row.published
                                  ? 'admin.statusPublished'
                                  : 'admin.languageMissing',
                          )}
                        </ThemedText>
                        {row.draft && row.published ? (
                          <ThemedText type="small" themeColor="textSecondary">
                            · {t('admin.previousPublication')}
                          </ThemedText>
                        ) : null}
                        {failed.includes(row.code) ? (
                          <ThemedText type="small" style={{ color: theme.danger }}>
                            · {t('admin.languageGenerationFailed')}
                          </ThemedText>
                        ) : null}
                        {active ? (
                          <ThemedText accessibilityLiveRegion="polite" type="small">
                            · {t('common.loading')}
                          </ThemedText>
                        ) : null}
                      </View>
                    </View>
                  </View>
                  <View style={styles.rowActions}>
                    {!row.source ? (
                      <>
                        <Button
                          title={t(
                            row.resource
                              ? 'admin.regenerateLanguageAction'
                              : 'admin.generateLanguageAction',
                          )}
                          style={styles.action}
                          variant="secondary"
                          accessibilityRole="button"
                          accessibilityLabel={t('admin.generateLanguage', {
                            language: row.nativeName,
                          })}
                          disabled={busy || !row.enabled}
                          onPress={() => void generate([row.code])}
                        />
                        {row.draft ? (
                          <Button
                            title={t('admin.publishLanguageAction')}
                            style={styles.action}
                            variant="secondary"
                            accessibilityRole="button"
                            accessibilityLabel={t('admin.publishLanguage', {
                              language: row.nativeName,
                            })}
                            disabled={busy || !row.enabled}
                            onPress={() => void publish([row.code])}
                          />
                        ) : null}
                        {row.resource ? (
                          <Button
                            title={t('admin.downloadDraft')}
                            icon={Download}
                            style={styles.action}
                            variant="ghost"
                            accessibilityRole="button"
                            accessibilityLabel={t('admin.downloadLanguage', {
                              language: row.nativeName,
                            })}
                            onPress={() => void download(row.code)}
                          />
                        ) : null}
                        <Button
                          title={t('admin.languageTerms')}
                          style={styles.action}
                          variant="ghost"
                          accessibilityRole="button"
                          accessibilityLabel={t('admin.languageTermsTitle', {
                            language: row.nativeName,
                          })}
                          onPress={() => openTerms(row.code)}
                        />
                        {!row.source &&
                        (row.resource
                          ? (row.resource.translated ?? 0) < (row.resource.total ?? 0)
                          : true) ? (
                          <Button
                            title={t('admin.languageFix')}
                            style={styles.action}
                            variant="ghost"
                            accessibilityRole="button"
                            accessibilityLabel={t('admin.languageFixTitle', {
                              language: row.nativeName,
                            })}
                            onPress={() =>
                              setFixTarget({ code: row.code, name: row.nativeName })
                            }
                          />
                        ) : null}
                        {row.published ? (
                          <Button
                            title={t('admin.unpublish')}
                            style={styles.action}
                            variant="ghost"
                            accessibilityRole="button"
                            accessibilityLabel={t('admin.unpublishLanguage', {
                              language: row.nativeName,
                            })}
                            disabled={busy}
                            onPress={() => void unpublish(row.code)}
                          />
                        ) : null}
                      </>
                    ) : null}
                    <View style={styles.availability}>
                      <ThemedText type="small" themeColor="textSecondary">
                        {t(
                          row.enabled
                            ? 'admin.languageEnabledState'
                            : 'admin.languageDisabledState',
                        )}
                      </ThemedText>
                      <Switch
                        accessibilityLabel={t('admin.enableLanguage', { language: row.nativeName })}
                        accessibilityState={{ disabled: row.source || busy }}
                        value={row.enabled}
                        disabled={row.source || busy}
                        onValueChange={(enabled) => void changeVisibility([row.code], enabled)}
                      />
                    </View>
                  </View>
                </View>
              </ThemedView>
            );
          })}
          {visibleRows.length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('common.notFound')}
            </ThemedText>
          ) : null}
        </View>
      </ThemedView>
      <AdminLanguageTerms
        target={termsTarget}
        prefillSource={termsPrefill}
        onClose={() => {
          setTermsTarget(null);
          setTermsPrefill(undefined);
        }}
      />
      <AdminLanguageFix
        target={fixTarget}
        onClose={() => setFixTarget(null)}
        onSaved={() => void loadResources()}
      />
    </>
  );
}

const styles = StyleSheet.create({
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.one },
  headingText: { flexGrow: 1, flexShrink: 1, flexBasis: 260, gap: 4 },
  heading: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  panel: { padding: Spacing.two, gap: Spacing.one, borderWidth: 1, borderRadius: 12 },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    minHeight: 44,
  },
  search: { flexGrow: 1, flexShrink: 1, flexBasis: 220, minWidth: 0 },
  forceControl: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.one,
    borderRadius: 8,
  },
  forceCheckbox: {
    width: 24,
    height: 24,
    borderWidth: 1,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addInput: { flexGrow: 1, flexShrink: 1, flexBasis: 160, minWidth: 0 },
  filter: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 40,
    justifyContent: 'center',
  },
  hint: { flexGrow: 1, flexShrink: 1, flexBasis: 220 },
  workspace: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  selectionBar: { padding: Spacing.two, gap: Spacing.one },
  list: { paddingBottom: Spacing.one },
  languageRow: { borderTopWidth: 1, padding: Spacing.two, gap: Spacing.one },
  rowLayout: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two },
  languageMain: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 280,
    minWidth: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.one,
  },
  checkbox: {
    width: 44,
    height: 44,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  languageName: { flexGrow: 1, flexShrink: 1, flexBasis: 180, minWidth: 0, gap: 2 },
  statuses: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  availability: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    marginStart: 'auto',
  },
  rowActions: {
    maxWidth: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: Spacing.one,
  },
  action: { paddingHorizontal: Spacing.two },
  languageTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },

  nativeName: { flexShrink: 1 },
});
