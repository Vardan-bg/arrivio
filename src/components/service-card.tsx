import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';

import { PublicLink } from '@/components/public-link';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { ServiceDiscoverItem } from '@/lib/api/browse';
import { getCategory } from '@/lib/constants/categories';

function formatDistance(km: number): string {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
}

type ServiceCardProps = {
  service: ServiceDiscoverItem;
  /** Public page URL; rendered as a real <a href> on web. */
  href: string;
};

export function ServiceCard({ service, href }: ServiceCardProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const category = getCategory(service.category);
  const initial = service.name.trim().charAt(0).toUpperCase() || '?';

  return (
    <PublicLink href={href} label={service.name}>
      <ThemedView style={[styles.card, { borderColor: theme.border }]}>
        {service.coverImageUrl ? (
          <Image source={{ uri: service.coverImageUrl }} style={styles.cover} contentFit="cover" />
        ) : (
          <View
            style={[
              styles.cover,
              styles.coverFallback,
              { backgroundColor: category?.color ?? theme.backgroundSelected },
            ]}
          >
            <ThemedText style={styles.initial}>{initial}</ThemedText>
          </View>
        )}
        <View style={styles.body}>
          <ThemedText type="smallBold" numberOfLines={2}>
            {service.name}
          </ThemedText>
          {service.organizationName ? (
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
              {service.organizationName}
            </ThemedText>
          ) : null}
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {category ? t(category.labelKey) : service.category}
          </ThemedText>
        </View>
        {service.waitingCount > 0 ? (
          <View style={[styles.chip, { borderColor: theme.border }]}>
            <ThemedText type="small">
              {t('home.waiting', { count: service.waitingCount })}
            </ThemedText>
          </View>
        ) : service.distanceKm != null ? (
          <ThemedText type="small" themeColor="textSecondary">
            {formatDistance(service.distanceKm)}
          </ThemedText>
        ) : null}
      </ThemedView>
    </PublicLink>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.two,
  },
  cover: { width: 64, height: 64, borderRadius: Spacing.two },
  coverFallback: { alignItems: 'center', justifyContent: 'center' },
  initial: { color: '#fff', fontSize: 24, fontWeight: '700' },
  body: { flex: 1, gap: Spacing.half },
  chip: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: Spacing.half,
    paddingHorizontal: Spacing.two,
  },
});
