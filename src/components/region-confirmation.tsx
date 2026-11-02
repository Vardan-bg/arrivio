import { useTranslation } from 'react-i18next';
import { usePathname } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { LocationChip } from '@/components/location-chip';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useLocation } from '@/contexts/location';
import { useTheme } from '@/hooks/use-theme';

/** Client-only first-visit prompt. It never hides or gates crawlable page content. */
export function RegionConfirmation() {
  const { t } = useTranslation();
  const theme = useTheme();
  const pathname = usePathname();
  const isAuthPage = /\/(?:sign-in|sign-up|register)\/?$/.test(pathname);
  const isEmbed = pathname.split('/').includes('embed');
  const { location, locating, locationError, regionConfirmed, confirmRegion, detectLocation } =
    useLocation();
  if (locating || regionConfirmed || isAuthPage || isEmbed) return null;
  const suggestion = [location.country, location.city].filter(Boolean).join(' / ');
  return (
    <SafeAreaView
      pointerEvents="box-none"
      edges={['left', 'right', 'bottom']}
      style={styles.position}
    >
      <ThemedView style={[styles.card, { borderColor: theme.border }]} testID="region-confirmation">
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
        <LocationChip labelOverride={t('location.chooseOnMap')} startOnMap />
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  position: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    zIndex: 900,
  },
  card: {
    width: '100%',
    maxWidth: 560,
    padding: Spacing.three,
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: 12,
    marginBottom: Spacing.two,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
