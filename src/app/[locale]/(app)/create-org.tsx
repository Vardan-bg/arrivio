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
import { createOrganization } from '@/lib/api/organizations';
import { RequireRole } from '@/lib/guards';
import { emptyOrgForm, OrgForm, type OrgFormValue } from '@/components/org-form';

export default function CreateOrgScreen() {
  const { t } = useTranslation();
  const { user, refreshProfile } = useAuth();
  const [form, setForm] = useState<OrgFormValue>(emptyOrgForm);
  const [saving, setSaving] = useState(false);

  const patch = (p: Partial<OrgFormValue>) => setForm((prev) => ({ ...prev, ...p }));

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
    });
    setSaving(false);
    if (org) {
      await refreshProfile();
      router.back();
    }
  }

  return (
    <RequireRole role="owner">
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <ScrollView contentContainerStyle={styles.inner}>
          <ThemedText type="title">{t('org.createTitle')}</ThemedText>
          <ThemedView style={{ gap: Spacing.three }}>
            <OrgForm value={form} onPatch={patch} />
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
