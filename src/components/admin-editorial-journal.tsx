import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button } from './button';
import { ExternalLink } from './external-link';
import { ThemedInput } from './themed-input';
import { ThemedText } from './themed-text';
import { ThemedView } from './themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatEditorialDate } from '@/lib/editorial';
import {
  editorialAdminWrite,
  getEditorialDecisions,
  type EditorialDecision,
} from '@/lib/api/editorial';

const PAGE_SIZE = 30;
const FILTERS = ['all', 'accepted', 'duplicate', 'skipped', 'failed'] as const;
type Filter = (typeof FILTERS)[number];

function textValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function sourceLink(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

/** Source snapshots and matching evidence remain read-only; actions affect article visibility. */
export function AdminEditorialJournal() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const locale = i18n?.resolvedLanguage ?? i18n?.language ?? 'en';
  const [outcome, setOutcome] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [rows, setRows] = useState<EditorialDecision[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const nextQuery = search.trim();
    if (nextQuery === query) return;
    const timer = setTimeout(() => {
      setQuery(nextQuery);
      setOffset(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [search, query]);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reflects the selected journal query
    setLoading(true);
    void getEditorialDecisions({ outcome, q: query, offset })
      .then((result) => {
        if (!active) return;
        setRows(result.decisions);
        setTotal(result.total);
        setError('');
      })
      .catch(() => {
        if (active) setError(t('editorial.journal.error'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [outcome, query, offset, revision, t]);

  const reasonLabel = (reason: string) =>
    t(`editorial.journal.reasons.${reason}`, t('editorial.journal.reasonOther'));
  const dateLabel = (value: unknown) =>
    typeof value === 'string' && Number.isFinite(Date.parse(value))
      ? formatEditorialDate(value, locale)
      : t('editorial.journal.dateUnknown');

  async function act(row: EditorialDecision, generateDraft = false) {
    setBusy(row.id);
    setError('');
    setNotice('');
    try {
      if (generateDraft) {
        const result = (await editorialAdminWrite(
          `decisions/${row.id}/draft`,
          { allowDuplicate: true },
          'POST',
        )) as { status?: string; reason?: string };
        const label =
          result.status === 'draft'
            ? 'draftCreated'
            : result.status === 'skipped'
              ? 'resultSkipped'
              : result.status === 'failed'
                ? 'resultFailed'
                : 'resultIdle';
        setNotice(
          t(`editorial.journal.${label}`) +
            (result.reason ? ` · ${reasonLabel(result.reason)}` : ''),
        );
      } else {
        await editorialAdminWrite(`events/${row.event_id}`, {
          status: row.event_status === 'disabled' ? 'published' : 'disabled',
        });
        setNotice(t('editorial.journal.updated'));
      }
      setRevision((value) => value + 1);
    } catch {
      setError(t('editorial.journal.error'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <View style={styles.root}>
      <View style={styles.between}>
        <View style={styles.grow}>
          <ThemedText type="smallBold">{t('editorial.journal.title')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('editorial.journal.hint')}
          </ThemedText>
        </View>
        <Button
          variant="secondary"
          title={t('editorial.journal.refresh')}
          disabled={loading || Boolean(busy)}
          onPress={() => setRevision((value) => value + 1)}
        />
      </View>
      <ThemedInput
        label={t('editorial.journal.search')}
        accessibilityLabel={t('editorial.journal.search')}
        value={search}
        onChangeText={setSearch}
      />
      <View style={styles.actions}>
        {FILTERS.map((value) => (
          <Button
            key={value}
            variant={outcome === value ? 'primary' : 'ghost'}
            title={t(`editorial.journal.filters.${value}`)}
            onPress={() => {
              setOutcome(value);
              setOffset(0);
            }}
          />
        ))}
      </View>
      {error ? <ThemedText accessibilityRole="alert">{error}</ThemedText> : null}
      {notice ? <ThemedText accessibilityLiveRegion="polite">{notice}</ThemedText> : null}
      {loading ? <ThemedText>{t('editorial.journal.loading')}</ThemedText> : null}
      {!loading && !rows.length ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t('editorial.journal.empty')}
        </ThemedText>
      ) : null}
      {rows.map((row) => {
        const source = sourceLink(row.facts.sourceUrl);
        const matchedSource = sourceLink(row.evidence.matchedUrl);
        const matchedTitle = textValue(row.evidence.matchedTitle);
        const matchedStart = textValue(row.evidence.matchedStart);
        const overlap = row.evidence.titleOverlap ?? row.evidence.overlap;
        const similarity =
          typeof overlap === 'number' && Number.isFinite(overlap)
            ? overlap >= 0 && overlap <= 1
              ? `${Math.round(overlap * 100)}%`
              : String(overlap)
            : null;
        return (
          <ThemedView key={row.id} style={[styles.card, { borderColor: theme.border }]}>
            <View style={styles.between}>
              <ThemedText type="smallBold" style={styles.grow}>
                {row.facts.title || t('editorial.journal.untitled')}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t(`editorial.journal.filters.${row.outcome}`, t('editorial.journal.reasonOther'))}
              </ThemedText>
            </View>
            <ThemedText type="small" themeColor="textSecondary">
              {dateLabel(row.facts.start)}
            </ThemedText>
            {Number.isFinite(Date.parse(row.created_at)) ? (
              <ThemedText type="small" themeColor="textSecondary">
                {t('editorial.journal.recorded', {
                  date: new Date(row.created_at).toLocaleString(locale),
                })}
              </ThemedText>
            ) : null}
            {source ? (
              <ExternalLink href={source as never}>
                <ThemedText type="link" numberOfLines={2}>
                  {t('editorial.journal.source')}: {source}
                </ThemedText>
              </ExternalLink>
            ) : null}
            <ThemedText type="small">
              <ThemedText type="smallBold">{t('editorial.journal.reason')}: </ThemedText>
              {reasonLabel(row.reason)}
            </ThemedText>
            {matchedTitle || matchedSource || matchedStart ? (
              <View style={[styles.match, { borderColor: theme.border }]}>
                {matchedTitle ? (
                  <ThemedText type="small">
                    <ThemedText type="smallBold">
                      {t('editorial.journal.matchedArticle')}:{' '}
                    </ThemedText>
                    {matchedTitle}
                  </ThemedText>
                ) : null}
                {matchedStart ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('editorial.journal.matchedDate')}: {dateLabel(matchedStart)}
                  </ThemedText>
                ) : null}
                {matchedSource ? (
                  <ExternalLink href={matchedSource as never}>
                    <ThemedText type="link" numberOfLines={2}>
                      {t('editorial.journal.matchedSource')}: {matchedSource}
                    </ThemedText>
                  </ExternalLink>
                ) : null}
              </View>
            ) : null}
            {similarity ? (
              <ThemedText type="small" themeColor="textSecondary">
                {t('editorial.journal.similarity')}: {similarity}
              </ThemedText>
            ) : null}
            {row.event_status ? (
              <ThemedText type="small">
                {t(`editorial.journal.articleStatus.${row.event_status}`)}
              </ThemedText>
            ) : null}
            <View style={styles.actions}>
              {row.event_id ? (
                <Button
                  variant="secondary"
                  title={t(
                    row.event_status === 'disabled'
                      ? 'editorial.journal.restore'
                      : 'editorial.journal.disable',
                  )}
                  disabled={Boolean(busy) || loading}
                  loading={busy === row.id}
                  onPress={() => void act(row)}
                />
              ) : row.outcome === 'duplicate' || row.outcome === 'failed' ? (
                <Button
                  variant="secondary"
                  title={t('editorial.journal.generateDraft')}
                  disabled={Boolean(busy) || loading}
                  loading={busy === row.id}
                  onPress={() => void act(row, true)}
                />
              ) : null}
            </View>
          </ThemedView>
        );
      })}
      <View style={styles.between}>
        <Button
          variant="secondary"
          title={t('editorial.journal.previous')}
          disabled={offset === 0 || loading || Boolean(busy)}
          onPress={() => setOffset((value) => Math.max(0, value - PAGE_SIZE))}
        />
        <ThemedText type="small">
          {t('editorial.journal.page', {
            page: Math.floor(offset / PAGE_SIZE) + 1,
            pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
            count: total,
          })}
        </ThemedText>
        <Button
          variant="secondary"
          title={t('editorial.journal.next')}
          disabled={offset + PAGE_SIZE >= total || loading || Boolean(busy)}
          onPress={() => setOffset((value) => value + PAGE_SIZE)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.two },
  between: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  grow: { flexGrow: 1, flexShrink: 1, flexBasis: 180 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  card: { padding: Spacing.three, borderWidth: 1, borderRadius: 12, gap: Spacing.one },
  match: { borderTopWidth: 1, paddingTop: Spacing.two, marginTop: Spacing.one, gap: Spacing.one },
});
