import { useCallback, useEffect, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Switch, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  Clock3,
  Globe2,
  Play,
  Plus,
  RefreshCw,
  Settings2,
} from 'lucide-react-native';
import { Button } from './button';
import { ThemedInput } from './themed-input';
import { ThemedText } from './themed-text';
import { ThemedView } from './themed-view';
import { ExternalLink } from './external-link';
import { AdminEditorialJournal } from './admin-editorial-journal';
import { EditorialContent } from './editorial-content';
import { EditorialProcessingTimes } from './editorial-processing-times';
import { useTheme } from '@/hooks/use-theme';
import { Spacing } from '@/constants/theme';
import {
  getEditorialAdmin,
  getEditorialEvents,
  editorialAdminWrite,
  type EditorialAdminData,
} from '@/lib/api/editorial';
import {
  EDITORIAL_FIELDS,
  editorialAttemptEstimate,
  editorialIsOutdated,
  halfYearEnd,
  formatEditorialDate,
  type EditorialCountry,
} from '@/lib/editorial';

type Tab = 'overview' | 'library' | 'countries' | 'sources' | 'ai' | 'journal';
const TABS: Tab[] = ['overview', 'library', 'countries', 'sources', 'ai', 'journal'];
type Event = EditorialAdminData['events'][number];
const PROVIDERS: Record<string, string> = {
  groq: 'Groq',
  gemini: 'Google Gemini',
  openrouter: 'OpenRouter',
  mistral: 'Mistral',
  cohere: 'Cohere',
  nvidia: 'NVIDIA',
  zai: 'Z.ai',
};

