import { useEffect, useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PublicLink } from '@/components/public-link';
import { PublicNav } from '@/components/public/public-nav';
import { OrganizationProfile } from '@/components/public/organization-profile';
import { ShareRow } from '@/components/share-row';
import { NoIndexHead } from '@/components/no-index-head';
import { SeoData, SeoHead } from '@/components/seo-head';
import { ThemedText } from '@/components/themed-text';
import { Spacing, MaxWideWidth, contentColumn } from '@/constants/theme';
import { lhref } from '@/lib/i18n/href';
import { availableLocales } from '@/lib/seo/available-locales';
import {
  getPublicOrganization,
  localizeByName,
  primeOrganizationPages,
  readInitial,
  type PublicOrganization,
} from '@/lib/public/entities';
import { generateSeo } from '@/lib/seo/generator';
import { faqJsonLd } from '@/lib/seo/jsonld';
import { localizedUrl } from '@/lib/seo/site';
import {
  DiscoveryQuestions,
  publicDiscoveryContent,
} from '@/components/public/discovery-questions';

// SDK 57 passes `{ params }` (ancestor segment params), not the params directly.
export async function generateStaticParams({ params }: { params: { locale: string } }) {
  const pages = await primeOrganizationPages();
  return pages
    .filter((page) => page.locales.includes(params.locale))
    .map((page) => ({ locale: params.locale, id: page.id }));
}

export default function PublicOrganizationPage() {
  const { locale = 'en', id } = useLocalSearchParams<{ locale: string; id: string }>();
  const { t } = useTranslation();
  const [loaded, setLoaded] = useState<{ id: string; org: PublicOrganization | null } | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const org =
    loaded?.id === id ? loaded.org : readInitial<PublicOrganization>(`organization:${id}`);

  useEffect(() => {
    if (!id) return;
    let active = true;
    void getPublicOrganization(id)
      .then((org) => {
        if (active) setLoaded({ id, org });
      })
      .catch(() => {
        /* Keep the known public snapshot on a transport failure. */
        if (active) setFailedId(id);
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (!org) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ headerShown: true, title: t('publicOrganization.label') }} />
        <NoIndexHead />
        <PublicNav />
        <ScrollView contentContainerStyle={styles.content}>
          <ThemedText>
            {t(
              failedId === id
                ? 'common.error'
                : loaded?.id === id
                  ? 'common.notFound'
                  : 'common.loading',
            )}
          </ThemedText>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const meta = generateSeo({
    entity: { kind: 'organization', org },
    locale,
    availableLocales: availableLocales(),
  });
  const text = localizeByName(org.organization_translations, locale, org.default_locale);
  const content = publicDiscoveryContent({ kind: 'organization', organization: org }, locale, t);
  if (content.document.eligible && content.answers.length)
    meta.jsonLd.push(faqJsonLd(content.answers, locale));

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ headerShown: true, title: text.name }} />
      <SeoHead meta={meta} />
      <SeoData cacheKey={`organization:${id}`} data={org} />
      <PublicNav />
      <ScrollView contentContainerStyle={styles.content}>
        <OrganizationProfile org={org} locale={locale} />
        <DiscoveryQuestions {...content} />
        <ShareRow
          url={localizedUrl(locale, `/org/${org.id}`)}
          title={text.name}
          description={text.description}
        />
        <PublicLink href={lhref('/browse', locale)} label={t('browse.title')}>
          <ThemedText type="linkPrimary">{t('browse.title')}</ThemedText>
        </PublicLink>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: Spacing.three, gap: Spacing.three, ...contentColumn(MaxWideWidth) },
});
