import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { PublicLink } from '@/components/public-link';
import { PublicShell } from '@/components/public/public-shell';
import { SeoHead } from '@/components/seo-head';
import { ThemedText } from '@/components/themed-text';
import { generateSeo } from '@/lib/seo/generator';
import { availableLocales } from '@/lib/seo/available-locales';
import { lhref } from '@/lib/i18n/href';
import { QUEUE_CATEGORIES } from '@/lib/constants/categories';

/** Static public browse index (category overview). */
export default function PublicBrowse() {
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const { t } = useTranslation();
  const meta = generateSeo({
    entity: {
      kind: 'static',
      path: '/browse',
      name: t('browse.seoTitle'),
      description: t('browse.seoDescription'),
    },
    locale,
    availableLocales: availableLocales(),
  });

  return (
    <>
      <SeoHead meta={meta} />
      <PublicShell title={t('browse.title')} description={t('browse.subtitle')}>
        {QUEUE_CATEGORIES.map((category) => (
          <PublicLink
            key={category.value}
            href={`${lhref('/browse/', locale)}${category.value}`}
            label={t(category.labelKey)}
          >
            <ThemedText>{t(category.labelKey)}</ThemedText>
          </PublicLink>
        ))}
      </PublicShell>
    </>
  );
}
