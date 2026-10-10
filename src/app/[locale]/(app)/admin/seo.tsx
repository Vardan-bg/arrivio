import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Switch, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import {
  addLanguage,
  getSeoCatalog,
  setIndexable,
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

  const [items, setItems] = useState<SeoCatalogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [q, setQ] = useState('');
  const [type, setType] = useState<SeoPageType | 'all'>('all');
  const [loading, setLoading] = useState(true);
  const [lang, setLang] = useState({ code: '', english: '', native: '' });
  const [adding, setAdding] = useState(false);

  const load = useCallback(
    async (nextOffset = offset) => {
      setLoading(true);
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
        setLoading(false);
      }
    },
    [offset, q, type],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps
    void load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, type]);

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

      <FlatList
        data={items}
        keyExtractor={(item) => `${item.pageType}:${item.id}`}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <ThemedView style={styles.center}>
            <ThemedText>{loading ? t('common.loading') : t('common.notFound')}</ThemedText>
          </ThemedView>
        }
        renderItem={({ item }) => (
          <ThemedView style={[styles.row, { borderColor: theme.border }]}>
            <View style={styles.rowText}>
              <ThemedText type="smallBold">{item.name}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {item.pageType} · {item.path}
              </ThemedText>
            </View>
            <Switch value={item.isIndexable} onValueChange={() => toggle(item)} />
          </ThemedView>
        )}
      />

      <View style={styles.pager}>
        <Button title="‹" variant="secondary" disabled={!canPrev} onPress={() => load(offset - PAGE_SIZE)} />
        <ThemedText type="small">
          {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} / {total}
        </ThemedText>
        <Button title="›" variant="secondary" disabled={!canNext} onPress={() => load(offset + PAGE_SIZE)} />
      </View>

      <ThemedView style={[styles.langForm, { borderColor: theme.border }]}>
        <ThemedText type="smallBold">{t('admin.addLanguage', 'Add language')}</ThemedText>
        <View style={styles.langRow}>
          {(['code', 'english', 'native'] as const).map((field) => (
            <TextInput
              key={field}
              value={lang[field]}
              onChangeText={(v) => setLang((prev) => ({ ...prev, [field]: v }))}
              placeholder={field}
              autoCapitalize="none"
              placeholderTextColor={theme.textSecondary}
              style={[styles.langInput, { color: theme.text, borderColor: theme.border }]}
            />
          ))}
          <Button
            title={t('common.add')}
            loading={adding}
            disabled={!lang.code || !lang.english || !lang.native}
            onPress={async () => {
              setAdding(true);
              try {
                await addLanguage({ code: lang.code, englishName: lang.english, nativeName: lang.native });
                setLang({ code: '', english: '', native: '' });
              } finally {
                setAdding(false);
              }
            }}
          />
        </View>
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  filters: { padding: Spacing.four, gap: Spacing.two },
  search: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  list: { paddingHorizontal: Spacing.four, gap: Spacing.two },
  center: { padding: Spacing.four, alignItems: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  rowText: { flex: 1, gap: 2 },
  pager: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.four,
  },
  langForm: {
    margin: Spacing.four,
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  langRow: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center', flexWrap: 'wrap' },
  langInput: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, minWidth: 90, flex: 1 },
});
