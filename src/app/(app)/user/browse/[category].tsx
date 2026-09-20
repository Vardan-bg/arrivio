import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLocation } from '@/contexts/location';
import { getOrgsByCategory, type OrgWithDistance } from '@/lib/api/browse';
import { getCategory } from '@/lib/constants/categories';

export default function CategoryOrgsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { category } = useLocalSearchParams<{ category: string }>();
  const { location } = useLocation();

  const [orgs, setOrgs] = useState<OrgWithDistance[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      if (!category) return;
      setLoading(true);
      getOrgsByCategory(category, location.latitude, location.longitude).then((data) => {
        setOrgs(data);
        setLoading(false);
      });
    }, [category, location.latitude, location.longitude])
  );

  const catMeta = category ? getCategory(category) : undefined;
  const title = catMeta ? t(catMeta.labelKey) : (category ?? '');

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title, headerBackTitle: t('common.back') }} />
      {loading ? (
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      ) : (
        <FlatList
          data={orgs}
          keyExtractor={(o) => o.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<ThemedView style={styles.center}><ThemedText>{t('browse.noOrgs')}</ThemedText></ThemedView>}
          renderItem={({ item }) => (
            <Pressable onPress={() => router.push(`/(app)/user/browse/org/${item.id}?category=${category}` as any)}>
              <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                <ThemedText type="subtitle">{item.name}</ThemedText>
                {item.address && <ThemedText type="small">{item.address}</ThemedText>}
                <ThemedView style={styles.metaRow}>
                  <ThemedText type="small">
                    {t('browse.queueCount', { count: item.queueCount })}
                  </ThemedText>
                  {item.distanceKm != null && (
                    <ThemedText type="small">
                      {item.distanceKm < 1
                        ? `${Math.round(item.distanceKm * 1000)} m`
                        : `${item.distanceKm.toFixed(1)} km`}
                    </ThemedText>
                  )}
                </ThemedView>
              </ThemedView>
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  list: { padding: Spacing.four, gap: Spacing.three },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one, borderWidth: 1 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
