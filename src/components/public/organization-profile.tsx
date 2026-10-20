import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Building2 from 'lucide-react-native/icons/building';
import ArrowRight from 'lucide-react-native/icons/arrow-right';
import { EntityCover } from '@/components/entity-cover';
import { PublicLink } from '@/components/public-link';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { getCategory } from '@/lib/constants/categories';
import { lhref } from '@/lib/i18n/href';
import { localizeByName, type PublicOrganization } from '@/lib/public/entities';
import { getQueueModeConfig } from '@/lib/queue-modes';

/** The organization's one public profile contains its published services and series. */
export function OrganizationProfile({ org, locale }: { org: PublicOrganization; locale: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const text = localizeByName(org.organization_translations, locale, org.default_locale);
  const category = org.category ? getCategory(org.category) : null;
  const offerings = (org.queues ?? []).filter(
    (queue) => queue.status === 'active' && queue.visibility === 'listed',
  );
  return (
    <View style={styles.profile}>
      <View
        testID="organization-profile"
        style={[
          styles.hero,
          { borderColor: theme.border, backgroundColor: theme.backgroundElement },
        ]}
      >
        <View style={styles.identity}>
          <View style={[styles.symbol, { backgroundColor: theme.backgroundSelected }]}>
            <Building2 size={30} color={theme.primary} accessible={false} />
          </View>
          <View style={styles.identityText}>
            <ThemedText type="small" themeColor="textSecondary">
              {t('publicOrganization.label')}
            </ThemedText>
            <ThemedText accessibilityRole="header" type="title">
              {text.name}
            </ThemedText>
            {category && (
              <ThemedText type="small" themeColor="textSecondary">
                {t(category.labelKey)}
              </ThemedText>
            )}
          </View>
        </View>
        {text.description ? <ThemedText>{text.description}</ThemedText> : null}
      </View>
      <View style={styles.section}>
        <ThemedText accessibilityRole="header" type="subtitle">
          {t('publicOrganization.offerings')}
        </ThemedText>
        <ThemedText themeColor="textSecondary">{t('publicOrganization.chooseOffering')}</ThemedText>
        {offerings.length ? (
          <View testID="organization-offerings" style={styles.grid}>
            {offerings.map((queue) => {
              const content = localizeByName(
                queue.queue_translations,
                locale,
                queue.default_locale,
              );
              const series = getQueueModeConfig(queue.mode).occurrences;
              return (
                <View key={queue.id} style={styles.item}>
                  <PublicLink href={`${lhref('/queues/', locale)}${queue.id}`} label={content.name}>
                    <View
                      style={[
                        styles.offering,
                        { borderColor: theme.border, backgroundColor: theme.backgroundElement },
                      ]}
                    >
                      <EntityCover
                        uri={queue.cover_image_url}
                        category={queue.category}
                        size="sm"
                        style={styles.cover}
                      />
                      <View style={styles.offeringText}>
                        <ThemedText type="small" themeColor="textSecondary">
                          {t(series ? 'publicOrganization.series' : 'publicOrganization.service')}
                        </ThemedText>
                        <ThemedText accessibilityRole="header" type="smallBold">
                          {content.name}
                        </ThemedText>
                        {content.description ? (
                          <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
                            {content.description}
                          </ThemedText>
                        ) : null}
                        <View style={styles.action}>
                          <ThemedText type="linkPrimary">
                            {t(
                              series
                                ? 'publicOrganization.viewDates'
                                : 'publicOrganization.viewService',
                            )}
                          </ThemedText>
                          <ArrowRight size={16} color={theme.primary} accessible={false} />
                        </View>
                      </View>
                    </View>
                  </PublicLink>
                </View>
              );
            })}
          </View>
        ) : (
          <ThemedText themeColor="textSecondary">{t('publicOrganization.empty')}</ThemedText>
        )}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  profile: { gap: Spacing.four },
  hero: { borderWidth: 1, borderRadius: Spacing.three, padding: Spacing.four, gap: Spacing.three },
  identity: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  identityText: { flex: 1, gap: Spacing.half },
  symbol: {
    width: 64,
    height: 64,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: { gap: Spacing.two },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  item: { flexBasis: 300, flexGrow: 1, flexShrink: 1, maxWidth: '100%' },
  offering: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  cover: { width: 64, height: 64, borderRadius: 14 },
  offeringText: { flex: 1, gap: Spacing.one },
  action: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, marginTop: Spacing.one },
});
