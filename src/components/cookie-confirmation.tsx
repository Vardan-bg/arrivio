import { Platform, View } from 'react-native';
import { usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/button';
import { ConsentCard } from '@/components/consent-card';
import { PublicLink } from '@/components/public-link';
import { ThemedText } from '@/components/themed-text';
import { useCookieConsent } from '@/contexts/cookie-consent';
import { Spacing } from '@/constants/theme';
import { lhref } from '@/lib/i18n/href';

export function CookieConfirmation() {
  const { t } = useTranslation();
  const { visible, choose } = useCookieConsent();
  const pathname = usePathname();
  if (
    Platform.OS !== 'web' ||
    !visible ||
    pathname.split('/').some((part) => part === 'embed' || part === 'device')
  )
    return null;
  return (
    <ConsentCard testID="cookie-confirmation">
      <ThemedText type="smallBold">{t('cookies.title')}</ThemedText>
      <ThemedText type="small">{t('cookies.description')}</ThemedText>
      <PublicLink href={lhref('/legal/cookies')} label={t('legal.docs.cookies.title')}>
        <ThemedText type="small">{t('legal.docs.cookies.title')}</ThemedText>
      </PublicLink>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
        <Button
          variant="secondary"
          title={t('cookies.necessary')}
          onPress={() => choose('none')}
        />
        <Button
          variant="secondary"
          title={t('cookies.analytics')}
          onPress={() => choose('analytics')}
        />
        <Button
          variant="secondary"
          title={t('cookies.allowSupport')}
          onPress={() => choose('support')}
        />
        <Button title={t('cookies.allowBoth')} onPress={() => choose('all')} />
      </View>
    </ConsentCard>
  );
}
