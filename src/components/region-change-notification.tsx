import { useTranslation } from 'react-i18next';
import { Modal, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useLocation } from '@/contexts/location';
import { formatDateTime } from '@/lib/datetime';
import type { RegionChangeNotice } from '@/lib/subscription-pricing';

export function RegionChangeExplanation({ notice }: { notice: RegionChangeNotice }) {
  const { t, i18n } = useTranslation();
  return (
    <ThemedText accessibilityRole="alert">
      {t('account.regional.changed', {
        plan: notice.planName,
        date: formatDateTime(notice.accessUntil),
        price: new Intl.NumberFormat(i18n.resolvedLanguage ?? 'en', {
          style: 'currency',
          currency: notice.currency,
        }).format(notice.nextPrice),
      })}
    </ThemedText>
  );
}

/** One in-app notification per actual country change, for both active products. */
export function RegionChangeNotification() {
  const { t } = useTranslation();
  const { regionNotices, dismissRegionNotices } = useLocation();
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
          {regionNotices.map((notice) => (
            <RegionChangeExplanation key={notice.kind} notice={notice} />
          ))}
          <Button title={t('account.regional.understood')} onPress={dismissRegionNotices} />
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
