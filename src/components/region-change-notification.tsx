import { useTranslation } from 'react-i18next';
import { router, useGlobalSearchParams, usePathname } from 'expo-router';
import { Modal, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { lhref } from '@/lib/i18n/href';
import { roleForPath } from '@/lib/role-dashboards';
import { useLocation } from '@/contexts/location';
import { formatDateTime } from '@/lib/datetime';
import type { RegionChangeNotice } from '@/lib/subscription-pricing';

export function RegionChangeExplanation({ notice }: { notice: RegionChangeNotice }) {
  const { t } = useTranslation();
  return (
    <ThemedText accessibilityRole="alert">
      {t('account.regional.accessPreserved', {
        plan: notice.planName,
        date: formatDateTime(notice.accessUntil),
      })}
    </ThemedText>
  );
}

/** Explain a country change using only the current area's subscription. */
export function RegionChangeNotification() {
  const { t } = useTranslation();
  const { regionNotices, dismissRegionNotices } = useLocation();
  const { activeView } = useAuth();
  const pathname = usePathname();
  const { kind: kindParam } = useGlobalSearchParams<{ kind?: string }>();
  const inSubscriptions = pathname.endsWith('/account/subscription');
  const kind = inSubscriptions
    ? kindParam === 'owner' || kindParam === 'consumer'
      ? kindParam
      : activeView === 'owner'
        ? 'owner'
        : 'consumer'
    : roleForPath(pathname) === 'owner'
      ? 'owner'
      : 'consumer';
  const notices = regionNotices.filter((notice) => notice.kind === kind);
  return (
    <Modal
      visible={regionNotices.length > 0}
      transparent
      animationType="fade"
      onRequestClose={dismissRegionNotices}
    >
      <View style={styles.overlay}>
        <ThemedView style={styles.card}>
          <ThemedText type="subtitle">{t('account.regional.changedTitle')}</ThemedText>
          <ThemedText>{t('account.regional.pricesUpdated')}</ThemedText>
          {notices.map((notice) => (
            <RegionChangeExplanation key={notice.kind} notice={notice} />
          ))}
          <Button
            title={t('account.regional.viewPlans')}
            onPress={() => {
              dismissRegionNotices();
              router.push(lhref(`/account/subscription?kind=${kind}`));
            }}
          />
          <Button
            variant="ghost"
            title={t('account.regional.understood')}
            onPress={dismissRegionNotices}
          />
        </ThemedView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  card: {
    width: '100%',
    maxWidth: 560,
    borderRadius: 12,
    padding: Spacing.four,
    gap: Spacing.three,
  },
});
