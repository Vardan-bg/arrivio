import { useAuth } from '@/contexts/auth';
import { getAccountSubscription } from '@/lib/api/account';
import { lhref } from '@/lib/i18n/href';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect } from 'expo-router';
import { Download, Plus } from 'lucide-react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { ThemedInput } from '@/components/themed-input';
import { Button } from '@/components/button';
import { PremiumButton } from '@/components/premium';
import { RefreshableFlatList } from '@/components/refreshable';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useRefresh } from '@/hooks/use-refresh';
import { ApiError } from '@/lib/api-client';
import { listClients, createClient, exportClientsCsv, type Client } from '@/lib/api/clients';
import { shareCsv } from '@/lib/export';

/**
 * J4 — the Pro workspace. A private address book of the people the subscriber
 * books for. Gated on the Pro (consumer) plan; a free account sees the upsell.
 */
export default function ClientsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { user } = useAuth();
  const requestVersion = useRef(0);
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [upsell, setUpsell] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    const current = () => version === requestVersion.current;
    setLoading(true);
    setClients([]);
    setShowForm(false);
    setError(null);
    setUpsell(false);
    try {
      if (!user) {
        setUpsell(true);
        return;
      }
      const { features } = await getAccountSubscription('consumer');
      if (!current()) return;
      if (features.clients !== true) {
        setUpsell(true);
        return;
      }
      const rows = await listClients();
      if (current()) setClients(rows);
    } catch (e) {
      if (!current()) return;
      if (e instanceof ApiError && e.status === 403) setUpsell(true);
      else setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      if (current()) setLoading(false);
    }
  }, [t, user]);

  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        requestVersion.current++;
      };
    }, [load]),
  );

  const { refreshing, onRefresh } = useRefresh(load);

  async function handleAdd() {
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const created = await createClient({
        name: name.trim(),
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        note: note.trim() || undefined,
      });
      setClients((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setName('');
      setPhone('');
      setEmail('');
      setNote('');
      setShowForm(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setSaving(false);
    }
  }

  async function handleExport() {
    setError(null);
    try {
      const csv = await exportClientsCsv();
      await shareCsv('attndio-bookings.csv', csv, t('clients.exportTitle'));
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) setUpsell(true);
      else setError(e instanceof Error ? e.message : t('common.error'));
    }
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: t('clients.title') }} />

      {upsell ? (
        <ThemedView style={styles.center}>
          <ThemedText type="subtitle">{t('clients.locked')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={styles.centerText}>
            {t('clients.lockedHint')}
          </ThemedText>
          <PremiumButton
            title={t('clients.lockedCta')}
            onPress={() => router.push(`${lhref('')}/account/subscription?kind=consumer` as any)}
          />
        </ThemedView>
      ) : loading ? (
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      ) : error && clients.length === 0 ? (
        <ThemedView style={styles.center}>
          <ThemedText>{error}</ThemedText>
          <Button title={t('common.retry')} onPress={() => void load()} />
        </ThemedView>
      ) : (
        <RefreshableFlatList
          data={clients}
          keyExtractor={(c) => c.id}
          refreshing={refreshing}
          onRefresh={onRefresh}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <View style={styles.headerRow}>
              <ThemedText type="title">{t('clients.title')}</ThemedText>
              <View style={styles.headerActions}>
                {clients.length > 0 && (
                  <Pressable accessibilityRole="button" onPress={handleExport} hitSlop={8}>
                    <Download size={20} color={theme.text} />
                  </Pressable>
                )}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setShowForm((v) => !v)}
                  hitSlop={8}
                >
                  <Plus size={22} color={theme.text} />
                </Pressable>
              </View>
            </View>
          }
          ListEmptyComponent={
            <ThemedView style={styles.center}>
              <ThemedText type="small" themeColor="textSecondary">
                {t('clients.empty')}
              </ThemedText>
            </ThemedView>
          }
          renderItem={({ item }) => (
            <Pressable onPress={() => router.push(`${lhref('')}/user/clients/${item.id}` as any)}>
              <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                <ThemedText type="subtitle">{item.name}</ThemedText>
                {item.phone ? <ThemedText type="small">{item.phone}</ThemedText> : null}
                {item.note ? (
                  <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                    {item.note}
                  </ThemedText>
                ) : null}
              </ThemedView>
            </Pressable>
          )}
        />
      )}

      {showForm && !upsell && (
        <ThemedView style={[styles.form, { borderColor: theme.border }]}>
          {error ? (
            <ThemedText type="small" style={{ color: theme.danger }}>
              {error}
            </ThemedText>
          ) : null}
          <ThemedInput label={t('clients.name')} value={name} onChangeText={setName} />
          <ThemedInput
            label={t('clients.phone')}
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
          />
          <ThemedInput
            label={t('clients.email')}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
          />
          <ThemedInput label={t('clients.note')} value={note} onChangeText={setNote} />
          <Button
            title={t('clients.add')}
            onPress={handleAdd}
            disabled={saving || !name.trim()}
            loading={saving}
          />
        </ThemedView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  centerText: { textAlign: 'center' },
  list: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one, borderWidth: 1 },
  form: {
    position: 'absolute',
    left: Spacing.three,
    right: Spacing.three,
    bottom: Spacing.three,
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
  },
});
