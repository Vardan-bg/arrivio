import { useCallback, useEffect, useState } from 'react';
import { Search } from 'lucide-react-native';
import { Pressable, StyleSheet, Switch, TextInput, View } from 'react-native';
import { Redirect, Stack, router } from 'expo-router';
import { lhref } from '@/lib/i18n/href';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { AdminLanguageManager } from '@/components/admin-language-manager';
import { RefreshableScrollView } from '@/components/refreshable';
import { Segmented } from '@/components/segmented';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useRefresh } from '@/hooks/use-refresh';
import { useAuth } from '@/contexts/auth';
import {
  getSeoCatalog,
  setIndexable,
  type SeoCatalogItem,
  type SeoPageType,
} from '@/lib/api/seo-admin';

const PAGE_SIZE = 20;
const TYPES: (SeoPageType | 'all')[] = [
  'all',
  'static',
  'organization',
  'queue',
  'event',
  'editorial',
];

/** Admin-only: control whether each public page is eligible for indexing. */
export default function AdminSearchTools({ section }: { section?: 'indexing' | 'languages' } = {}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { profile, isLoading } = useAuth();

  const [items, setItems] = useState<SeoCatalogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [q, setQ] = useState('');
  const [type, setType] = useState<SeoPageType | 'all'>('all');
  const [loading, setLoading] = useState(true);
  const [editorialEnabled, setEditorialEnabled] = useState(true);
  const [editorialBusy, setEditorialBusy] = useState(false);
  const [editorialError, setEditorialError] = useState('');
  /** SEO tools and language tools live in separate tabs. */
  const [selectedTab, setTab] = useState<'indexing' | 'languages'>('indexing');
  const tab = section ?? selectedTab;

  const load = useCallback(
    async (nextOffset = offset, silent = false) => {
      if (!silent) setLoading(true);
      try {
        const {
          items: rows,
          total: count,
          editorialEnabled: enabled,
        } = await getSeoCatalog({
          q: q || undefined,
          pageType: type === 'all' ? undefined : type,
          limit: PAGE_SIZE,
          offset: nextOffset,
        });
        setItems(rows);
        setTotal(count);
        setOffset(nextOffset);
        setEditorialEnabled(enabled ?? true);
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

  async function toggleAllEditorial(next: boolean) {
    setEditorialBusy(true);
    setEditorialError('');
    try {
      await setIndexable('editorial', 'all', next);
      setEditorialEnabled(next);
      setItems((previous) =>
        previous.map((item) =>
          item.pageType === 'editorial' ? { ...item, isIndexable: next } : item,
        ),
      );
    } catch {
      setEditorialError(t('common.error'));
    } finally {
      setEditorialBusy(false);
    }
  }

  const canPrev = offset > 0;
  const canNext = offset + PAGE_SIZE < total;

  return (
    <View style={styles.container}>
      {!section ? (
        <Stack.Screen options={{ title: t('admin.seoTitle', 'Search indexing') }} />
      ) : null}
      <RefreshableScrollView
        contentContainerStyle={[styles.scroll, tab === 'languages' && styles.languageWidth]}
        refreshing={refreshing}
        onRefresh={onRefresh}
      >
        {!section ? (
          <Segmented
            options={[
              { value: 'indexing', label: t('admin.tabIndexing', 'Indexing') },
              { value: 'languages', label: t('admin.tabLanguages', 'Languages') },
            ]}
            value={tab}
            onChange={setTab}
          />
        ) : null}

        {tab === 'indexing' ? (
          <>
            <View style={styles.sectionHeader}>
              <View style={styles.headingText}>
                <ThemedText style={styles.heading}>{t('admin.indexingHeading')}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('admin.indexingHint')}
                </ThemedText>
              </View>
              <Button
                accessibilityRole="button"
                title={t('discoverability.title')}
                variant="secondary"
                icon={Search}
                onPress={() => router.push(lhref('/admin/discovery') as never)}
              />
            </View>
            <View style={styles.filters}>
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder={t('admin.searchPages')}
                accessibilityLabel={t('admin.searchPages')}
                placeholderTextColor={theme.textSecondary}
                style={[styles.search, { color: theme.text, borderColor: theme.border }]}
              />
              <View style={styles.chips}>
                {TYPES.map((value) => (
                  <Pressable
                    key={value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: type === value }}
                    onPress={() => setType(value)}
                    style={[
                      styles.chip,
                      { borderColor: theme.border },
                      type === value && { backgroundColor: theme.backgroundSelected },
                    ]}
                  >
                    <ThemedText type="small">{t(`admin.pageTypes.${value}`)}</ThemedText>
                  </Pressable>
                ))}
              </View>
            </View>

            {type === 'editorial' ? (
              <ThemedView style={[styles.row, { borderColor: theme.border }]}>
                <View style={styles.rowText}>
                  <ThemedText type="smallBold">{t('admin.editorialIndexingAll')}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('admin.editorialIndexingHint')}
                  </ThemedText>
                  {editorialError ? (
                    <ThemedText accessibilityRole="alert">{editorialError}</ThemedText>
                  ) : null}
                </View>
                <Switch
                  accessibilityLabel={t('admin.editorialIndexingAll')}
                  value={editorialEnabled}
                  disabled={editorialBusy || loading}
                  onValueChange={(value) => void toggleAllEditorial(value)}
                />
              </ThemedView>
            ) : null}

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
                    accessibilityLabel={t('admin.indexPage', { name: item.name })}
                    value={item.isIndexable}
                    disabled={!item.toggleable || (item.pageType === 'editorial' && editorialBusy)}
                    onValueChange={() => toggle(item)}
                  />
                </ThemedView>
              ))
            )}

            <View style={styles.pager}>
              <Button
                accessibilityRole="button"
                title={t('admin.previousPage')}
                variant="secondary"
                disabled={!canPrev}
                onPress={() => load(offset - PAGE_SIZE)}
              />
              <ThemedText type="small">
                {total === 0 ? 0 : offset + 1}–{Math.min(offset + PAGE_SIZE, total)} / {total}
              </ThemedText>
              <Button
                accessibilityRole="button"
                title={t('admin.nextPage')}
                variant="secondary"
                disabled={!canNext}
                onPress={() => load(offset + PAGE_SIZE)}
              />
            </View>
          </>
        ) : null}

        {/* Keep selections and in-flight jobs when switching to the indexing tab. */}
        <View style={[styles.languagePanel, tab !== 'languages' && { display: 'none' }]}>
          <AdminLanguageManager />
        </View>
      </RefreshableScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: Spacing.three, gap: Spacing.two, ...contentColumn() },
  filters: { gap: Spacing.two },
  languagePanel: { gap: Spacing.two },
  languageWidth: { ...contentColumn(1120) },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  headingText: { flexGrow: 1, flexShrink: 1, flexBasis: 240, gap: 4 },
  heading: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  search: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minHeight: 40,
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
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
