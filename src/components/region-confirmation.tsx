import { useTranslation } from 'react-i18next';
import { usePathname } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { ConsentCard } from '@/components/consent-card';

import { Button } from '@/components/button';
import { LocationChip } from '@/components/location-chip';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useLocation } from '@/contexts/location';

/** Client-only first-visit prompt. It never hides or gates crawlable page content. */
export function RegionConfirmation() {
  const { t } = useTranslation();
  const pathname = usePathname();
  const isAuthPage = /\/(?:sign-in|sign-up|register)\/?$/.test(pathname);
  const isEmbed = pathname.split('/').some((part) => part === 'embed' || part === 'device');
  const { location, locating, locationError, regionConfirmed, confirmRegion, detectLocation } =
    useLocation();
  if (locating || regionConfirmed || isAuthPage || isEmbed) return null;
  const suggestion = [location.country, location.city].filter(Boolean).join(' / ');
  return (
    <ConsentCard testID="region-confirmation">
      <ThemedText type="smallBold">{t('location.setupTitle')}</ThemedText>
      <ThemedText type="small">
        {suggestion
          ? t('location.setupSuggestion', { region: suggestion })
          : t('location.setupMissing')}
      </ThemedText>
      {locationError ? (
        <ThemedText type="small" accessibilityRole="alert">
          {t(`location.gpsError.${locationError}`)}
        </ThemedText>
      ) : null}
      <View style={styles.actions}>
        {location.countryCode ? (
          <Button title={t('location.confirm')} onPress={confirmRegion} />
        ) : null}
        <Button
          title={t('location.useGps')}
          variant="secondary"
          onPress={() => void detectLocation()}
        />
      </View>
      <LocationChip labelOverride={t('location.chooseFromList')} trigger="button" />
    </ConsentCard>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
