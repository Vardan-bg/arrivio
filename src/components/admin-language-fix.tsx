import { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import en from '@/i18n/locales/en.json';
import { getLanguageResourceData, saveLanguageEntry, saveLanguageTerm } from '@/lib/api/seo-admin';

export type LanguageFixTarget = { code: string; name: string };
export type LanguageFixEntry = { code: string; key: string; issue: string; category: string };

/** Resolve a dot-path key against the bundled English source (display only —
 *  the backend re-resolves and validates the key itself). */
function englishSourceOf(key: string): string | undefined {
  let node: unknown = en;
  for (const segment of key.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined;
    node = (node as Record<string, unknown>)[segment];
  }
  return typeof node === 'string' ? node : undefined;
}

function draftValueOf(data: Record<string, unknown> | null, key: string): string | undefined {
  let node: unknown = data;
  for (const segment of key.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined;
    node = (node as Record<string, unknown>)[segment];
  }
  return typeof node === 'string' ? node : undefined;
}

/**
 * Manual fixes for strings a translation job could not translate. The list
 * comes from the last job's diagnostics; a checkmark marks strings that
 * already have a value in the draft (from an earlier fix) — they stay
 * selectable and editable. Saving patches the PG draft and records the pair
 * in the translation cache (provider 'manual'), so the next generation takes
 * it without any provider call.
 */
export function AdminLanguageFix({
  target,
  entries,
  onClose,
  onSaved,
}: {
  target: LanguageFixTarget | null;
  entries: LanguageFixEntry[];
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Modal visible={!!target} transparent animationType="fade" onRequestClose={onClose}>
      {target ? (
        <FixSheet target={target} entries={entries} onClose={onClose} onSaved={onSaved} />
      ) : null}
    </Modal>
  );
}

function FixSheet({
  target,
  entries,
  onClose,
  onSaved,
}: {
  target: LanguageFixTarget;
  entries: LanguageFixEntry[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const codes = useMemo(
    () => [...new Set(entries.map((entry) => entry.code))],
    [entries],
  );
  const [code, setCode] = useState(target.code);
  // A target language may have no failures of its own; fall back to the first.
  const activeCode = codes.includes(code) ? code : (codes[0] ?? code);
  const [draftData, setDraftData] = useState<Record<string, unknown> | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [pinTerm, setPinTerm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedKeys, setSavedKeys] = useState<Set<string>>(new Set());

  const load = useCallback(async (targetCode: string) => {
    try {
      setDraftData(await getLanguageResourceData(targetCode));
      setLoadError(false);
    } catch {
      // No draft yet is a normal case (the first fix creates it).
      setDraftData(null);
      setLoadError(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(activeCode);
  }, [activeCode, load]);

  const rows = entries.filter((entry) => entry.code === activeCode);
  const selected = rows.find((entry) => entry.key === selectedKey) ?? null;
  const selectedSource = selected ? englishSourceOf(selected.key) : undefined;

  const pick = (entry: LanguageFixEntry) => {
    setSelectedKey(entry.key);
    setValue(draftValueOf(draftData, entry.key) ?? '');
    setPinTerm(false);
    setSaveError(null);
  };

  const save = async () => {
    console.log("SAVE CALLED", { hasSelected: !!selected, value, busy });
    if (!selected || !value.trim() || busy) return;
    setBusy(true);
    setSaveError(null);
    try {
      await saveLanguageEntry(activeCode, selected.key, value.trim());
      if (pinTerm && selectedSource) {
        await saveLanguageTerm(activeCode, selectedSource, value.trim());
      }
      setDraftData((previous) => {
        const next = structuredClone(previous ?? {});
        const segments = selected.key.split('.');
        let node: Record<string, unknown> = next;
        for (let index = 0; index < segments.length - 1; index++) {
          const child = node[segments[index]];
          if (typeof child !== 'object' || child === null) node[segments[index]] = {};
          node = node[segments[index]] as Record<string, unknown>;
        }
        node[segments[segments.length - 1]] = value.trim();
        return next;
      });
      setSavedKeys((previous) => new Set(previous).add(`${activeCode}:${selected.key}`));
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
        {loadError ? (
          <ThemedText type="small" style={{ color: theme.danger }}>
            {t('common.error')}
          </ThemedText>
        ) : null}
        {codes.length > 1 ? (
          <View style={styles.chips}>
            {codes.map((entryCode) => (
              <Button
                key={entryCode}
                title={entryCode}
                variant={entryCode === activeCode ? 'secondary' : 'ghost'}
                onPress={() => {
                  setCode(entryCode);
                  setSelectedKey(null);
                  setValue('');
                  setSaveError(null);
                }}
              />
            ))}
          </View>
        ) : null}
        <ThemedText type="smallBold">{t('admin.languageFixKeyListLabel')}</ThemedText>
        <ScrollView style={styles.list} nestedScrollEnabled>
          {rows.map((entry) => {
            const hasValue =
              savedKeys.has(`${entry.code}:${entry.key}`) ||
              draftValueOf(draftData, entry.key) !== undefined;
            const active = entry.key === selectedKey;
            return (
              <Pressable
                key={entry.key}
                accessibilityRole="checkbox"
                accessibilityLabel={entry.key}
                accessibilityState={{ checked: hasValue, selected: active }}
                onPress={() => pick(entry)}
                style={[
                  styles.row,
                  { borderColor: theme.border },
                  active && { backgroundColor: theme.backgroundSelected },
                ]}
              >
                <ThemedText style={{ color: hasValue ? theme.success : theme.textSecondary }}>
                  {hasValue ? '✓' : '○'}
                </ThemedText>
                <ThemedText type="small" style={styles.rowKey} numberOfLines={1}>
                  {entry.key}
                </ThemedText>
              </Pressable>
            );
          })}
          {!rows.length ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('admin.languageFixEmpty')}
            </ThemedText>
          ) : null}
        </ScrollView>
        {selected ? (
          <View style={styles.form}>
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={3}>
              {selectedSource ?? selected.key}
            </ThemedText>
            <TextInput
              value={value}
              onChangeText={setValue}
              placeholder={t('admin.languageFixValuePlaceholder')}
              placeholderTextColor={theme.textSecondary}
              style={[styles.input, { borderColor: theme.border, color: theme.text }]}
            />
            {selected.category === 'untranslated' ? (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityLabel={t('admin.languageFixPinTerm')}
                accessibilityState={{ checked: pinTerm }}
                onPress={() => setPinTerm((previous) => !previous)}
                style={styles.pinRow}
              >
                <ThemedText style={{ color: pinTerm ? theme.primary : theme.textSecondary }}>
                  {pinTerm ? '☑' : '☐'}
                </ThemedText>
                <ThemedText type="small">{t('admin.languageFixPinTerm')}</ThemedText>
              </Pressable>
            ) : null}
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  list: { flexGrow: 0, maxHeight: 220 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: Spacing.one,
    paddingVertical: 6,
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
  pinRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
});
