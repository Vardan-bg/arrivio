import { useCallback, useEffect, useState } from 'react';
import { Linking, Switch, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button } from './button';
import { ThemedInput } from './themed-input';
import { ThemedText } from './themed-text';
import { EditorialContent } from './editorial-content';
import {
  getEditorialAdmin,
  editorialAdminWrite,
  type EditorialAdminData,
} from '@/lib/api/editorial';
import { editorialEstimate, type EditorialCountry } from '@/lib/editorial';
import { Spacing } from '@/constants/theme';

export function AdminEditorial() {
  const { t } = useTranslation();
  const [data, setData] = useState<EditorialAdminData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const [daily, setDaily] = useState('2');
  const [provider, setProvider] = useState('groq');
  const [model, setModel] = useState('');
  const [key, setKey] = useState('');
  const [sourceLabel, setSourceLabel] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [country, setCountry] = useState('');
  const [countrySearch, setCountrySearch] = useState('');
  const [selected, setSelected] = useState<EditorialCountry | null>(null);
  const [quota, setQuota] = useState('');
  const [locales, setLocales] = useState('');
  const [editing, setEditing] = useState<EditorialAdminData['events'][number] | null>(null);
  const [editLocale, setEditLocale] = useState('en');
  const [editTitle, setEditTitle] = useState('');
  const [sentences, setSentences] = useState('');
  const [metadata, setMetadata] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    const next = await getEditorialAdmin();
    setData(next);
    setDaily(String(next.settings.daily_limit));
  }, []);
  useEffect(() => {
    let alive = true;
    void getEditorialAdmin()
      .then((next) => {
        if (alive) {
          setData(next);
          setDaily(String(next.settings.daily_limit));
        }
      })
      .catch(() => {
        if (alive) setError(t('common.error'));
      });
    return () => {
      alive = false;
    };
  }, [load, t]);
  async function write(path: string, body: unknown, method: 'POST' | 'PATCH' | 'DELETE' = 'PATCH') {
    setBusy(true);
    setError('');
    try {
      const outcome = await editorialAdminWrite(path, body, method);
      if (path === 'run') {
        const run = outcome as { status: string; reason?: string };
        setResult(
          `${t(`editorial.runStatus.${run.status}`)}${run.reason ? ` · ${t(`editorial.runReason.${run.reason}`, t('common.error'))}` : ''}`,
        );
      }
      await load();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.error'));
      return false;
    } finally {
      setBusy(false);
    }
  }
  if (!data) return <ThemedText>{error || t('common.loading')}</ThemedText>;
  const limit = Number(daily);
  const validLimit = Number.isInteger(limit) && limit >= 1 && limit <= 100;
  const estimate = editorialEstimate(data.countries, validLimit ? limit : 0);
  const rows = data.countries
    .filter((c) => `${c.code} ${c.name}`.toLowerCase().includes(countrySearch.toLowerCase()))
    .slice(0, 15);
  function selectCountry(c: EditorialCountry) {
    setSelected(c);
    setQuota(String(c.quota));
    setLocales(c.locales.join(', '));
    setCountry(c.code);
  }
  function edit(event: EditorialAdminData['events'][number], locale = 'en') {
    const text = event.translations[locale];
    setEditing(event);
    setEditLocale(locale);
    setEditTitle(text.title);
    setSentences(text.sentences.join('\n'));
    setMetadata(
      Object.fromEntries(
        ['importance', 'audience', 'category', 'topic', 'why', 'highlights'].map((k) => [
          k,
          String(text[k as keyof typeof text] ?? ''),
        ]),
      ),
    );
  }
  return (
    <View style={{ gap: Spacing.three }}>
      <ThemedText type="subtitle">{t('editorial.admin.title')}</ThemedText>
      <ThemedText>{t('editorial.admin.freeDiscovery')}</ThemedText>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <Switch
          accessibilityLabel={t('editorial.admin.enabled')}
          value={data.settings.enabled}
          disabled={busy}
          onValueChange={(v) => void write('settings', { enabled: v })}
        />
        <ThemedText>{t('editorial.admin.enabled')}</ThemedText>
      </View>
      <View
        style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.two }}
      >
        <ThemedInput
          accessibilityLabel={t('editorial.admin.daily')}
          label={t('editorial.admin.daily')}
          value={daily}
          onChangeText={setDaily}
          keyboardType="number-pad"
          style={{ minWidth: 130 }}
        />
        <View>
          <ThemedText testID="editorial-estimate">
            {t('editorial.admin.estimate', {
              days: estimate.days ?? '—',
              count: estimate.remaining,
            })}
          </ThemedText>
          <ThemedText type="small">{t('editorial.admin.estimateHint')}</ThemedText>
        </View>
        <Button
          title={t('common.save')}
          disabled={busy || !validLimit}
          onPress={() => void write('settings', { daily_limit: limit })}
        />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <Switch
          accessibilityLabel={t('editorial.admin.system')}
          value={data.settings.use_system_models}
          disabled={busy}
          onValueChange={(v) => void write('settings', { use_system_models: v })}
        />
        <ThemedText style={{ flex: 1 }}>{t('editorial.admin.system')}</ThemedText>
      </View>
      <ThemedText type="small">{t('editorial.admin.systemHint')}</ThemedText>
      <ThemedText type="smallBold">{t('editorial.admin.providers')}</ThemedText>
      {data.providers.map((p) => (
        <View key={p.id} style={{ gap: Spacing.one }}>
          <ThemedText>
            {p.provider} · {p.model} · ••••••••
          </ThemedText>
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <Switch
              value={p.enabled}
              disabled={busy}
              accessibilityLabel={`${p.provider} ${t('editorial.admin.enabled')}`}
              onValueChange={(v) => void write(`providers/${p.id}`, { enabled: v })}
            />
            <Button
              variant="ghost"
              title={t('common.delete')}
              disabled={busy}
              onPress={() => void write(`providers/${p.id}`, {}, 'DELETE')}
            />
          </View>
        </View>
      ))}
      <ThemedText type="small">{data.providerOptions.join(', ')}</ThemedText>
      <ThemedInput
        label={t('editorial.admin.provider')}
        value={provider}
        onChangeText={setProvider}
      />
      <ThemedInput label={t('editorial.admin.model')} value={model} onChangeText={setModel} />
      <ThemedInput
        label={t('editorial.admin.key')}
        value={key}
        onChangeText={setKey}
        secureTextEntry
      />
      <Button
        variant="secondary"
        title={t('editorial.admin.addProvider')}
        disabled={busy || !key.trim() || !model.trim() || !data.providerOptions.includes(provider)}
        onPress={() =>
          void (async () => {
            if (
              await write(
                'providers',
                { provider, model, key, priority: data.providers.length },
                'POST',
              )
            )
              setKey('');
          })()
        }
      />
      <ThemedText type="subtitle">{t('editorial.admin.countries')}</ThemedText>
      <ThemedInput
        label={t('editorial.admin.countrySearch')}
        value={countrySearch}
        onChangeText={setCountrySearch}
      />
      {rows.map((c) => (
        <Button
          key={c.code}
          variant="ghost"
          title={`${c.code} · ${c.name} · ${c.published_count}/${c.quota}${c.enabled ? '' : ' · ⏸'}`}
          onPress={() => selectCountry(c)}
        />
      ))}
      {selected ? (
        <View style={{ gap: Spacing.two }}>
          <ThemedText type="smallBold">{selected.name}</ThemedText>
          <ThemedInput
            label={t('editorial.admin.quota')}
            value={quota}
            onChangeText={setQuota}
            keyboardType="number-pad"
          />
          <ThemedInput
            label={t('editorial.admin.locales')}
            value={locales}
            onChangeText={setLocales}
          />
          <Button
            title={t('common.save')}
            disabled={
              busy || !Number.isInteger(Number(quota)) || Number(quota) < 1 || Number(quota) > 20
            }
            onPress={() =>
              void write(`countries/${selected.code}`, {
                quota: Number(quota),
                locales: locales
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
              })
            }
          />
          <Button
            variant="secondary"
            title={t(selected.enabled ? 'editorial.admin.pause' : 'editorial.admin.resume')}
            disabled={busy}
            onPress={() =>
              void (async () => {
                if (await write(`countries/${selected.code}`, { enabled: !selected.enabled }))
                  setSelected({ ...selected, enabled: !selected.enabled });
              })()
            }
          />
        </View>
      ) : null}
      <ThemedText type="subtitle">{t('editorial.admin.sources')}</ThemedText>
      {data.sources.map((s) => (
        <View key={s.id} style={{ gap: Spacing.one }}>
          <ThemedText>
            {s.label} · {s.country_code ?? t('editorial.admin.international')}
          </ThemedText>
          <ThemedText type="small">
            {s.url} · {s.last_result ?? '—'}
          </ThemedText>
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <Switch
              value={s.enabled}
              disabled={busy}
              accessibilityLabel={s.label}
              onValueChange={(v) => void write(`sources/${s.id}`, { enabled: v })}
            />
            <Button
              variant="ghost"
              title={t('common.delete')}
              disabled={busy}
              onPress={() => void write(`sources/${s.id}`, {}, 'DELETE')}
            />
          </View>
        </View>
      ))}
      <ThemedInput
        label={t('editorial.admin.sourceLabel')}
        value={sourceLabel}
        onChangeText={setSourceLabel}
      />
      <ThemedInput
        label={t('editorial.admin.sourceUrl')}
        value={sourceUrl}
        onChangeText={setSourceUrl}
      />
      <ThemedInput
        label={t('editorial.admin.countryCode')}
        value={country}
        onChangeText={(v) => setCountry(v.toUpperCase())}
        maxLength={2}
      />
      <Button
        variant="secondary"
        title={t('editorial.admin.addSource')}
        disabled={busy || !sourceLabel || !sourceUrl}
        onPress={() =>
          void write(
            'sources',
            { label: sourceLabel, url: sourceUrl, ...(country ? { country } : {}) },
            'POST',
          )
        }
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
        <Button
          title={t('editorial.admin.previewOne')}
          disabled={busy}
          loading={busy}
          onPress={() =>
            void write('run', { preview: true, ...(country ? { country } : {}) }, 'POST')
          }
        />
        <Button
          variant="secondary"
          title={t('editorial.admin.publishOne')}
          disabled={busy || !data.settings.enabled}
          onPress={() =>
            void write('run', { preview: false, ...(country ? { country } : {}) }, 'POST')
          }
        />
        <Button
          variant="ghost"
          title={t('editorial.admin.refresh')}
          disabled={busy}
          onPress={() => void load().catch(() => setError(t('common.error')))}
        />
      </View>
      {result ? <ThemedText accessibilityLiveRegion="polite">{result}</ThemedText> : null}
      {error ? <ThemedText accessibilityRole="alert">{error}</ThemedText> : null}
      <ThemedText type="subtitle">{t('editorial.admin.events')}</ThemedText>
      {data.events.map((e) => (
        <View key={e.id} style={{ gap: Spacing.one }}>
          <ThemedText type="smallBold" onPress={() => void Linking.openURL(`/en/news/${e.id}`)}>
            {e.translations.en.title} · {e.status}
          </ThemedText>
          {e.warnings.length ? (
            <ThemedText>
              {t('editorial.admin.attention')}:{' '}
              {e.warnings.map((w) => t(`editorial.warnings.${w}`, w)).join(', ')}
            </ThemedText>
          ) : null}
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <Button
              variant="secondary"
              title={t('common.edit')}
              disabled={busy}
              onPress={() => edit(e)}
            />
            <Button
              variant="ghost"
              title={t(
                e.status === 'published' ? 'editorial.admin.disable' : 'editorial.admin.resume',
              )}
              disabled={busy}
              onPress={() =>
                void write(`events/${e.id}`, {
                  status: e.status === 'published' ? 'disabled' : 'published',
                })
              }
            />
          </View>
        </View>
      ))}
      {editing ? (
        <View style={{ gap: Spacing.two }}>
          <ThemedText type="subtitle">
            {t('common.edit')} · {editing.translations.en.title}
          </ThemedText>
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            {Object.keys(editing.translations).map((l) => (
              <Button key={l} variant="ghost" title={l} onPress={() => edit(editing, l)} />
            ))}
          </View>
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
          />
          {Object.keys(metadata).map((field) => (
            <ThemedInput
              key={field}
              label={t(`editorial.fields.${field}`)}
              value={metadata[field]}
              onChangeText={(v) => setMetadata({ ...metadata, [field]: v })}
            />
          ))}
          <EditorialContent
            event={{
              ...editing,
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
          <Button
            title={t('common.save')}
            disabled={busy}
            onPress={() =>
              void (async () => {
                const text = {
                  title: editTitle,
                  sentences: sentences.split('\n').filter(Boolean),
                  ...Object.fromEntries(Object.entries(metadata).filter(([, v]) => v.trim())),
                };
                if (
                  await write(`events/${editing.id}`, {
                    translations: { ...editing.translations, [editLocale]: text },
                  })
                )
                  setEditing(null);
              })()
            }
          />
        </View>
      ) : null}
      <ThemedText type="subtitle">{t('editorial.admin.runs')}</ThemedText>
      {data.runs.map((r) => (
        <ThemedText key={r.id} type="small">
          {r.country_code} · {t(`editorial.runStatus.${r.status}`, r.status)} ·{' '}
          {r.reason ? t(`editorial.runReason.${r.reason}`, t('common.error')) : '—'} ·{' '}
          {r.started_at}
        </ThemedText>
      ))}
    </View>
  );
}
