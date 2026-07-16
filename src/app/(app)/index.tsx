import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useAuth, type UserRole } from '@/contexts/auth';
import { getMyOrganizations } from '@/lib/api/organizations';
import type { Tables } from '@/types/database';

type Organization = Tables<'organizations'>;

function OwnerView() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      setLoading(true);
      getMyOrganizations(user.id).then((d) => { setOrgs(d); setLoading(false); });
    }, [user])
  );

  if (loading) return <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>;

  return (
    <>
      {orgs.length === 0 ? (
        <ThemedView style={styles.center}>
          <ThemedText>{t('home.noOrgs')}</ThemedText>
          <Pressable style={styles.primaryBtn} onPress={() => router.push('/(app)/create-org' as any)}>
            <ThemedText style={styles.btnText}>{t('org.create')}</ThemedText>
          </Pressable>
        </ThemedView>
      ) : (
        <FlatList
          data={orgs}
          keyExtractor={(i) => i.id}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <Pressable style={styles.primaryBtn} onPress={() => router.push('/(app)/queues/create' as any)}>
              <ThemedText style={styles.btnText}>{t('queue.create')}</ThemedText>
            </Pressable>
          }
          renderItem={({ item }) => (
            <ThemedView type="backgroundElement" style={styles.card}>
              <ThemedText type="subtitle">{item.name}</ThemedText>
              {item.description && <ThemedText>{item.description}</ThemedText>}
              {item.address && <ThemedText type="small">{item.address}</ThemedText>}
            </ThemedView>
          )}
        />
      )}
    </>
  );
}

function OperatorView() {
  const { t } = useTranslation();
  return <ThemedView style={styles.center}><ThemedText>{t('home.operatorView')}</ThemedText></ThemedView>;
}

function UserView() {
  const { t } = useTranslation();
  return <ThemedView style={styles.center}><ThemedText>{t('home.browseNearby')}</ThemedText></ThemedView>;
}

const VIEWS: Record<UserRole, () => React.ReactElement> = {
  owner: OwnerView,
  operator: OperatorView,
  user: UserView,
};

export default function DashboardScreen() {
  const { t } = useTranslation();
  const { profile, activeView, availableRoles, switchView, signOut } = useAuth();
  const [showSwitcher, setShowSwitcher] = useState(false);

  const ViewComponent = VIEWS[activeView];

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.header}>
        <ThemedView style={styles.headerRow}>
          <ThemedText type="title">{t('common.appName')}</ThemedText>
          <Pressable style={styles.roleBadge} onPress={() => setShowSwitcher(!showSwitcher)}>
            <ThemedText style={styles.roleBadgeText}>{t(`role.${activeView}`)} ▽</ThemedText>
          </Pressable>
        </ThemedView>
        <ThemedText>{t('home.welcome')}{profile?.first_name ? `, ${profile.first_name}` : ''}!</ThemedText>

        {showSwitcher && availableRoles.length > 1 && (
          <ThemedView type="backgroundSelected" style={styles.switcher}>
            {availableRoles.map((r) => (
              <Pressable
                key={r}
                style={[styles.switcherItem, r === activeView && styles.switcherItemActive]}
                onPress={() => { switchView(r); setShowSwitcher(false); }}
              >
                <ThemedText>{t(`role.${r}`)}{r === activeView ? ' ✓' : ''}</ThemedText>
              </Pressable>
            ))}
          </ThemedView>
        )}
      </ThemedView>

      <ViewComponent />

      <Pressable style={styles.signOutBtn} onPress={signOut}>
        <ThemedText style={styles.btnText}>{t('auth.signOut')}</ThemedText>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { padding: Spacing.four, paddingBottom: Spacing.two, gap: Spacing.one },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  roleBadge: {
    backgroundColor: '#444',
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
    borderRadius: 16,
  },
  roleBadgeText: { color: '#fff', fontSize: 13 },
  switcher: {
    padding: Spacing.two,
    borderRadius: 8,
    gap: Spacing.one,
  },
  switcherItem: { padding: Spacing.two, borderRadius: 6 },
  switcherItemActive: { backgroundColor: '#555' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  list: { padding: Spacing.four, gap: Spacing.three },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one },
  primaryBtn: { backgroundColor: '#333', paddingHorizontal: Spacing.four, paddingVertical: Spacing.two, borderRadius: 8 },
  btnText: { color: '#fff', fontWeight: '600' },
  signOutBtn: { margin: Spacing.four, backgroundColor: '#666', padding: Spacing.two, borderRadius: 8, alignItems: 'center' },
});
