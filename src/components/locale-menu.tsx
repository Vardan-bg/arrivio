import { Pressable } from '@/components/ui/pressable';
import { useMemo, useState } from 'react';
import { FlatList, Modal, StyleSheet, TextInput, View } from 'react-native';
import { usePathname } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLocale } from '@/contexts/locale';
import type { Language } from '@/lib/i18n/languages';
import { POPULAR_LANGUAGES } from '@/lib/i18n/flags';
import { LanguageFlag } from '@/components/language-flag';

/**
 * Language dropdown for the top bar: searchable list, flag images, popular
 * languages pinned on top. Selecting one updates the UI locale and re-points the
 * current URL at the same path under the new locale prefix.
 */
export function LocaleMenu() {
  const theme = useTheme();
  const pathname = usePathname();
  const { locale, setLocale, languages, runtimeLocales } = useLocale();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const ordered = useMemo(() => {
    // Only bundled/published languages are selectable; enabled-but-unpublished
    // registry rows belong to the admin translation panel, not the public menu.
    const selectable = languages.filter((l) => runtimeLocales.includes(l.code));
    const popular = POPULAR_LANGUAGES.map((c) => selectable.find((l) => l.code === c)).filter(
      (l): l is Language => Boolean(l),
    );
    const rest = selectable.filter((l) => !POPULAR_LANGUAGES.includes(l.code));
    return [...popular, ...rest];
  }, [languages, runtimeLocales]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ordered;
    return ordered.filter(
      (l) =>
        l.code.toLowerCase().includes(q) ||
        l.englishName.toLowerCase().includes(q) ||
        l.nativeName.toLowerCase().includes(q),
    );
  }, [ordered, query]);

  function choose(code: string) {
    setOpen(false);
    setQuery('');
    // Persist even when the language already matches the current page: choosing
    // it explicitly is the record the bare-domain redirect follows later.
    setLocale(code, { persist: true });
  }

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={styles.trigger}
        accessibilityRole="button"
        accessibilityLabel="Change language"
      >
        <LanguageFlag code={locale} flag={languages.find((l) => l.code === locale)?.flag} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          {/* Backdrop is a sibling, not a parent, so taps inside the sheet
              (e.g. the search field) don't bubble up and close it. */}
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
          <ThemedView style={[styles.sheet, { borderColor: theme.border }]}>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search language"
              placeholderTextColor={theme.textSecondary}
              autoCorrect={false}
              style={[styles.search, { color: theme.text, borderColor: theme.border }]}
            />
            <FlatList
              data={filtered}
              keyExtractor={(item) => item.code}
              style={styles.list}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <Pressable
                  href={`/${item.code}${pathname.replace(/^\/[^/]+/, '')}`}
                  replace
                  onPress={(event) => {
                    if (item.code === locale) event?.preventDefault();
                    choose(item.code);
                  }}
                  style={styles.row}
                >
                  <LanguageFlag code={item.code} flag={item.flag} />
                  <View style={styles.labels}>
                    <ThemedText>{item.nativeName}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {item.englishName}
                    </ThemedText>
                  </View>
                  {item.code === locale ? <ThemedText>✓</ThemedText> : null}
                </Pressable>
              )}
            />
          </ThemedView>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    minWidth: 32,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
  },
  sheet: {
    marginTop: 56,
    marginRight: 8,
    width: 260,
    maxHeight: 440,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: Spacing.two,
  },
  search: {
    marginHorizontal: Spacing.two,
    marginBottom: Spacing.one,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  list: { paddingHorizontal: Spacing.two, maxHeight: 360 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  labels: { flex: 1 },
});
