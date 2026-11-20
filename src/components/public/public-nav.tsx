import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { ChevronDown, ChevronUp } from '@/components/icons';
import { PublicLink } from '@/components/public-link';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxWideWidth, Spacing, contentColumn } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useTheme } from '@/hooks/use-theme';
import { lhref } from '@/lib/i18n/href';
import { SOLUTION_PAGES } from '@/lib/marketing/solutions';

const PRODUCTS = [
  { path: '/queue-management', key: 'marketing.common.otherQueue' },
  { path: '/appointment-booking', key: 'marketing.common.otherBooking' },
  { path: '/event-registration', key: 'marketing.common.otherEvent' },
] as const;

/**
 * SEO/product navigation for anonymous visitors. Signed-in users keep the app
 * header and role tabs; this row is marketing chrome, not app navigation.
 *
 * "Solutions" is a button that opens an absolutely positioned menu — it must
 * not navigate on the first click. The crawlable hub is the explicit "All
 * solutions" link inside the menu and in the footer, so the dropdown is an
 * enhancement rather than the only path to the industry pages.
 */
export function PublicNav() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const theme = useTheme();
  const pathname = usePathname();
  const locale = pathname.split('/')[1] || undefined;
  const [open, setOpen] = useState(false);

  if (user) return null;

  const close = () => setOpen(false);
  const link = (path: string, key: string) => (
    <PublicLink href={lhref(path, locale)} label={t(key)} onPress={close}>
      <ThemedText type="smallBold" themeColor="textSecondary" style={styles.link}>
        {t(key)}
      </ThemedText>
    </PublicLink>
  );

  return (
    <View style={[styles.root, { borderColor: theme.border }]}>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('marketing.nav.solutions')}
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen((value) => !value)}
          style={styles.solutionsButton}
        >
          <ThemedText type="smallBold" themeColor="textSecondary" style={styles.link}>
            {t('marketing.nav.solutions')}
          </ThemedText>
          {open ? (
            <ChevronUp size={16} color={theme.textSecondary} />
          ) : (
            <ChevronDown size={16} color={theme.textSecondary} />
          )}
        </Pressable>
        {link('/download', 'marketing.nav.download')}
        {link('/pricing', 'marketing.nav.pricing')}
        {link('/features', 'marketing.nav.features')}
        {link('/how-it-works', 'marketing.nav.howItWorks')}
      </View>

      {open ? (
        <ThemedView
          style={[
            styles.panel,
            {
              borderColor: theme.border,
              backgroundColor: theme.background,
              shadowColor: theme.text,
            },
          ]}
        >
          <ThemedText type="smallBold">{t('marketing.solutions.productTitle')}</ThemedText>
          <View style={styles.panelLinks}>
            {PRODUCTS.map((product) => (
              <PublicLink
                key={product.path}
                href={lhref(product.path, locale)}
                label={t(product.key)}
                onPress={close}
              >
                <ThemedText type="linkPrimary">{t(product.key)}</ThemedText>
              </PublicLink>
            ))}
          </View>
          <ThemedText type="smallBold">{t('marketing.solutions.industryTitle')}</ThemedText>
          <View style={styles.panelLinks}>
            {SOLUTION_PAGES.map((page) => (
              <PublicLink
                key={page.slug}
                href={lhref(page.path, locale)}
                label={t(page.labelKey)}
                onPress={close}
              >
                <ThemedText type="linkPrimary">{t(page.labelKey)}</ThemedText>
              </PublicLink>
            ))}
          </View>
          <View style={[styles.allSolutions, { borderColor: theme.border }]}>
            {link('/solutions', 'marketing.nav.allSolutions')}
          </View>
        </ThemedView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...contentColumn(MaxWideWidth),
    position: 'relative',
    zIndex: 30,
    borderBottomWidth: 1,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    backgroundColor: 'transparent',
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: Spacing.three,
    rowGap: Spacing.two,
  },
  solutionsButton: { flexDirection: 'row', alignItems: 'center', gap: Spacing.half },
  link: { lineHeight: 22 },
  panel: {
    position: 'absolute',
    top: '100%',
    left: Spacing.four,
    right: Spacing.four,
    zIndex: 40,
    elevation: 8,
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
    shadowOpacity: 0.16,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  panelLinks: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: Spacing.three,
    rowGap: Spacing.two,
  },
  allSolutions: { borderTopWidth: 1, paddingTop: Spacing.two },
});
