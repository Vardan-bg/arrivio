import { useEffect, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { PublicLink } from '@/components/public-link';
import { PublicShell } from '@/components/public/public-shell';
import { SeoData, SeoHead } from '@/components/seo-head';
import { ThemedText } from '@/components/themed-text';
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
  const [org, setOrg] = useState<PublicOrganization | null>(() =>
    readInitial<PublicOrganization>(`organization:${id}`),
  );

  useEffect(() => {
    if (org || !id) return;
    void getPublicOrganization(id)
      .then(setOrg)
      .catch(() => setOrg(null));
  }, [id, org]);

  if (!org) {
    return (
      <PublicShell title="Arrivio" description={null}>
        <ThemedText>Not found</ThemedText>
      </PublicShell>
    );
  }

  const meta = generateSeo({
    entity: { kind: 'organization', org },
    locale,
    availableLocales: availableLocales(),
  });
  const text = localizeByName(org.organization_translations, locale, org.default_locale);
  const content = publicDiscoveryContent({ kind: 'organization', organization: org }, locale, t);
  if (content.answers.length) meta.jsonLd.push(faqJsonLd(content.answers, locale));

  return (
    <>
      <SeoHead meta={meta} />
      <SeoData cacheKey={`organization:${id}`} data={org} />
      <PublicShell title={text.name} description={text.description}>
        <DiscoveryQuestions {...content} />
        {text.city ? <ThemedText type="small">{text.city}</ThemedText> : null}
        <PublicLink
          href={`${lhref('/browse/org/', locale)}${org.id}`}
          label={t('browse.queuesTitle')}
        >
          <ThemedText type="linkPrimary">{t('browse.queuesTitle')}</ThemedText>
        </PublicLink>
        <PublicLink href={lhref('/browse', locale)} label={t('browse.title')}>
          <ThemedText type="linkPrimary">{t('browse.title')}</ThemedText>
        </PublicLink>
      </PublicShell>
    </>
  );
}
