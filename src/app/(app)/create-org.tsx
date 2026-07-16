import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { createOrganization } from '@/lib/api/organizations';

export default function CreateOrgScreen() {
  const { t } = useTranslation();
  const { user, refreshProfile } = useAuth();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleCreate() {
    if (!name.trim() || !user) return;
    setSaving(true);
    const org = await createOrganization({
      name: name.trim(),
      description: description.trim() || null,
      address: address.trim() || null,
      owner_id: user.id,
    });
    setSaving(false);
    if (org) {
      await refreshProfile();
      router.back();
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.inner}>
        <ThemedText type="title">{t('org.createTitle')}</ThemedText>

        <ThemedInput
          style={styles.input}
          placeholder={t('org.name')}
          value={name}
          onChangeText={setName}
        />
        <ThemedInput
          style={[styles.input, styles.textArea]}
          placeholder={t('org.description')}
          value={description}
          onChangeText={setDescription}
          multiline
        />
        <ThemedInput
          style={styles.input}
          placeholder={t('org.address')}
          value={address}
          onChangeText={setAddress}
        />

        <Pressable style={styles.button} onPress={handleCreate} disabled={saving || !name.trim()}>
          <ThemedText style={styles.buttonText}>{saving ? t('common.saving') : t('common.save')}</ThemedText>
        </Pressable>
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: { padding: Spacing.four, gap: Spacing.three },
  input: {
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    padding: Spacing.two,
    fontSize: 16,
  },
  textArea: { height: 100, textAlignVertical: 'top' },
  button: {
    backgroundColor: '#333',
    padding: Spacing.two,
    borderRadius: 8,
    alignItems: 'center',
  },
  buttonText: { color: '#fff', fontWeight: '600' },
});
