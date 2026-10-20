import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/button';
import { PickerModal } from '@/components/picker-modal';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useLocale } from '@/contexts/locale';
import { useAuth } from '@/contexts/auth';
import { lhref } from '@/lib/i18n/href';
import type { DiscoveryKind } from '@/lib/discoverability';
import {
  createDiscoveryRun,
  getDiscoveryReport,
  getDiscoveryRun,
  recordDiscoveryObservation,
  type DiscoveryReport,
  type DiscoveryRunResult,
} from '@/lib/api/discoverability';

const surfaces: Record<string, string> = {
  'chatgpt-search': 'ChatGPT Search',
  'claude-search': 'Claude Search',
  perplexity: 'Perplexity',
  'google-search': 'Google Search',
  'bing-copilot': 'Bing / Copilot',
  'mistral-search': 'Mistral Search',
  'api-experiment': 'API experiment',
};

export function DiscoverabilityPanel({ kind, id }: { kind: DiscoveryKind; id: string }) {
  const { locale } = useLocale();
  const { profile, isLoading } = useAuth();
  if (isLoading || !profile?.is_admin) return null;
  // A different page/locale gets fresh state; late responses belong to the unmounted panel.
  return <DiscoveryPanelState key={`${kind}:${id}:${locale}`} kind={kind} id={id} />;
}

