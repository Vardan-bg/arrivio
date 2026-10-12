import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useLocale } from '@/contexts/locale';
import { lhref } from '@/lib/i18n/href';
import { createOrganization } from '@/lib/api/organizations';
import { generateCreateTranslations } from '@/lib/api/translations';
import { RequireRole } from '@/lib/guards';
import { emptyOrgForm, OrgForm, type OrgFormValue } from '@/components/org-form';

export default function CreateOrgScreen() {
  const { t } = useTranslation();
  const { user, refreshProfile } = useAuth();
  const { locale, languages } = useLocale();
  const [form, setForm] = useState<OrgFormValue>(emptyOrgForm);
  const [saving, setSaving] = useState(false);

  const patch = (p: Partial<OrgFormValue>) => setForm((prev) => ({ ...prev, ...p }));
  const targetLocales = languages.map((lang) => lang.code).filter((code) => code !== locale);
  // The languages list can be a bundled fallback: only pin a locale the DB knows.
  const knownLocale = languages.some((lang) => lang.code === locale) ? locale : undefined;

  async function handleCreate() {
    if (!form.name.trim() || !user) return;
    setSaving(true);
    const org = await createOrganization({
      name: form.name.trim(),
      description: form.description.trim() || null,
      category: form.category || null,
      country: form.country.trim() || null,
      country_code: form.countryCode.trim() || null,
      city: form.city.trim() || null,
      state_region: form.stateRegion.trim() || null,
      address: form.address.trim() || null,
      postcode: form.postcode.trim() || null,
      latitude: form.latitude,
      longitude: form.longitude,
      contact_email: form.contactEmail.trim() || null,
      contact_phone: form.contactPhone.trim() || null,
      website: form.website.trim() || null,
      registration_id: form.registrationId.trim() || null,
      owner_id: user.id,
      default_locale: knownLocale,
    });
    setSaving(false);
    if (!org) return;
    // Queue the (unmetered, text-API) translations and leave immediately: the
    // job row itself is the pending marker and the org page renders the status
    // banner from it. Never throws — creation must not fail for this.
    await generateCreateTranslations('org', org.id, targetLocales);
    await refreshProfile();
    router.replace(`${lhref('')}/organizations/${org.id}` as any);
  }

  return (
    <RequireRole role="owner">
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <ScrollView contentContainerStyle={styles.inner}>
          <ThemedText type="title">{t('org.createTitle')}</ThemedText>
          <ThemedView style={{ gap: Spacing.three }}>
            <OrgForm value={form} onPatch={patch} />
            {targetLocales.length > 0 ? (
              <ThemedText type="small">
                {t('translations.createHint', { count: targetLocales.length })}
              </ThemedText>
            ) : null}
            <Button
              title={saving ? t('common.saving') : t('common.save')}
              onPress={handleCreate}
              disabled={saving || !form.name.trim()}
            />
          </ThemedView>
        </ScrollView>
      </SafeAreaView>
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: {
    padding: Spacing.four,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
});
