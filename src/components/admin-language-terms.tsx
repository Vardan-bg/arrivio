import { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  deleteLanguageTerm,
  getLanguageTerms,
  saveLanguageTerm,
  type LanguageTerm,
} from '@/lib/api/seo-admin';

export type LanguageTermsTarget = { code: string; name: string };

/**
 * Admin-curated terminology of one language. Terms pinned here are injected
 * into the locale-translation prompt as mandatory renderings, so an admin can
 * fix a word the providers keep leaving in English (push, hash, ...) once
 * instead of re-failing it on every generation.
 */
export function AdminLanguageTerms({
  target,
  prefillSource,
  onClose,
}: {
  target: LanguageTermsTarget | null;
  /** Pre-filled English term (e.g. opened from an "untranslated words" failure). */
  prefillSource?: string;
  onClose: () => void;
}) {
  return (
    <Modal visible={!!target} transparent animationType="fade" onRequestClose={onClose}>
      {target ? (
        <TermsSheet
          key={target.code}
          target={target}
          prefillSource={prefillSource}
          onClose={onClose}
        />
      ) : null}
    </Modal>
  );
}

/** Mounted per language, so the form state initializes from the opening props. */
function TermsSheet({
  target,
  prefillSource,
  onClose,
}: {
  target: LanguageTermsTarget;
  prefillSource?: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [terms, setTerms] = useState<LanguageTerm[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [source, setSource] = useState(prefillSource ?? '');
  const [translation, setTranslation] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (code: string) => {
    setLoading(true);
    try {
      setTerms(await getLanguageTerms(code));
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(target.code);
  }, [target, load]);

  const save = async () => {
    if (!target || !source.trim() || !translation.trim() || busy) return;
    setBusy(true);
    try {
      await saveLanguageTerm(target.code, source.trim(), translation.trim());
      setSource('');
      setTranslation('');
      await load(target.code);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (term: LanguageTerm) => {
    if (!target || busy) return;
    setBusy(true);
    try {
      await deleteLanguageTerm(target.code, term.source);
      await load(target.code);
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
          {t('admin.languageTermsTitle', { language: target.name })}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('admin.languageTermsHint')}
        </ThemedText>
        {loadError ? (
          <ThemedText type="small" style={{ color: theme.danger }}>
            {t('admin.languageTermsLoadError')}
          </ThemedText>
        ) : null}
        <ScrollView style={styles.list} nestedScrollEnabled>
          {terms.map((term) => (
            <View key={term.source} style={[styles.termRow, { borderColor: theme.border }]}>
              <ThemedText type="small" style={styles.termText}>
                {term.source} → {term.translation}
              </ThemedText>
              <Button
                title="✕"
                variant="ghost"
                accessibilityRole="button"
                accessibilityLabel={t('admin.languageTermDelete', { term: term.source })}
                disabled={busy}
                onPress={() => void remove(term)}
              />
            </View>
          ))}
          {!loading && !terms.length ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('admin.languageTermsEmpty')}
            </ThemedText>
          ) : null}
        </ScrollView>
        <View style={styles.form}>
          <TextInput
            value={source}
            onChangeText={setSource}
            placeholder={t('admin.languageTermSource')}
            placeholderTextColor={theme.textSecondary}
            style={[styles.input, { borderColor: theme.border, color: theme.text }]}
          />
          <TextInput
            value={translation}
            onChangeText={setTranslation}
            placeholder={t('admin.languageTermTranslation')}
            placeholderTextColor={theme.textSecondary}
            style={[styles.input, { borderColor: theme.border, color: theme.text }]}
          />
          <Button
            title={t('admin.languageTermAdd')}
            variant="secondary"
            accessibilityRole="button"
            loading={busy}
            disabled={!source.trim() || !translation.trim()}
            onPress={() => void save()}
          />
        </View>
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
    maxWidth: 480,
    maxHeight: '80%',
    borderWidth: 1,
    borderRadius: 12,
    padding: Spacing.two,
    gap: Spacing.two,
  },
  list: { flexGrow: 0, gap: Spacing.one },
  termRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    paddingVertical: 4,
  },
  termText: { flexShrink: 1 },
  form: { gap: Spacing.one },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    minHeight: 44,
  },
});
