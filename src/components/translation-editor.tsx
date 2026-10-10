/* eslint-disable react-hooks/set-state-in-effect -- fields are loaded from the fetched bundle */
import { useEffect, useState } from 'react';
import { FlatList, Image, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { DEFAULT_LANGUAGES } from '@/lib/i18n/languages';
import { flagUrl } from '@/lib/i18n/flags';
import {
  getOrgTranslations,
  getQueueTranslations,
  saveOrgTranslation,
  saveQueueTranslation,
  type TranslationBundle,
} from '@/lib/api/translations';
import { geocodeAddress } from '@/lib/api/geo';

/**
 * Content-language editor for an entity. Pick a language, edit its text, Save.
 * Editing the entity's default language writes the canonical columns; any other
 * language writes a translation row (see the backend translations route).
 */
function Flag({ code }: { code: string }) {
  const uri = flagUrl(code);
  if (!uri) return null;
  return <Image source={{ uri }} style={{ width: 20, height: 15 }} />;
}

export function TranslationEditor({
  kind,
  id,
  includeAddress = false,
}: {
  kind: 'org' | 'queue';
  id: string;
  includeAddress?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [bundle, setBundle] = useState<TranslationBundle | null>(null);
  const [locale, setLocale] = useState('en');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [open, setOpen] = useState(false);
  const [locating, setLocating] = useState(false);

  const load = kind === 'org' ? getOrgTranslations : getQueueTranslations;
  const save = kind === 'org' ? saveOrgTranslation : saveQueueTranslation;

  useEffect(() => {
    let cancelled = false;
    load(id)
      .then((b) => {
        if (cancelled) return;
        setBundle(b);
        setLocale(b.defaultLocale);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id, load]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => {
    if (!bundle) return;
    const row =
      locale === bundle.defaultLocale
        ? bundle.canonical
        : bundle.translations.find((x) => x.locale === locale);
    setName(row?.name ?? '');
    setDescription(row?.description ?? '');
    setAddress(row?.address ?? '');
    setSaved(false);
  }, [bundle, locale]);

  const isDefault = bundle ? locale === bundle.defaultLocale : false;

  /**
   * K3: resolve the current address text and write it to the current content
   * language AND the default (English) language, so the field is populated even
   * if the geocoder doesn't localize to the selected language.
   */
  async function useLocation() {
    setLocating(true);
    try {
      const res = await geocodeAddress(address || name);
      if (!res) return;
      const nextAddress = res.label;
      setAddress(nextAddress);
      await save(id, locale, { name, description, address: nextAddress });
      if (bundle && locale !== bundle.defaultLocale) {
        await saveOrgTranslation(id, bundle.defaultLocale, { address: nextAddress });
      }
      setBundle(await load(id));
      setSaved(true);
    } finally {
      setLocating(false);
    }
  }

  async function onSave() {
    setSaving(true);
    setSaved(false);
    try {
      await save(id, locale, { name, description, ...(includeAddress ? { address } : {}) });
      setSaved(true);
      setBundle(await load(id));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ThemedView style={[styles.card, { borderColor: theme.border }]}>
      <ThemedText type="smallBold">{t('translations.title', 'Content language')}</ThemedText>
      <Pressable
        onPress={() => setOpen(true)}
        style={[styles.trigger, { borderColor: theme.border }]}
        accessibilityRole="button"
      >
        <View style={styles.triggerInner}>
          <Flag code={locale} />
          <ThemedText>
            {locale}
            {bundle && locale === bundle.defaultLocale ? ' •' : ''}
          </ThemedText>
        </View>
        <ThemedText themeColor="textSecondary">▾</ThemedText>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
          <ThemedView style={[styles.sheet, { borderColor: theme.border }]}>
            <FlatList
              data={DEFAULT_LANGUAGES}
              keyExtractor={(item) => item.code}
              style={styles.list}
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => {
                    setLocale(item.code);
                    setOpen(false);
                  }}
                  style={styles.row}
                >
                  <Flag code={item.code} />
                  <ThemedText style={styles.rowLabel}>{item.nativeName}</ThemedText>
                  {item.code === locale ? <ThemedText>✓</ThemedText> : null}
                </Pressable>
              )}
            />
          </ThemedView>
        </View>
      </Modal>
      <ThemedText type="small" themeColor="textSecondary">
        {isDefault
          ? t('translations.editingDefault', 'Editing the default language')
          : t('translations.editingTranslation', 'Editing a translation')}
      </ThemedText>
      <ThemedInput value={name} onChangeText={setName} placeholder={t('common.name', 'Name')} />
      <ThemedInput
        value={description}
        onChangeText={setDescription}
        placeholder={t('queue.description', 'Description')}
        multiline
      />
      {includeAddress ? (
        <>
          <ThemedInput value={address} onChangeText={setAddress} placeholder={t('org.address', 'Address')} />
          <Button
            title={t('org.useLocation', 'Use this location')}
            variant="secondary"
            loading={locating}
            onPress={useLocation}
          />
        </>
      ) : null}
      <View style={styles.actions}>
        <Button
          title={saved ? t('common.success', 'Saved') : t('common.save', 'Save')}
          loading={saving}
          onPress={onSave}
        />
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  triggerInner: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sheet: { width: 260, maxHeight: 420, borderWidth: 1, borderRadius: 12, paddingVertical: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: 8, paddingHorizontal: Spacing.three },
  rowLabel: { flex: 1 },
  list: { maxHeight: 340 },
  actions: { alignItems: 'flex-start' },
});