function EditorDialog({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const theme = useTheme();
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <SafeAreaView style={[styles.dialog, { backgroundColor: theme.background }]}>
          <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function Panel({
  title,
  subtitle,
  action,
  children,
}: {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <ThemedView style={[styles.panel, { borderColor: theme.border }]}>
      {title || action ? (
        <View style={styles.between}>
          <View style={styles.grow}>
            {title ? <ThemedText type="smallBold">{title}</ThemedText> : null}
            {subtitle ? (
              <ThemedText type="small" themeColor="textSecondary">
                {subtitle}
              </ThemedText>
            ) : null}
          </View>
          {action}
        </View>
      ) : null}
      {children}
    </ThemedView>
  );
}
function CountrySelect({
  label,
  value,
  onChange,
  countries,
  emptyLabel,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  countries: EditorialCountry[];
  emptyLabel: string;
}) {
  const [query, setQuery] = useState(() => countries.find((c) => c.code === value)?.name ?? '');
  const choices =
    query && !value
      ? countries
          .filter((c) => `${c.code} ${c.name}`.toLowerCase().includes(query.toLowerCase()))
          .slice(0, 5)
      : [];
  return (
    <View style={{ gap: Spacing.one }}>
      <ThemedInput
        label={label}
        accessibilityLabel={label}
        placeholder={emptyLabel}
        value={query}
        onChangeText={(v) => {
          setQuery(v);
          onChange('');
        }}
      />
      {choices.map((c) => (
        <Button
          key={c.code}
          variant="ghost"
          title={c.name}
          onPress={() => {
            onChange(c.code);
            setQuery(c.name);
          }}
        />
      ))}
      {value ? (
        <Button
          variant="ghost"
          title={emptyLabel}
          onPress={() => {
            onChange('');
            setQuery('');
          }}
        />
      ) : null}
    </View>
  );
}

export function AdminEditorial() {
  const { t } = useTranslation();
  const theme = useTheme();
  const width = useWindowDimensions().width;
  const wide = width >= 1100;
  const [data, setData] = useState<EditorialAdminData | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [revision, setRevision] = useState(0);
  const [daily, setDaily] = useState('2'),
    [runCountry, setRunCountry] = useState('');
  const [countrySearch, setCountrySearch] = useState(''),
    [countryPage, setCountryPage] = useState(0),
    [selectedCountry, setSelectedCountry] = useState<EditorialCountry | null>(null);
  const [quota, setQuota] = useState(''),
    [locales, setLocales] = useState('');
  const [sourceForm, setSourceForm] = useState(false),
    [sourceName, setSourceName] = useState(''),
    [sourceUrl, setSourceUrl] = useState(''),
    [sourceCountry, setSourceCountry] = useState('');
  const [sourceLanguage, setSourceLanguage] = useState('');
  const [aiForm, setAiForm] = useState(false),
    [provider, setProvider] = useState('groq'),
    [model, setModel] = useState(''),
    [key, setKey] = useState('');
  const [search, setSearch] = useState(''),
    [query, setQuery] = useState(''),
    [status, setStatus] = useState('all'),
    [page, setPage] = useState(0);
  const [events, setEvents] = useState<Event[]>([]),
    [eventTotal, setEventTotal] = useState(0),
    [libraryLoading, setLibraryLoading] = useState(false);
  const [editing, setEditing] = useState<Event | null>(null),
    [editLocale, setEditLocale] = useState('en'),
    [editTitle, setEditTitle] = useState(''),
    [sentences, setSentences] = useState('');
  const [metadata, setMetadata] = useState<Record<string, string>>({}),
    [showContext, setShowContext] = useState(false);
  const [editCategory, setEditCategory] = useState('other');
  const load = useCallback(async () => {
    const value = await getEditorialAdmin();
    setData(value);
    setDaily(String(value.settings.attempts_per_day ?? value.settings.daily_limit));
  }, []);
  useEffect(() => {
    let alive = true;
    void getEditorialAdmin()
      .then((value) => {
        if (alive) {
          setData(value);
          setDaily(String(value.settings.attempts_per_day ?? value.settings.daily_limit));
        }
      })
      .catch(() => {
        if (alive) setError(t('common.error'));
      });
    return () => {
      alive = false;
    };
  }, [t]);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    if (tab !== 'library') return;
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch progress for the selected library query
    setLibraryLoading(true);
    void getEditorialEvents({ q: query, status, offset: page * 20 })
      .then((result) => {
        if (alive) {
          setEvents(result.events);
          setEventTotal(result.total);
          setLibraryLoading(false);
        }
      })
      .catch(() => {
        if (alive) {
          setError(t('common.error'));
          setLibraryLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [tab, query, status, page, revision, t]);
  async function write(path: string, body: unknown, method: 'POST' | 'PATCH' | 'DELETE' = 'PATCH') {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await editorialAdminWrite(path, body, method);
      if (path === 'run') {
        const run = result as { status: string; reason?: string };
        setNotice(
          `${t(`editorial.runStatus.${run.status}`)}${run.reason ? ` · ${t(`editorial.runReason.${run.reason}`, t('common.error'))}` : ''}`,
        );
      } else setNotice(t('editorial.ui.saved'));
      await load();
      setRevision((n) => n + 1);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.error'));
      return false;
    } finally {
      setBusy(false);
    }
  }
  function edit(event: Event, locale = 'en') {
    const draft =
      editing?.id === event.id
        ? {
            ...event,
            category: editCategory,
            translations: {
              ...event.translations,
              [editLocale]: {
                title: editTitle,
                sentences: sentences.split('\n').filter(Boolean),
                ...Object.fromEntries(Object.entries(metadata).filter(([, value]) => value.trim())),
              },
            },
          }
        : event;
    const text = draft.translations[locale];
    setEditing(draft);
    setEditLocale(locale);
    setEditCategory(draft.category);
    setEditTitle(text.title);
    setSentences(text.sentences.join('\n'));
    setShowContext(false);
    setMetadata(
      Object.fromEntries(EDITORIAL_FIELDS.map((field) => [field, String(text[field] ?? '')])),
    );
  }
  function draftChanges(event: Event) {
    return {
      category: editCategory,
      translations: {
        ...event.translations,
        [editLocale]: {
          title: editTitle,
          sentences: sentences.split('\n').filter(Boolean),
          ...Object.fromEntries(Object.entries(metadata).filter(([, value]) => value.trim())),
        },
      },
    };
  }
  if (!data)
    return (
      <Panel>
        <ThemedText>{error || t('common.loading')}</ThemedText>
      </Panel>
    );
  const limit = Number(daily),
    validLimit = Number.isInteger(limit) && limit >= 1 && limit <= 100;
  const estimate = editorialAttemptEstimate(
    data.countries,
    validLimit ? limit : 0,
    data.cycle?.ends_on ?? halfYearEnd(new Date().toISOString().slice(0, 10)),
    data.settings.auto_pace ?? false,
  );
  const total = data.countries.filter((c) => c.enabled).reduce((sum, c) => sum + c.quota, 0),
    completed = total - estimate.remaining;
  const filteredCountries = data.countries.filter((c) =>
    `${c.code} ${c.name}`.toLowerCase().includes(countrySearch.toLowerCase()),
  );
  const activeModels = data.providers.filter((p) => p.enabled).length;
  const ready = activeModels > 0 || data.settings.use_system_models;
  const saveCountry = async () => {
    if (
      selectedCountry &&
      (await write(`countries/${selectedCountry.code}`, {
        quota: Number(quota),
        locales: locales
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      }))
    )
      setSelectedCountry(null);
  };
  const statusText = (value: string) => t(`editorial.ui.status.${value}`, value);
  return (
    <View style={styles.root}>
      <View style={styles.between}>
        <ThemedText type="small" themeColor="textSecondary" style={styles.grow}>
          {t('editorial.ui.intro')}
        </ThemedText>
        <Button
          variant="ghost"
          icon={RefreshCw}
          title={t('editorial.admin.refresh')}
          disabled={busy}
          onPress={() => void load().catch(() => setError(t('common.error')))}
        />
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabs}
      >
        {TABS.map((value) => (
          <Button
            key={value}
            variant={tab === value ? 'primary' : 'ghost'}
            title={t(`editorial.ui.tabs.${value}`)}
            onPress={() => setTab(value)}
          />
        ))}
      </ScrollView>
      {error ? (
        <Panel>
          <ThemedText accessibilityRole="alert">{error}</ThemedText>
        </Panel>
      ) : null}
      {notice ? (
        <ThemedText accessibilityLiveRegion="polite" type="small" themeColor="textSecondary">
          {notice}
        </ThemedText>
      ) : null}
      {tab === 'overview' ? (
        <>
          <View style={styles.grid}>
            {[
              { label: t('editorial.ui.completed'), value: `${completed} / ${total}` },
              { label: t('editorial.ui.remaining'), value: String(estimate.remaining) },
              {
                label: t('editorial.ui.coverage'),
                value: String(data.countries.filter((c) => c.enabled).length),
              },
            ].map((stat) => (
              <View
                key={stat.label}
                style={[
                  styles.stat,
                  { borderColor: theme.border },
                  width < 600 && styles.compactStat,
                ]}
              >
                <ThemedText type="small" themeColor="textSecondary">
                  {stat.label}
                </ThemedText>
                <ThemedText type="subtitle" style={width < 600 ? styles.compactValue : undefined}>
                  {stat.value}
                </ThemedText>
              </View>
            ))}
          </View>
          <Panel
            title={t('editorial.ui.schedule')}
            action={
              <View style={styles.row}>
                <ThemedText
                  type="smallBold"
                  themeColor={data.settings.enabled ? 'primary' : 'textSecondary'}
                >
                  {t(data.settings.enabled ? 'editorial.ui.running' : 'editorial.ui.paused')}
                </ThemedText>
                <Switch
                  accessibilityLabel={t('editorial.admin.enabled')}
                  value={data.settings.enabled}
                  disabled={busy}
                  onValueChange={(v) => void write('settings', { enabled: v })}
                />
              </View>
            }
          >
            <ThemedText type="small" themeColor="textSecondary">
              {t('editorial.ui.scheduleHint')}
            </ThemedText>
            {data.cycle ? (
              <ThemedText type="smallBold">
                {t('editorial.ui.window', {
                  from: formatEditorialDate(data.cycle.starts_on, 'en'),
                  to: formatEditorialDate(data.cycle.ends_on, 'en'),
                })}
              </ThemedText>
            ) : null}
            <View style={styles.between}>
              <View style={styles.grow}>
                <ThemedText type="smallBold">{t('editorial.ui.autoPace')}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('editorial.ui.autoPaceHint', { count: estimate.recommended })}
                </ThemedText>
              </View>
              <Switch
                accessibilityLabel={t('editorial.ui.autoPace')}
                value={data.settings.auto_pace ?? false}
                disabled={busy}
                onValueChange={(v) => void write('settings', { auto_pace: v })}
              />
            </View>
            <ThemedText type="small">
              {t('editorial.ui.effectivePace', {
                count: estimate.effective,
                days: estimate.daysLeft,
              })}
            </ThemedText>
            <View style={styles.formRow}>
              <View style={{ width: 180 }}>
                <ThemedInput
                  label={t('editorial.admin.daily')}
                  accessibilityLabel={t('editorial.admin.daily')}
                  value={daily}
                  onChangeText={setDaily}
                  keyboardType="number-pad"
                />
              </View>
              <View style={styles.grow}>
                <ThemedText type="smallBold" testID="editorial-estimate">
                  {t('editorial.admin.estimate', {
                    days: estimate.days ?? '—',
                    count: estimate.remaining,
                  })}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('editorial.admin.estimateHint')}
                </ThemedText>
              </View>
              <Button
                title={t('common.save')}
                disabled={
                  busy ||
                  !validLimit ||
                  limit === (data.settings.attempts_per_day ?? data.settings.daily_limit)
                }
                onPress={() => void write('settings', { attempts_per_day: limit })}
              />
            </View>
          </Panel>
          <View style={[styles.columns, !wide && styles.column]}>
            <View style={styles.flex}>
              <Panel title={t('editorial.ui.testTitle')} subtitle={t('editorial.ui.testHint')}>
                <CountrySelect
                  label={t('editorial.country')}
                  value={runCountry}
                  onChange={setRunCountry}
                  countries={data.countries}
                  emptyLabel={t('editorial.ui.nextCountry')}
                />
                {!ready ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('editorial.ui.needModel')}
                  </ThemedText>
                ) : null}
                <View style={styles.rowWrap}>
                  <Button
                    icon={Play}
                    title={t('editorial.admin.previewOne')}
                    loading={busy}
                    disabled={busy || !ready}
                    onPress={() =>
                      void write(
                        'run',
                        { preview: true, ...(runCountry ? { country: runCountry } : {}) },
                        'POST',
                      )
                    }
                  />
                  <Button
                    variant="secondary"
                    title={t('editorial.admin.publishOne')}
                    disabled={busy || !ready}
                    onPress={() =>
                      void write(
                        'run',
                        { preview: false, ...(runCountry ? { country: runCountry } : {}) },
                        'POST',
                      )
                    }
                  />
                </View>
                {busy ? (
                  <ThemedText type="small" accessibilityLiveRegion="polite">
                    {t('editorial.ui.working')}
                  </ThemedText>
                ) : null}
              </Panel>
            </View>
            <View style={styles.flex}>
              <Panel title={t('editorial.ui.setup')}>
                <View style={styles.between}>
                  <View style={styles.row}>
                    <Globe2 size={18} color={theme.textSecondary} />
                    <ThemedText type="small">
                      {t('editorial.ui.sourceCount', {
                        count: data.sources.filter((s) => s.enabled).length,
                      })}
                    </ThemedText>
                  </View>
                  <Button
                    variant="ghost"
                    title={t('editorial.ui.manage')}
                    onPress={() => setTab('sources')}
                  />
                </View>
                <View style={styles.between}>
                  <View style={styles.row}>
                    <Settings2 size={18} color={theme.textSecondary} />
                    <ThemedText type="small">
                      {t(
                        activeModels
                          ? 'editorial.ui.customModels'
                          : data.settings.use_system_models
                            ? 'editorial.ui.systemReady'
                            : 'editorial.ui.noModels',
                        { count: activeModels },
                      )}
                    </ThemedText>
                  </View>
                  <Button
                    variant="ghost"
                    title={t('editorial.ui.manage')}
                    onPress={() => setTab('ai')}
                  />
                </View>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('editorial.ui.freeHint')}
                </ThemedText>
              </Panel>
            </View>
          </View>
          <Panel title={t('editorial.admin.runs')}>
            {!data.runs.length ? (
              <ThemedText type="small" themeColor="textSecondary">
                {t('editorial.ui.noRuns')}
              </ThemedText>
            ) : (
              data.runs.slice(0, 5).map((run) => (
                <View key={run.id} style={[styles.activity, { borderColor: theme.border }]}>
                  <View style={styles.row}>
                    {run.status === 'published' ? (
                      <CheckCircle2 size={17} color={theme.primary} />
                    ) : (
                      <Clock3 size={17} color={theme.textSecondary} />
                    )}
                    <ThemedText type="small">
                      {data.countries.find((c) => c.code === run.country_code)?.name ??
                        run.country_code}
                    </ThemedText>
                  </View>
                  <View style={styles.activityText}>
                    <ThemedText type="smallBold">
                      {t(`editorial.runStatus.${run.status}`, run.status)}
                    </ThemedText>
                    {run.reason ? (
                      <ThemedText type="small" themeColor="textSecondary">
                        {t(`editorial.runReason.${run.reason}`, t('common.error'))}
                      </ThemedText>
                    ) : null}
                  </View>
                </View>
              ))
            )}
          </Panel>
        </>
      ) : null}
      {tab === 'countries' ? (
        <>
          <Panel title={t('editorial.admin.countries')} subtitle={t('editorial.ui.countryHint')}>
            <ThemedInput
              label={t('editorial.admin.countrySearch')}
              accessibilityLabel={t('editorial.admin.countrySearch')}
              value={countrySearch}
              onChangeText={(v) => {
                setCountrySearch(v);
                setCountryPage(0);
              }}
            />
            {filteredCountries.slice(countryPage * 15, countryPage * 15 + 15).map((c) => (
              <View key={c.code} style={[styles.countryRow, { borderColor: theme.border }]}>
                <View style={styles.grow}>
                  <ThemedText type="smallBold">{c.name}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {c.locales.join(' · ')}
                    {c.enabled ? '' : ` · ${t('editorial.ui.paused')}`}
                  </ThemedText>
                </View>
                <ThemedText type="small">
                  {c.published_count} / {c.quota}
                </ThemedText>
                <Button
                  variant="ghost"
                  title={t('common.edit')}
                  disabled={busy}
                  onPress={() => {
                    setSelectedCountry(c);
                    setQuota(String(c.quota));
                    setLocales(c.locales.join(', '));
                  }}
                />
              </View>
            ))}
            <View style={styles.between}>
              <Button
                variant="ghost"
                title={t('admin.previousPage')}
                disabled={!countryPage}
                onPress={() => setCountryPage((p) => p - 1)}
              />
              <ThemedText type="small">
                {countryPage + 1} / {Math.max(1, Math.ceil(filteredCountries.length / 15))}
              </ThemedText>
              <Button
                variant="ghost"
                title={t('admin.nextPage')}
                disabled={(countryPage + 1) * 15 >= filteredCountries.length}
                onPress={() => setCountryPage((p) => p + 1)}
              />
            </View>
          </Panel>
          {selectedCountry ? (
            <EditorDialog onClose={() => setSelectedCountry(null)}>
              <Panel
                title={selectedCountry.name}
                action={
                  <Button
                    variant="ghost"
                    title={t('common.cancel')}
                    onPress={() => setSelectedCountry(null)}
                  />
                }
              >
                <View style={styles.columns}>
                  <View style={styles.flex}>
                    <ThemedInput
                      label={t('editorial.admin.quota')}
                      value={quota}
                      onChangeText={setQuota}
                      keyboardType="number-pad"
                    />
                  </View>
                  <View style={styles.flex}>
                    <ThemedInput
                      label={t('editorial.admin.locales')}
                      value={locales}
                      onChangeText={setLocales}
                    />
                  </View>
                </View>
                <View style={styles.rowWrap}>
                  <Button
                    title={t('common.save')}
                    disabled={
                      busy ||
                      !Number.isInteger(Number(quota)) ||
                      Number(quota) < 1 ||
                      Number(quota) > 20
                    }
                    onPress={() => void saveCountry()}
                  />
                  <Button
                    variant="secondary"
                    title={t(
                      selectedCountry.enabled ? 'editorial.admin.pause' : 'editorial.admin.resume',
                    )}
                    disabled={busy}
                    onPress={() =>
                      void (async () => {
                        if (
                          await write(`countries/${selectedCountry.code}`, {
                            enabled: !selectedCountry.enabled,
                          })
                        )
                          setSelectedCountry({
                            ...selectedCountry,
                            enabled: !selectedCountry.enabled,
                          });
                      })()
                    }
                  />
                  <Button
                    variant="ghost"
                    title={t('editorial.ui.testCountry')}
                    onPress={() => {
                      setRunCountry(selectedCountry.code);
                      setTab('overview');
                    }}
                  />
                </View>
              </Panel>
            </EditorDialog>
          ) : null}
        </>
      ) : null}
      {tab === 'sources' ? (
        <>
          <Panel
            title={t('editorial.admin.sources')}
            subtitle={t('editorial.ui.freeHint')}
            action={
              <Button
                icon={Plus}
                title={t('editorial.admin.addSource')}
                onPress={() => setSourceForm(true)}
              />
            }
          >
            {!data.sources.length ? (
              <ThemedText>{t('editorial.ui.noSources')}</ThemedText>
            ) : (
              data.sources.map((source) => (
                <View key={source.id} style={[styles.sourceRow, { borderColor: theme.border }]}>
                  <View style={styles.grow}>
                    <ThemedText type="smallBold">{source.label}</ThemedText>
                    {source.language_code ? (
                      <ThemedText type="small">{source.language_code}</ThemedText>
                    ) : null}
                    {(data.scores ?? [])
                      .filter((score) => score.source_id === source.id)
                      .slice(0, 4)
                      .map((score) => (
                        <ThemedText
                          key={score.country_code + score.language_code}
                          type="small"
                          themeColor="textSecondary"
                        >
                          {t('editorial.ui.sourceScore', {
                            country: score.country_code,
                            language: score.language_code,
                            score: score.score,
                            success: score.successes,
                            failed: score.failures,
                          })}
                        </ThemedText>
                      ))}
                    <ThemedText type="small" themeColor="textSecondary">
                      {source.country_code
                        ? data.countries.find((c) => c.code === source.country_code)?.name
                        : t('editorial.admin.international')}{' '}
                      ·{' '}
                      {t(
                        source.last_result === 'ok'
                          ? 'editorial.ui.checked'
                          : source.last_result
                            ? 'editorial.ui.checkFailed'
                            : 'editorial.ui.notChecked',
                      )}
                    </ThemedText>
                    <ExternalLink href={source.url as never}>
                      <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                        {source.url}
                      </ThemedText>
                    </ExternalLink>
                  </View>
                  <Switch
                    accessibilityLabel={source.label}
                    value={source.enabled}
                    disabled={busy}
                    onValueChange={(v) => void write(`sources/${source.id}`, { enabled: v })}
                  />
                  <Button
                    variant="ghost"
                    title={t('common.delete')}
                    disabled={busy}
                    onPress={() => void write(`sources/${source.id}`, {}, 'DELETE')}
                  />
                </View>
              ))
            )}
          </Panel>
          {sourceForm ? (
            <Panel title={t('editorial.admin.addSource')}>
              <ThemedInput
                label={t('editorial.admin.sourceLabel')}
                value={sourceName}
                onChangeText={setSourceName}
              />
              <ThemedInput
                label={t('editorial.ui.pageUrl')}
                value={sourceUrl}
                onChangeText={setSourceUrl}
                autoCapitalize="none"
              />
              <ThemedInput
                label={t('editorial.ui.sourceLanguage')}
                value={sourceLanguage}
                onChangeText={setSourceLanguage}
                autoCapitalize="none"
                placeholder="en"
              />
              <CountrySelect
                label={t('editorial.country')}
                value={sourceCountry}
                onChange={setSourceCountry}
                countries={data.countries}
                emptyLabel={t('editorial.admin.international')}
              />
              <View style={styles.row}>
                <Button
                  title={t('editorial.admin.addSource')}
                  disabled={busy || !sourceName.trim() || !sourceUrl.trim()}
                  onPress={() =>
                    void (async () => {
                      if (
                        await write(
                          'sources',
                          {
                            label: sourceName,
                            url: sourceUrl,
                            ...(sourceCountry ? { country: sourceCountry } : {}),
                            ...(sourceLanguage.trim() ? { language: sourceLanguage.trim() } : {}),
                          },
                          'POST',
                        )
                      ) {
                        setSourceForm(false);
                        setSourceName('');
                        setSourceUrl('');
                      }
                    })()
                  }
                />
                <Button
                  variant="ghost"
                  title={t('common.cancel')}
                  onPress={() => setSourceForm(false)}
                />
              </View>
            </Panel>
          ) : null}
        </>
      ) : null}
      {tab === 'ai' ? (
        <>
          <Panel
            title={t('editorial.ui.systemTitle')}
            subtitle={t('editorial.admin.systemHint')}
            action={
              <Switch
                accessibilityLabel={t('editorial.admin.system')}
                value={data.settings.use_system_models}
                disabled={busy}
                onValueChange={(v) => void write('settings', { use_system_models: v })}
              />
            }
          >
            <ThemedText type="small" themeColor="textSecondary">
              {t('editorial.ui.systemHint')}
            </ThemedText>
          </Panel>
          <Panel
            title={t('editorial.admin.providers')}
            subtitle={t('editorial.ui.keyHint')}
            action={
              <Button
                icon={Plus}
                title={t('editorial.admin.addProvider')}
                onPress={() => setAiForm(true)}
              />
            }
          >
            {!data.providers.length ? (
              <ThemedText type="small" themeColor="textSecondary">
                {t('editorial.ui.noConnections')}
              </ThemedText>
            ) : (
              data.providers.map((connection) => (
                <View key={connection.id} style={[styles.sourceRow, { borderColor: theme.border }]}>
                  <View style={styles.grow}>
                    <ThemedText type="smallBold">
                      {PROVIDERS[connection.provider] ?? connection.provider}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {connection.model} · ••••••••
                    </ThemedText>
                  </View>
                  <Switch
                    value={connection.enabled}
                    disabled={busy}
                    accessibilityLabel={`${connection.provider} ${t('editorial.admin.enabled')}`}
                    onValueChange={(v) => void write(`providers/${connection.id}`, { enabled: v })}
                  />
                  <Button
                    variant="ghost"
                    title={t('common.delete')}
                    disabled={busy}
                    onPress={() => void write(`providers/${connection.id}`, {}, 'DELETE')}
                  />
                </View>
              ))
            )}
          </Panel>
          {aiForm ? (
            <Panel title={t('editorial.admin.addProvider')}>
              <ThemedText type="small">{t('editorial.admin.provider')}</ThemedText>
              <View style={styles.rowWrap}>
                {data.providerOptions.map((value) => (
                  <Button
                    key={value}
                    variant={provider === value ? 'primary' : 'secondary'}
                    title={PROVIDERS[value] ?? value}
                    onPress={() => setProvider(value)}
                  />
                ))}
              </View>
              <ThemedInput
                label={t('editorial.admin.model')}
                value={model}
                onChangeText={setModel}
                autoCapitalize="none"
              />
              <ThemedInput
                label={t('editorial.admin.key')}
                value={key}
                onChangeText={setKey}
                secureTextEntry
                autoCapitalize="none"
              />
              <View style={styles.row}>
                <Button
                  title={t('editorial.admin.addProvider')}
                  disabled={busy || !key.trim() || !model.trim()}
                  onPress={() =>
                    void (async () => {
                      if (
                        await write(
                          'providers',
                          { provider, model, key, priority: data.providers.length },
                          'POST',
                        )
                      ) {
                        setKey('');
                        setModel('');
                        setAiForm(false);
                      }
                    })()
                  }
                />
                <Button
                  variant="ghost"
                  title={t('common.cancel')}
                  onPress={() => {
                    setKey('');
                    setAiForm(false);
                  }}
                />
              </View>
            </Panel>
          ) : null}
        </>
      ) : null}
      {tab === 'journal' ? <AdminEditorialJournal /> : null}
      {tab === 'library' ? (
        <>
          <Panel title={t('editorial.ui.libraryTitle')} subtitle={t('editorial.ui.libraryHint')}>
            <ThemedInput
              label={t('editorial.ui.searchEvents')}
              accessibilityLabel={t('editorial.ui.searchEvents')}
              value={search}
              onChangeText={setSearch}
            />
            <View style={styles.rowWrap}>
              {['all', 'draft', 'published', 'attention', 'disabled'].map((value) => (
                <Button
                  key={value}
                  variant={status === value ? 'primary' : 'ghost'}
                  title={statusText(value)}
                  onPress={() => {
                    setStatus(value);
                    setPage(0);
                  }}
                />
              ))}
            </View>
            {libraryLoading ? (
              <ThemedText type="small">{t('common.loading')}</ThemedText>
            ) : !events.length ? (
              <ThemedText type="small" themeColor="textSecondary">
                {t('editorial.empty')}
              </ThemedText>
            ) : (
              events.map((event) => (
                <View key={event.id} style={[styles.eventRow, { borderColor: theme.border }]}>
                  <View style={styles.grow}>
                    <ThemedText type="smallBold">{event.translations.en.title}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {data.countries.find((c) => c.code === event.country_code)?.name} ·{' '}
                      {formatEditorialDate(event.facts.start, 'en')}
                    </ThemedText>
                    <EditorialProcessingTimes timings={event.processing_timings} />
                    {event.warnings.includes('outdated') || editorialIsOutdated(event) ? (
                      <ThemedText type="smallBold" themeColor="warning">
                        {t('editorial.outdated')}
                      </ThemedText>
                    ) : null}
                    {event.warnings.length ? (
                      <ThemedText type="small" themeColor="textSecondary">
                        {t('editorial.ui.attentionCount', { count: event.warnings.length })}
                      </ThemedText>
                    ) : null}
                  </View>
                  <ThemedText type="small">{statusText(event.status)}</ThemedText>
                  <Button
                    variant="secondary"
                    title={event.published_at ? t('common.view', 'View') : t('common.edit')}
                    onPress={() => edit(event)}
                  />
                </View>
              ))
            )}
            <View style={styles.between}>
              <Button
                variant="ghost"
                title={t('admin.previousPage')}
                disabled={!page || libraryLoading}
                onPress={() => setPage((p) => p - 1)}
              />
              <ThemedText type="small">
                {page + 1} / {Math.max(1, Math.ceil(eventTotal / 20))}
              </ThemedText>
              <Button
                variant="ghost"
                title={t('admin.nextPage')}
                disabled={(page + 1) * 20 >= eventTotal || libraryLoading}
                onPress={() => setPage((p) => p + 1)}
              />
            </View>
          </Panel>
          {editing ? (
            <EditorDialog onClose={() => setEditing(null)}>
              <Panel
                title={editing.translations.en.title}
                action={
                  <Button
                    variant="ghost"
                    title={t('common.cancel')}
                    onPress={() => setEditing(null)}
                  />
                }
              >
                <EditorialProcessingTimes timings={editing.processing_timings} />
                {editorialIsOutdated(editing) && !editing.warnings.includes('outdated') ? (
                  <ThemedText type="smallBold" themeColor="warning">
                    {t('editorial.outdated')}
                  </ThemedText>
                ) : null}
                {editing.warnings.length ? (
                  <View style={styles.warning}>
                    <ThemedText type="smallBold">{t('editorial.admin.attention')}</ThemedText>
                    {editing.warnings.map((w) => (
                      <ThemedText key={w} type="small">
                        {t(`editorial.warnings.${w}`, w)}
                      </ThemedText>
                    ))}
                  </View>
                ) : null}
                <View style={styles.rowWrap}>
                  {Object.keys(editing.translations).map((locale) => (
                    <Button
                      key={locale}
                      variant={editLocale === locale ? 'primary' : 'ghost'}
                      title={locale.toUpperCase()}
                      onPress={() => edit(editing, locale)}
                    />
                  ))}
                </View>
                <View style={[styles.columns, !wide && styles.column]}>
                  <View style={[styles.flex, { gap: Spacing.three }]}>
                    {editing.published_at ? (
                      <ThemedText type="small" themeColor="textSecondary">
                        {t('editorial.ui.immutable')}
                      </ThemedText>
                    ) : (
                      <>
                        <ThemedInput
                          label={t('editorial.admin.eventTitle')}
                          value={editTitle}
                          onChangeText={setEditTitle}
                        />
                        <ThemedInput
                          label={t('editorial.admin.sentences')}
                          value={sentences}
                          onChangeText={setSentences}
                          multiline
                          style={{ minHeight: 140, textAlignVertical: 'top' }}
                        />
                        <ThemedText type="smallBold">{t('editorial.fields.category')}</ThemedText>
                        <View style={styles.rowWrap}>
                          {[
                            'conference',
                            'exhibition',
                            'festival',
                            'concert',
                            'workshop',
                            'culture',
                            'sport',
                            'other',
                          ].map((value) => (
                            <Button
                              key={value}
                              variant={value === editCategory ? 'primary' : 'ghost'}
                              title={t(`editorial.categories.${value}`)}
                              onPress={() => setEditCategory(value)}
                            />
                          ))}
                        </View>
                        <Button
                          variant="ghost"
                          title={t(
                            showContext ? 'editorial.ui.hideContext' : 'editorial.ui.editContext',
                          )}
                          onPress={() => setShowContext(!showContext)}
                        />
                        <ThemedText type="small" themeColor="textSecondary">
                          {t('editorial.ui.commentaryHint')}
                        </ThemedText>
                        {showContext
                          ? EDITORIAL_FIELDS.map((field) =>
                              field === 'importance' ? (
                                <View key={field} style={{ gap: Spacing.one }}>
                                  <ThemedText type="small">
                                    {t('editorial.fields.importance')}
                                  </ThemedText>
                                  <View style={styles.rowWrap}>
                                    {['', 'low', 'moderate', 'high', 'major'].map((value) => (
                                      <Button
                                        key={value}
                                        variant={
                                          metadata.importance === value ? 'primary' : 'ghost'
                                        }
                                        title={
                                          value
                                            ? t(`editorial.importance.${value}`)
                                            : t('common.none', 'None')
                                        }
                                        onPress={() =>
                                          setMetadata({ ...metadata, importance: value })
                                        }
                                      />
                                    ))}
                                  </View>
                                </View>
                              ) : (
                                <ThemedInput
                                  key={field}
                                  label={t(`editorial.fields.${field}`)}
                                  value={metadata[field]}
                                  onChangeText={(value) =>
                                    setMetadata({ ...metadata, [field]: value })
                                  }
                                />
                              ),
                            )
                          : null}
                      </>
                    )}
                    <ExternalLink href={editing.facts.sourceUrl as never}>
                      <ThemedText type="link">{t('editorial.source')}</ThemedText>
                    </ExternalLink>
                  </View>
                  <View style={[styles.flex, { gap: Spacing.two }]}>
                    <ThemedText type="smallBold">{t('editorial.ui.preview')}</ThemedText>
                    <EditorialContent
                      event={{
                        ...editing,
                        category: editCategory,
                        translations: {
                          ...editing.translations,
                          [editLocale]: {
                            ...editing.translations[editLocale],
                            title: editTitle,
                            sentences: sentences.split('\n').filter(Boolean),
                            ...metadata,
                          },
                        },
                      }}
                      locale={editLocale}
                    />
                  </View>
                </View>
                <View style={styles.rowWrap}>
                  {!editing.published_at ? (
                    <Button
                      title={t('common.save')}
                      disabled={busy}
                      onPress={() =>
                        void (async () => {
                          if (await write(`events/${editing.id}`, draftChanges(editing)))
                            setEditing(null);
                        })()
                      }
                    />
                  ) : null}
                  <Button
                    variant={editing.status === 'published' ? 'secondary' : 'primary'}
                    title={t(
                      editing.status === 'published'
                        ? 'editorial.admin.disable'
                        : editing.published_at
                          ? 'editorial.ui.restore'
                          : 'editorial.ui.publishDraft',
                    )}
                    disabled={busy}
                    onPress={() =>
                      void (async () => {
                        if (
                          await write(`events/${editing.id}`, {
                            status: editing.status === 'published' ? 'disabled' : 'published',
                            // Publish the visible draft, including edits not saved separately.
                            ...(!editing.published_at ? draftChanges(editing) : {}),
                          })
                        )
                          setEditing(null);
                      })()
                    }
                  />
                </View>
              </Panel>
            </EditorDialog>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
const styles = StyleSheet.create({
  compactStat: { flexBasis: 90, minWidth: 80, padding: Spacing.two },
  compactValue: { fontSize: 20, lineHeight: 26 },
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
    padding: Spacing.three,
  },
  dialog: { width: '100%', maxWidth: 1120, maxHeight: '94%', borderRadius: 16, overflow: 'hidden' },
  root: { gap: Spacing.three },
  panel: { padding: Spacing.four, borderRadius: 16, borderWidth: 1, gap: Spacing.three },
  tabs: { gap: Spacing.one, paddingBottom: Spacing.one },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three },
  stat: {
    flex: 1,
    flexBasis: 180,
    minWidth: 140,
    padding: Spacing.four,
    borderWidth: 1,
    borderRadius: 14,
    gap: Spacing.two,
  },
  between: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    flexWrap: 'wrap',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  rowWrap: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, flexWrap: 'wrap' },
  grow: { flex: 1, minWidth: 100, gap: Spacing.one },
  formRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, flexWrap: 'wrap' },
  columns: { flexDirection: 'row', gap: Spacing.four, alignItems: 'stretch' },
  column: { flexDirection: 'column' },
  flex: { flex: 1, minWidth: 0 },
  activity: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
    paddingVertical: Spacing.two,
    borderTopWidth: 1,
  },
  activityText: { flex: 1, alignItems: 'flex-end', gap: Spacing.half },
  countryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.two,
    borderBottomWidth: 1,
  },
  sourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.three,
    borderTopWidth: 1,
    flexWrap: 'wrap',
  },
  eventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.three,
    borderBottomWidth: 1,
    flexWrap: 'wrap',
  },
  warning: { gap: Spacing.one },
});
