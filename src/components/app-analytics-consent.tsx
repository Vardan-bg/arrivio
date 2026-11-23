import { Platform, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { ConsentCard } from '@/components/consent-card';
import { PublicLink } from '@/components/public-link';
import { ThemedText } from '@/components/themed-text';
import { useAppAnalytics } from '@/contexts/app-analytics';
import { Spacing } from '@/constants/theme';
import { lhref } from '@/lib/i18n/href';

/**
 * Native-only first-run analytics consent. The website has its own cookie
 * banner; this prompt covers Firebase Analytics in the app and is shown only
 * until the visitor chooses.
 */
export function AppAnalyticsConsent() {
  const { t } = useTranslation();
  const { choice, ready, choose } = useAppAnalytics();
  if (Platform.OS === 'web' || !ready || choice !== null) return null;
  return (
    <ConsentCard testID="app-analytics-consent">
      <ThemedText type="smallBold">{t('appAnalytics.title')}</ThemedText>
      <ThemedText type="small">{t('appAnalytics.description')}</ThemedText>
      <PublicLink href={lhref('/legal/privacy')} label={t('legal.docs.privacy.title')}>
        <ThemedText type="small">{t('legal.docs.privacy.title')}</ThemedText>
      </PublicLink>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
        <Button
          variant="secondary"
          title={t('appAnalytics.deny')}
          onPress={() => choose('denied')}
        />
        <Button title={t('appAnalytics.allow')} onPress={() => choose('granted')} />
      </View>
    </ConsentCard>
  );
}
