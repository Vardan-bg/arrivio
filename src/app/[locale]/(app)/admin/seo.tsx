import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Clipboard from 'expo-clipboard';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { useLocale } from '@/contexts/locale';
import {
  addLanguage,
  getSeoCatalog,
  publishAllLanguageResources,
  publishLanguageResources,
  saveLanguageResources,
  setIndexable,
  translateLocales,
  type SeoCatalogItem,
  type SeoPageType,
} from '@/lib/api/seo-admin';

const PAGE_SIZE = 20;
const TYPES: (SeoPageType | 'all')[] = ['all', 'static', 'organization', 'queue', 'event'];
const COUNTS_KEY = 'arrivio.translateCounts';

/** Admin-only: control whether each public page is eligible for indexing. */
export default function SeoAdminScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { profile, isLoading } = useAuth();
  const { languages, refreshLanguages } = useLocale();

  const [items, setItems] = useState<SeoCatalogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [q, setQ] = useState('');
  const [type, setType] = useState<SeoPageType | 'all'>('all');
  const [loading, setLoading] = useState(true);
  const [lang, setLang] = useState({ code: '', english: '', native: '', flag: '', rtl: false });
  const [adding, setAdding] = useState(false);

  const [selected, setSelected] = useState<string[]>([]);
  const [translating, setTranslating] = useState(false);
  const [translated, setTranslated] = useState<Record<string, Record<string, unknown>> | null>(null);
  const [translateMsg, setTranslateMsg] = useState<string | null>(null);
  /** Language code currently publishing ('*' = publish-all). */
  const [publishing, setPublishing] = useState<string | null>(null);
  const [publishMsg, setPublishMsg] = useState<string | null>(null);
  /** How many times each language's UI file has been generated (local). */
  const [counts, setCounts] = useState<Record<string, number>>({});

  const translatable = languages.filter((l) => l.code !== 'en');
  const allSelected = translatable.length > 0 && selected.length === translatable.length;

  const fieldPlaceholders: Record<'code' | 'english' | 'native' | 'flag', string> = {
    code: t('admin.fieldCode', 'code, e.g. hy'),
    english: t('admin.fieldEnglish', 'English name'),
    native: t('admin.fieldNative', 'Native name'),
    flag: t('admin.fieldFlag', 'flag, 1 emoji (e.g. 🇦🇲)'),
  };

  useEffect(() => {
    AsyncStorage.getItem(COUNTS_KEY)
      .then((raw) => {
        if (raw) setCounts(JSON.parse(raw) as Record<string, number>);
      })
      .catch(() => {});
  }, []);

  function bumpCounts(codes: string[]) {
    setCounts((prev) => {
      const next = { ...prev };
      for (const code of codes) next[code] = (next[code] ?? 0) + 1;
      void AsyncStorage.setItem(COUNTS_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }

  function toggleLocale(code: string) {
    setSelected((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  }

  async function runTranslate() {
    if (selected.length === 0) return;
    setTranslating(true);
    setTranslateMsg(null);
    try {
      const files = await translateLocales(selected);
      setTranslated(files);
      bumpCounts(Object.keys(files));
      setTranslateMsg(t('admin.translateReady', { count: Object.keys(files).length }));
    } catch {
      setTranslateMsg(t('common.error'));
    } finally {
      setTranslating(false);
    }
  }

  async function saveLocale(code: string) {
    const data = translated?.[code];
    if (!data) return;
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
      setTranslateMsg(t('admin.translateCopied', { file: `${code}.json` }));
    }
  }

  /** Save the generated JSON to PG, then publish it to Storage (versioned). */
  async function publishLocale(code: string) {
    const data = translated?.[code];
    if (!data) return;
    setPublishing(code);
    setPublishMsg(null);
    try {
      await saveLanguageResources(code, data);
      await publishLanguageResources(code);
      setPublishMsg(t('admin.published', { code }));
    } catch {
      setPublishMsg(t('common.error'));
    } finally {
      setPublishing(null);
    }
  }

  /** Republish every stored locale + the manifest. */
  async function publishAll() {
    setPublishing('*');
    setPublishMsg(null);
    try {
      const codes = await publishAllLanguageResources();
      setPublishMsg(t('admin.publishedAll', { count: codes.length }));
    } catch {
      setPublishMsg(t('common.error'));
    } finally {
      setPublishing(null);
    }
  }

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
      <ScrollView contentContainerStyle={styles.scroll}>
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
          <Button title="‹" variant="secondary" disabled={!canPrev} onPress={() => load(offset - PAGE_SIZE)} />
          <ThemedText type="small">
            {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} / {total}
          </ThemedText>
          <Button title="›" variant="secondary" disabled={!canNext} onPress={() => load(offset + PAGE_SIZE)} />
        </View>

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
          <ThemedText type="smallBold">{t('admin.translateTitle', 'Translate UI')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('admin.translateHint', 'Generate locale files from English, then download and drop them into src/i18n/locales/.')}
          </ThemedText>
          <View style={styles.chips}>
            <Pressable
              onPress={() =>
                setSelected(allSelected ? [] : translatable.map((l) => l.code))
              }
              style={[styles.chip, { borderColor: theme.primary }]}
            >
              <ThemedText type="small" style={{ color: theme.primary }}>
                {allSelected ? t('admin.clearAll', 'Clear') : t('admin.selectAll', 'Select all')}
              </ThemedText>
            </Pressable>
            {translatable.map((l) => (
              <Pressable
                key={l.code}
                onPress={() => toggleLocale(l.code)}
                style={[
                  styles.chip,
                  { borderColor: theme.border },
                  selected.includes(l.code) && { backgroundColor: theme.backgroundSelected },
                ]}
              >
                <ThemedText type="small">{l.nativeName}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {counts[l.code] ?? 0}
                </ThemedText>
              </Pressable>
            ))}
          </View>
          <View style={styles.langRow}>
            <Button
              title={t('admin.translateGenerate', 'Generate')}
              loading={translating}
              disabled={selected.length === 0}
              onPress={runTranslate}
            />
            <Button
              title={t('admin.publishAll', 'Publish all')}
              variant="secondary"
              loading={publishing === '*'}
              disabled={publishing !== null}
              onPress={publishAll}
            />
            {translated &&
              Object.keys(translated).map((code) => (
                <Button
                  key={code}
                  title={t('admin.publishOne', { code })}
                  loading={publishing === code}
                  disabled={publishing !== null && publishing !== code}
                  onPress={() => publishLocale(code)}
                />
              ))}
            {translated &&
              Object.keys(translated).map((code) => (
                <Button
                  key={`dl-${code}`}
                  title={`⬇ ${code}.json`}
                  variant="secondary"
                  onPress={() => saveLocale(code)}
                />
              ))}
          </View>
          {(publishMsg ?? translateMsg) && (
            <ThemedText type="small" themeColor="textSecondary">
              {publishMsg ?? translateMsg}
            </ThemedText>
          )}
        </ThemedView>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: Spacing.three, gap: Spacing.two },
  filters: { gap: Spacing.two },
  search: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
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
    borderRadius: 10,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  langRow: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center', flexWrap: 'wrap' },
  langInput: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, minWidth: 90, flex: 1 },
});
