import { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  deleteLanguageEntry,
  getLanguageResourceData,
  saveLanguageEntry,
} from '@/lib/api/seo-admin';

export type LanguageFixTarget = { code: string; name: string };

type MissingEntry = { key: string; source: string };
type ManualEntry = { key: string; value: string; source: string };
type FailedEntry = { key: string; issue: string; previous: string | null };

type FixPayload = {
  missing: MissingEntry[];
  manual: ManualEntry[];
  failed: FailedEntry[];
  translated: number;
  total: number;
};

/**
 * Completes an unfinished language by hand. The key lists come from the
 * backend (single source of truth — the same English source and draft the
 * manager row counts against): the missing list is every untranslated
 * string, the saved list is everything pinned manually, the rejected list is
 * the still-unresolved strings whose last candidate failed validation (the
 * candidate is offered as the starting value). Entering a translation saves
 * it into the PG draft (bumping its version) and records the pair in the
 * translation cache with provider 'manual', so the next generation takes
 * these strings as-is; deleting a saved fix removes both, so the string is
 * translated again on the next generation.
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
  const [payload, setPayload] = useState<FixPayload | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedSource, setSelectedSource] = useState<string | undefined>(undefined);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Set when the backend rejects the value only on a heuristic guard
  // (script/latin-leak): the admin may confirm and save anyway.
  const [overrideOffered, setOverrideOffered] = useState(false);

  const load = useCallback(async (code: string) => {
    try {
      const data = await getLanguageResourceData(code);
      setPayload({
        missing: data.missing,
        manual: data.manual,
        failed: data.failed,
        translated: data.translated,
        total: data.total,
      });
      setLoadFailed(false);
    } catch {
      // No draft yet is a normal case: everything is missing, the first fix
      // creates a sparse draft.
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(target.code);
  }, [target.code, load]);

  const missing = useMemo(() => payload?.missing ?? [], [payload]);
  const manual = useMemo(() => payload?.manual ?? [], [payload]);
  const failed = useMemo(() => payload?.failed ?? [], [payload]);
  // Failed keys are still missing, but they render in their own section —
  // listing them twice would double the rows and the a11y labels.
  const failedKeys = useMemo(() => new Set(failed.map((entry) => entry.key)), [failed]);
  const missingShown = useMemo(
    () => missing.filter((entry) => !failedKeys.has(entry.key)),
    [missing, failedKeys],
  );
  const selected = missing.find((entry) => entry.key === selectedKey) ?? null;
  const selectedFailed = failed.find((entry) => entry.key === selectedKey) ?? null;
  const editingManual = manual.find((entry) => entry.key === selectedKey) ?? null;

  const pick = (entry: MissingEntry) => {
    setSelectedKey(entry.key);
    setSelectedSource(entry.source);
    setValue('');
    setSaveError(null);
    setOverrideOffered(false);
  };

  // A rejected candidate opens the same form pre-filled: the admin tweaks the
  // provider's attempt instead of translating from scratch. Failed keys are a
  // subset of missing keys, so the English source comes from the missing list.
  const pickFailed = (entry: FailedEntry) => {
    setSelectedKey(entry.key);
    setSelectedSource(missing.find((candidate) => candidate.key === entry.key)?.source);
    setValue(entry.previous ?? '');
    setSaveError(null);
    setOverrideOffered(false);
  };

  const editManual = (entry: ManualEntry) => {
    setSelectedKey(entry.key);
    setSelectedSource(entry.source);
    setValue(entry.value);
    setSaveError(null);
    setOverrideOffered(false);
  };

  const save = async (allowIssues = false) => {
    if (!selectedKey || !value.trim() || busy) return;
    setBusy(true);
    setSaveError(null);
    setOverrideOffered(false);
    try {
      const result = await saveLanguageEntry(target.code, selectedKey, value.trim(), allowIssues);
      setPayload((previous) => ({
        missing: (previous?.missing ?? missing).filter((entry) => entry.key !== selectedKey),
        manual: [
          ...(previous?.manual ?? manual).filter((entry) => entry.key !== selectedKey),
          {
            key: selectedKey,
            value: value.trim(),
            source: selectedSource ?? missing.find((entry) => entry.key === selectedKey)?.source ?? '',
          },
        ].sort((a, b) => a.key.localeCompare(b.key)),
        failed: (previous?.failed ?? failed).filter((entry) => entry.key !== selectedKey),
        translated: result.translated,
        total: result.total,
      }));
      setSelectedKey(null);
      setSelectedSource(undefined);
      setValue('');
      onSaved();
    } catch (error) {
      const details = (error as { details?: { issue?: string; overridable?: boolean } }).details;
      setSaveError(details?.issue ?? t('common.error'));
      setOverrideOffered(details?.overridable === true);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (entry: ManualEntry) => {
    if (busy) return;
    setBusy(true);
    setSaveError(null);
    try {
      const result = await deleteLanguageEntry(target.code, entry.key);
      setPayload((previous) => {
        const current = previous ?? { missing, manual, failed, translated: 0, total: 0 };
        return {
          manual: current.manual.filter((item) => item.key !== entry.key),
          missing: current.missing,
          failed: current.failed,
          translated: result.translated,
          total: result.total,
        };
      });
      // The un-fixed string is untranslated again: refresh the missing list
      // from the backend so the dialog stays the mirror of the draft.
      await load(target.code);
      if (selectedKey === entry.key) {
        setSelectedKey(null);
        setSelectedSource(undefined);
        setValue('');
      }
      onSaved();
    } catch {
      setSaveError(t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  const formOpen = selected !== null || selectedFailed !== null || editingManual !== null;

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
        {loadFailed ? (
          <ThemedText type="small" style={{ color: theme.danger }}>
            {t('common.error')}
          </ThemedText>
        ) : null}
        {manual.length ? (
          <>
            <ThemedText type="smallBold">{t('admin.languageFixSavedLabel')}</ThemedText>
            <ScrollView style={styles.list} nestedScrollEnabled>
              {manual.map((entry) => (
                <View
                  key={entry.key}
                  style={[styles.manualRow, { borderColor: theme.border }]}
                >
                  <ThemedText type="small" style={styles.manualText} numberOfLines={2}>
                    {'✓ '}
                    {entry.key}: {entry.value}
                  </ThemedText>
                  <View style={styles.manualActions}>
                    <Button
                      title="✎"
                      variant="ghost"
                      accessibilityRole="button"
                      accessibilityLabel={t('admin.languageFixEdit', { key: entry.key })}
                      disabled={busy}
                      onPress={() => editManual(entry)}
                    />
                    <Button
                      title="🗑"
                      variant="ghost"
                      accessibilityRole="button"
                      accessibilityLabel={t('admin.languageFixDelete', { key: entry.key })}
                      disabled={busy}
                      onPress={() => void remove(entry)}
                    />
                  </View>
                </View>
              ))}
            </ScrollView>
          </>
        ) : null}
        {failed.length ? (
          <>
            <ThemedText type="smallBold">{t('admin.languageFixFailedLabel')}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t('admin.languageFixFailedHint')}
            </ThemedText>
            <ScrollView style={styles.list} nestedScrollEnabled>
              {failed.map((entry) => (
                <Pressable
                  key={entry.key}
                  accessibilityRole="button"
                  accessibilityLabel={entry.key}
                  accessibilityState={{ selected: entry.key === selectedKey }}
                  onPress={() => pickFailed(entry)}
                  style={[
                    styles.row,
                    { borderColor: theme.border },
                    entry.key === selectedKey && { backgroundColor: theme.backgroundSelected },
                  ]}
                >
                  <ThemedText type="small" style={styles.rowKey} numberOfLines={1}>
                    {'⚠ '}
                    {entry.key}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                    {entry.issue}
                  </ThemedText>
                </Pressable>
              ))}
            </ScrollView>
          </>
        ) : null}
        <ThemedText type="smallBold">{t('admin.languageFixKeyListLabel')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('admin.languageFixRemaining', { count: missing.length })}
        </ThemedText>
        <ScrollView style={styles.list} nestedScrollEnabled>
          {missingShown.map((entry) => (
            <Pressable
              key={entry.key}
              accessibilityRole="button"
              accessibilityLabel={entry.key}
              accessibilityState={{ selected: entry.key === selectedKey }}
              onPress={() => pick(entry)}
              style={[
                styles.row,
                { borderColor: theme.border },
                entry.key === selectedKey && { backgroundColor: theme.backgroundSelected },
              ]}
            >
              <ThemedText type="small" style={styles.rowKey} numberOfLines={1}>
                {entry.key}
              </ThemedText>
            </Pressable>
          ))}
          {!missing.length ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('admin.languageFixEmpty')}
            </ThemedText>
          ) : null}
        </ScrollView>
        {formOpen ? (
          <View style={styles.form}>
            {selectedSource ? (
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={3}>
                {selectedSource}
              </ThemedText>
            ) : null}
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
            {overrideOffered ? (
              <Button
                title={t('admin.languageFixSaveAnyway')}
                variant="ghost"
                accessibilityRole="button"
                loading={busy}
                onPress={() => void save(true)}
              />
            ) : null}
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
  list: { flexGrow: 0, maxHeight: 200 },
  row: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: Spacing.one,
    paddingVertical: 8,
    marginBottom: Spacing.one,
  },
  rowKey: { flexShrink: 1 },
  manualRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    paddingVertical: 4,
    gap: Spacing.one,
  },
  manualText: { flexShrink: 1, flexGrow: 1 },
  manualActions: { flexDirection: 'row' },
  form: { gap: Spacing.one },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    minHeight: 44,
  },
});
