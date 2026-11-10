import { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import en from '@/i18n/locales/en.json';
import { getLanguageResourceData, saveLanguageEntry } from '@/lib/api/seo-admin';

export type LanguageFixTarget = { code: string; name: string };

type LocaleNode = Record<string, unknown>;

/** All dot-path keys of the bundled English source, minus the `legal`
 *  section that is never machine-translated (mirrors the backend's
 *  flattenLocale + isTranslatableLeaf). */
function englishKeys(): string[] {
  const keys: string[] = [];
  const walk = (node: LocaleNode, path: string[]) => {
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string') {
        if (path[0] !== 'legal') keys.push([...path, key].join('.'));
      } else if (value && typeof value === 'object' && !Array.isArray(value)) {
        walk(value as LocaleNode, [...path, key]);
      }
    }
  };
  walk(en as LocaleNode, []);
  return keys;
}

function valueAt(node: LocaleNode | null, key: string): string | undefined {
  let current: unknown = node;
  for (const segment of key.split('.')) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as LocaleNode)[segment];
  }
  return typeof current === 'string' ? current : undefined;
}

function setValueAt(node: LocaleNode, key: string, value: string): void {
  const segments = key.split('.');
  let current = node;
  for (let index = 0; index < segments.length - 1; index++) {
    const child = current[segments[index]];
    if (typeof child !== 'object' || child === null) current[segments[index]] = {};
    current = current[segments[index]] as LocaleNode;
  }
  current[segments[segments.length - 1]] = value;
}

const EN_KEYS = englishKeys();

/**
 * Completes an unfinished language by hand. The list is everything the
 * English source has that the stored draft is missing; entering a
 * translation saves it into the PG draft (bumping its version) and records
 * the pair in the translation cache with provider 'manual', so the next
 * generation takes these strings as-is instead of sending them to a
 * provider.
 */
export function AdminLanguageFix({
  target,
  onClose,
  onSaved,
}: {
  target: LanguageFixTarget | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Modal visible={!!target} transparent animationType="fade" onRequestClose={onClose}>
      {target ? <FixSheet target={target} onClose={onClose} onSaved={onSaved} /> : null}
    </Modal>
  );
}

function FixSheet({
  target,
  onClose,
  onSaved,
}: {
  target: LanguageFixTarget;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [draftData, setDraftData] = useState<LocaleNode | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = useCallback(async (code: string) => {
    try {
      setDraftData((await getLanguageResourceData(code)) as LocaleNode);
    } catch {
      // No draft yet is a normal case: everything is missing, the first fix
      // creates a sparse draft.
      setDraftData(null);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(target.code);
  }, [target.code, load]);

  const missingKeys = useMemo(
    () => EN_KEYS.filter((key) => valueAt(draftData, key) === undefined),
    [draftData],
  );
  const selected = missingKeys.find((key) => key === selectedKey) ?? null;
  const selectedSource = selected ? valueAt(en as LocaleNode, selected) : undefined;

  const pick = (key: string) => {
    setSelectedKey(key);
    setValue('');
    setSaveError(null);
  };

  const save = async () => {
    if (!selected || !value.trim() || busy) return;
    setBusy(true);
    setSaveError(null);
    try {
      await saveLanguageEntry(target.code, selected, value.trim());
      setDraftData((previous) => {
        const next = structuredClone(previous ?? {});
        setValueAt(next, selected, value.trim());
        return next;
      });
      // The key is translated now: it leaves the missing list on re-render.
      setSelectedKey(null);
      setValue('');
      onSaved();
    } catch (error) {
      const issue = (error as { details?: { issue?: string } }).details?.issue;
      setSaveError(issue ?? t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.backdrop}>
      {/* Backdrop is a sibling of the sheet (RN stopPropagation is unreliable). */}
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <Pressable
        style={[styles.sheet, { backgroundColor: theme.background, borderColor: theme.border }]}
      >
        <ThemedText type="smallBold">
          {t('admin.languageFixTitle', { language: target.name })}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('admin.languageFixHint')}
        </ThemedText>
        <ThemedText type="smallBold">{t('admin.languageFixKeyListLabel')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('admin.languageFixRemaining', { count: missingKeys.length })}
        </ThemedText>
        <ScrollView style={styles.list} nestedScrollEnabled>
          {missingKeys.map((key) => (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityLabel={key}
              accessibilityState={{ selected: key === selectedKey }}
              onPress={() => pick(key)}
              style={[
                styles.row,
                { borderColor: theme.border },
                key === selectedKey && { backgroundColor: theme.backgroundSelected },
              ]}
            >
              <ThemedText type="small" style={styles.rowKey} numberOfLines={1}>
                {key}
              </ThemedText>
            </Pressable>
          ))}
          {!missingKeys.length ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('admin.languageFixEmpty')}
            </ThemedText>
          ) : null}
        </ScrollView>
        {selected ? (
          <View style={styles.form}>
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={3}>
              {selectedSource ?? selected}
            </ThemedText>
            <TextInput
              value={value}
              onChangeText={setValue}
              placeholder={t('admin.languageFixValuePlaceholder')}
              placeholderTextColor={theme.textSecondary}
              autoFocus
              style={[styles.input, { borderColor: theme.border, color: theme.text }]}
            />
            {saveError ? (
              <ThemedText type="small" style={{ color: theme.danger }}>
                {saveError}
              </ThemedText>
            ) : null}
            <Button
              title={t('admin.languageFixSave')}
              variant="secondary"
              accessibilityRole="button"
              loading={busy}
              disabled={!value.trim()}
              onPress={() => void save()}
            />
          </View>
        ) : null}
        <Button
          title={t('common.close')}
          variant="ghost"
          accessibilityRole="button"
          onPress={onClose}
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.two,
  },
  sheet: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '85%',
    borderWidth: 1,
    borderRadius: 12,
    padding: Spacing.two,
    gap: Spacing.two,
  },
  list: { flexGrow: 0, maxHeight: 260 },
  row: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: Spacing.one,
    paddingVertical: 8,
    marginBottom: Spacing.one,
  },
  rowKey: { flexShrink: 1 },
  form: { gap: Spacing.one },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    minHeight: 44,
  },
});
