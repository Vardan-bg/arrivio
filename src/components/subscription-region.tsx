import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { LocationChip } from '@/components/location-chip';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { AccountRegion } from '@/lib/subscription-pricing';

export function SubscriptionRegion({ region }: { region: AccountRegion }) {
  const { t } = useTranslation();
  return (
    <View style={{ gap: Spacing.two }}>
      <ThemedText type="smallBold">{t('account.regional.title')}</ThemedText>
      <LocationChip />
      <ThemedText type="small" themeColor="textSecondary">
        {t('account.regional.hint')}
      </ThemedText>
      {!region.countryCode ? (
        <ThemedText accessibilityRole="alert">
          {t('account.regional.errors.region_required')}
        </ThemedText>
      ) : null}
    </View>
  );
}
