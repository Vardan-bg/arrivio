import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { useCookieConsent } from '@/contexts/cookie-consent';
import { PublicLink } from '@/components/public-link';
import { SocialLinks } from '@/components/social-links';
import { StoreBadges } from '@/components/store-badges';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { LEGAL_CONTACT_EMAIL, LEGAL_DOCUMENTS } from '@/lib/legal';
import { LEGAL_DOC_META } from '@/lib/legal/documents';
import { lhref } from '@/lib/i18n/href';

/**
 * Crawlable legal links for public pages and the home feed. Anonymous visitors
 * must be able to reach the policies without signing in.
 */
export function LegalFooter({ locale, compact = false }: { locale?: string; compact?: boolean }) {
  const { t } = useTranslation();
  const { reopen } = useCookieConsent();
  return (
    <View style={[styles.footer, compact && styles.compact]}>
      {compact ? null : <StoreBadges />}
      <View testID="legal-footer-links" style={[styles.links, compact && styles.linksCompact]}>
        <PublicLink href={lhref('/solutions', locale)} label={t('marketing.nav.solutions')}>
          <ThemedText type="small" themeColor="textSecondary">
            {t('marketing.nav.solutions')}
          </ThemedText>
        </PublicLink>
        <PublicLink href={lhref('/pricing', locale)} label={t('marketing.nav.pricing')}>
          <ThemedText type="small" themeColor="textSecondary">
            {t('marketing.nav.pricing')}
          </ThemedText>
        </PublicLink>
        <PublicLink href={lhref('/features', locale)} label={t('marketing.nav.features')}>
          <ThemedText type="small" themeColor="textSecondary">
            {t('marketing.nav.features')}
          </ThemedText>
        </PublicLink>
        <PublicLink href={lhref('/how-it-works', locale)} label={t('launch.how')}>
          <ThemedText type="small" themeColor="textSecondary">
            {t('launch.how')}
          </ThemedText>
        </PublicLink>
        <PublicLink href={lhref('/about', locale)} label={t('marketing.nav.about')}>
          <ThemedText type="small" themeColor="textSecondary">
            {t('marketing.nav.about')}
          </ThemedText>
        </PublicLink>
        <PublicLink href={lhref('/help', locale)} label={t('marketing.nav.help')}>
          <ThemedText type="small" themeColor="textSecondary">
            {t('marketing.nav.help')}
          </ThemedText>
        </PublicLink>
        <PublicLink href={lhref('/download', locale)} label={t('marketing.nav.download')}>
          <ThemedText type="small" themeColor="textSecondary">
            {t('marketing.nav.download')}
          </ThemedText>
        </PublicLink>
        {LEGAL_DOCUMENTS.map((id) => {
          const meta = LEGAL_DOC_META[id];
          return (
            <PublicLink key={id} href={lhref(meta.path, locale)} label={t(meta.titleKey)}>
              <ThemedText type="small" themeColor="textSecondary">
                {t(meta.titleKey)}
              </ThemedText>
            </PublicLink>
          );
        })}
      </View>
      <SocialLinks />
      {Platform.OS === 'web' ? (
        <Button variant="ghost" title={t('cookies.settings')} onPress={reopen} />
      ) : null}
      <ThemedText type="small" themeColor="textSecondary" style={styles.contact}>
        {t('legal.contactLine', { email: LEGAL_CONTACT_EMAIL })}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: {
    marginTop: Spacing.five,
    paddingTop: Spacing.four,
    gap: Spacing.two,
    borderTopWidth: 1,
    borderTopColor: 'rgba(128,128,128,0.25)',
    alignItems: 'center',
  },
  compact: {
    marginTop: 0,
    paddingTop: 0,
    borderTopWidth: 0,
    gap: Spacing.one,
    alignItems: 'center',
  },
  links: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Spacing.three,
  },
  contact: { textAlign: 'center' },
  linksCompact: {
    justifyContent: 'center',
    gap: Spacing.two,
    rowGap: Spacing.one,
  },
});
