import { useEffect, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';

import { PublicShell } from '@/components/public/public-shell';
import { SeoHead } from '@/components/seo-head';
import { ThemedText } from '@/components/themed-text';
import { DEFAULT_LANGUAGES } from '@/lib/i18n/languages';
import {
  getPublicOrganization,
  localizeByName,
  primeOrganizationPages,
  readInitial,
  type PublicOrganization,
} from '@/lib/public/entities';
import { generateSeo } from '@/lib/seo/generator';

const AVAILABLE = DEFAULT_LANGUAGES.map((l) => l.code);

// SDK 57 passes `{ params }` (ancestor segment params), not the params directly.
export async function generateStaticParams({ params }: { params: { locale: string } }) {
  const pages = await primeOrganizationPages();
  return pages
    .filter((page) => page.locales.includes(params.locale))
    .map((page) => ({ locale: params.locale, id: page.id }));
}

export default function PublicOrganizationPage() {
  const { locale = 'en', id } = useLocalSearchParams<{ locale: string; id: string }>();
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
    availableLocales: AVAILABLE,
  });
  const text = localizeByName(org, org.organization_translations, locale, org.default_locale);

  return (
    <>
      <SeoHead meta={meta} data={org} />
      <PublicShell title={text.name} description={text.description}>
        {org.city ? <ThemedText type="small">{org.city}</ThemedText> : null}
      </PublicShell>
    </>
  );
}