function DiscoveryPanelState({ kind, id }: { kind: DiscoveryKind; id: string }) {
  const { locale } = useLocale(),
    { t } = useTranslation(),
    router = useRouter();
  const epoch = useRef(0);
  const [report, setReport] = useState<DiscoveryReport | null>(null),
    [run, setRun] = useState<DiscoveryRunResult | null>(null);
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  const [query, setQuery] = useState(''),
    [surface, setSurface] = useState('chatgpt-search');
  const [discoveryTopic, setDiscoveryTopic] = useState('');
  const [outcome, setOutcome] = useState<'answer' | 'unavailable' | 'error'>('answer'),
    [answer, setAnswer] = useState(''),
    [citations, setCitations] = useState(''),
    [mention, setMention] = useState('unknown');
  const [checks, setChecks] = useState<Record<string, { verdict: string; value: string }>>({}),
    [reviewFacts, setReviewFacts] = useState(false);
  const load = useCallback(() => {
    const request = ++epoch.current;
    return getDiscoveryReport(kind, id, locale).then(
      (value) => {
        if (epoch.current !== request) return;
        setReport(value);
        setLoading(false);
      },
      () => {
        if (epoch.current !== request) return;
        setError(true);
        setLoading(false);
      },
    );
  }, [kind, id, locale]);
  useEffect(() => {
    void load();
    return () => {
      epoch.current = -1;
    };
  }, [load]);
  const openRun = async (runId: string) => {
    const request = epoch.current;
    setBusy(true);
    setError(false);
    try {
      const value = await getDiscoveryRun(runId);
      if (request !== epoch.current) return;
      setRun(value);
      setQuery(value.run.queries[0]?.id ?? '');
      setSurface(value.run.surfaces[0] ?? 'chatgpt-search');
      setAnswer('');
      setCitations('');
      setMention('unknown');
      setChecks({});
    } catch {
      if (request === epoch.current) setError(true);
    } finally {
      if (request === epoch.current) setBusy(false);
    }
  };
  const startRun = async (followup = false) => {
    const request = epoch.current;
    setBusy(true);
    setError(false);
    try {
      const value = await createDiscoveryRun(
        kind,
        id,
        locale,
        followup ? run?.run : undefined,
        discoveryTopic,
      );
      if (request !== epoch.current) return;
      await openRun(value.run.id);
    } catch {
      if (request === epoch.current) setError(true);
    } finally {
      if (request === epoch.current) setBusy(false);
    }
  };
  const save = async () => {
    if (!run) return;
    const request = epoch.current;
    setBusy(true);
    setError(false);
    try {
      const result = await recordDiscoveryObservation(run.run.id, {
        queryId: query,
        surface,
        outcome,
        observedAt: new Date().toISOString(),
        ...(outcome === 'answer'
          ? {
              answerText: answer,
              citations: citations
                .split(/\r?\n/)
                .map((url) => url.trim())
                .filter(Boolean),
              ...(mention === 'unknown' ? {} : { brandMentioned: mention === 'yes' }),
              assertedFacts: run.run.expected_document.facts.flatMap((fact) => {
                const check = checks[fact.key];
                return !check || check.verdict === 'unknown'
                  ? []
                  : [{ key: fact.key, value: check.verdict === 'same' ? fact.value : check.value }];
              }),
            }
          : {}),
      });
      if (request !== epoch.current) return;
      setRun({ ...run, ...result });
      setAnswer('');
      setCitations('');
      setChecks({});
      setMention('unknown');
      const next = run.run.queries.find(
        (item) =>
          !result.observations.some(
            (observation) => observation.queryId === item.id && observation.surface === surface,
          ),
      );
      if (next) setQuery(next.id);
    } catch {
      if (request === epoch.current) setError(true);
    } finally {
      if (request === epoch.current) setBusy(false);
    }
  };
  const percent = (value: number | null) =>
    value === null ? t('discoverability.unknown') : `${Math.round(value * 100)}%`;
  if (loading) return <ThemedText>{t('common.loading')}</ThemedText>;
  if (!report)
    return (
      <View>
        <ThemedText>{t('common.error')}</ThemedText>
        <Button
          title={t('common.retry')}
          onPress={() => {
            setLoading(true);
            setError(false);
            void load();
          }}
        />
      </View>
    );
  const edit =
    kind === 'organization'
      ? `/organizations/${id}`
      : kind === 'queue'
        ? `/owner/queues/${id}/manage`
        : null;
  const recorded = run?.observations.some(
    (item) => item.queryId === query && item.surface === surface,
  );
  return (
    <View style={{ gap: Spacing.three }}>
      <ThemedText type="title">{report.document.title}</ThemedText>
      <ThemedText type="subtitle">{t('discoverability.readiness')}</ThemedText>
      <ThemedText>
        {t(report.document.eligible ? 'discoverability.eligible' : 'discoverability.blocked')}
      </ThemedText>
      {report.document.issues.map((issue) => (
        <ThemedText key={`${issue.code}-${issue.field}`}>
          {t(`discoverability.issues.${issue.code}`)}
        </ThemedText>
      ))}
      {edit && (
        <Button
          title={t('common.edit')}
          variant="secondary"
          onPress={() => router.push(lhref(edit) as never)}
        />
      )}
      <ThemedText type="subtitle">{t('discoverability.publication')}</ThemedText>
      <ThemedText>
        {t(
          report.publication.state === 'not_configured'
            ? 'discoverability.notConfigured'
            : `discoverability.${report.publication.state}`,
        )}
      </ThemedText>
      {report.publication.verifiedAt && (
        <ThemedText type="small">
          {new Date(report.publication.verifiedAt).toLocaleString(locale)}
        </ThemedText>
      )}
      <ThemedText type="small">{t('discoverability.sourceNote')}</ThemedText>
      {!!report.related?.length && (
        <>
          <ThemedText type="subtitle">{t('discoverability.related')}</ThemedText>
          {report.related.map((page) => (
            <Button
              key={`${page.kind}-${page.id}`}
              title={
                page.kind === 'organization'
                  ? t('discoverability.organizationPage')
                  : new Date(page.title).toLocaleString(locale)
              }
              variant="secondary"
              onPress={() =>
                router.push(lhref(`/discoverability/${page.kind}/${page.id}`) as never)
              }
            />
          ))}
        </>
      )}
      <ThemedText type="subtitle">{t('discoverability.facts')}</ThemedText>
      {report.document.facts.map((fact) => (
        <View key={fact.key}>
          <ThemedText type="smallBold">{t(`discoverability.factLabels.${fact.key}`)}</ThemedText>
          <ThemedText>{fact.value}</ThemedText>
        </View>
      ))}
      <ThemedText type="subtitle">{t('discoverability.channels')}</ThemedText>
      {report.channels.map((channel) => (
        <ThemedText key={channel.id}>
          {channel.name} ·{' '}
          {t(
            channel.access === 'sample_ok'
              ? 'discoverability.accessSampleOk'
              : channel.access === 'sample_failed'
                ? 'discoverability.accessSampleFailed'
                : 'discoverability.accessUnverified',
          )}
        </ThemedText>
      ))}
      <ThemedText type="small">{t('discoverability.simulatedProbeNote')}</ThemedText>
      <ThemedText type="subtitle">{t('discoverability.observations')}</ThemedText>
      <ThemedText type="small">{t('discoverability.manualSample')}</ThemedText>
      <ThemedInput
        label={t('discoverability.discoveryTopic')}
        accessibilityLabel={t('discoverability.discoveryTopic')}
        value={discoveryTopic}
        onChangeText={setDiscoveryTopic}
        maxLength={180}
      />
      <ThemedText type="small">{t('discoverability.discoveryTopicHint')}</ThemedText>
      <Button
        title={t('discoverability.startAudit')}
        disabled={busy || !report.document.eligible}
        onPress={() => void startRun()}
      />
      {report.runs.map((item) => (
        <Button
          key={item.id}
          title={`${t('discoverability.openAudit')} · ${new Date(item.createdAt).toLocaleString(locale)}`}
          variant="secondary"
          disabled={busy}
          onPress={() => void openRun(item.id)}
        />
      ))}
      {!run && <ThemedText>{t('discoverability.unknownMetrics')}</ThemedText>}
      {run && (
        <>
          <ThemedText type="small">
            {t(
              run.run.publication_id
                ? 'discoverability.publishedSample'
                : 'discoverability.unpublishedSample',
            )}
          </ThemedText>
          <ThemedText>
            {t('discoverability.coverage')}: {run.metrics.recorded}/{run.metrics.expectedAnswers}
          </ThemedText>
          <ThemedText>
            {t('discoverability.citationRate')}:{' '}
            {percent(run.byGroup?.discovery.citationRate ?? null)}
          </ThemedText>
          <ThemedText>
            {t('discoverability.accuracy')}: {percent(run.metrics.accuracy)}
          </ThemedText>
          <ThemedText type="small">
            {t('discoverability.failedAttempts', { count: run.metrics.failed })}
          </ThemedText>
          <Button
            title={t('discoverability.repeatAudit')}
            variant="secondary"
            disabled={busy}
            onPress={() => void startRun(true)}
          />
          <PickerModal
            value={surface}
            options={run.run.surfaces.map((value) => ({ value, label: surfaces[value] ?? value }))}
            onSelect={setSurface}
          />
          <PickerModal
            value={query}
            options={run.run.queries.map((item) => ({ value: item.id, label: item.text }))}
            onSelect={setQuery}
          />
          <ThemedText selectable>
            {run.run.queries.find((item) => item.id === query)?.text}
          </ThemedText>
          <PickerModal
            value={outcome}
            options={['answer', 'unavailable', 'error'].map((value) => ({
              value,
              label: t(`discoverability.outcome.${value}`),
            }))}
            onSelect={(value) => setOutcome(value as typeof outcome)}
          />
          {outcome === 'answer' && (
            <>
              <ThemedInput
                label={t('discoverability.answerText')}
                accessibilityLabel={t('discoverability.answerText')}
                multiline
                value={answer}
                onChangeText={setAnswer}
                style={{ minHeight: 120 }}
              />
              <ThemedInput
                label={t('discoverability.citationLinks')}
                accessibilityLabel={t('discoverability.citationLinks')}
                multiline
                value={citations}
                onChangeText={setCitations}
                autoCapitalize="none"
              />
              <PickerModal
                value={mention}
                options={['unknown', 'yes', 'no'].map((value) => ({
                  value,
                  label: t(`discoverability.mention.${value}`),
                }))}
                onSelect={setMention}
              />
              <Button
                title={t('discoverability.reviewFacts')}
                variant="secondary"
                onPress={() => setReviewFacts(!reviewFacts)}
              />
              {reviewFacts &&
                run.run.expected_document.facts.map((fact) => (
                  <View key={fact.key} style={{ gap: Spacing.one }}>
                    <ThemedText type="smallBold">
                      {t(`discoverability.factLabels.${fact.key}`)}
                    </ThemedText>
                    <ThemedText type="small">{fact.value}</ThemedText>
                    <PickerModal
                      value={checks[fact.key]?.verdict ?? 'unknown'}
                      options={['unknown', 'same', 'different'].map((value) => ({
                        value,
                        label: t(`discoverability.verdict.${value}`),
                      }))}
                      onSelect={(verdict) =>
                        setChecks((previous) => ({
                          ...previous,
                          [fact.key]: { verdict, value: previous[fact.key]?.value ?? '' },
                        }))
                      }
                    />
                    {checks[fact.key]?.verdict === 'different' && (
                      <ThemedInput
                        label={t('discoverability.observedFact')}
                        value={checks[fact.key]?.value ?? ''}
                        onChangeText={(value) =>
                          setChecks((previous) => ({
                            ...previous,
                            [fact.key]: { verdict: 'different', value },
                          }))
                        }
                      />
                    )}
                  </View>
                ))}
            </>
          )}
          {recorded ? (
            <ThemedText>{t('discoverability.alreadyRecorded')}</ThemedText>
          ) : (
            <Button
              title={busy ? t('common.loading') : t('discoverability.recordAnswer')}
              disabled={busy || !query || (outcome === 'answer' && !answer.trim())}
              onPress={() => void save()}
            />
          )}
        </>
      )}
      {error && (
        <ThemedText accessibilityRole="alert">{t('discoverability.checkObservation')}</ThemedText>
      )}
    </View>
  );
}
