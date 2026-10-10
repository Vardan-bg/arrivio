import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { PublicShell } from '@/components/public/public-shell';
import { SeoHead } from '@/components/seo-head';
import { ThemedText } from '@/components/themed-text';
import { generateSeo } from '@/lib/seo/generator';
import { DEFAULT_LANGUAGES } from '@/lib/i18n/languages';
import { QUEUE_CATEGORIES } from '@/lib/constants/categories';

/** Static public browse index (category overview). */
export default function PublicBrowse() {
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const { t } = useTranslation();
  const meta = generateSeo({
    entity: {
      kind: 'static',
      path: '/browse',
      name: 'Browse',
      description: 'Browse queues, services and events by category.',
    },
    locale,
    availableLocales: DEFAULT_LANGUAGES.map((l) => l.code),
  });

  return (
    <>
      <SeoHead meta={meta} />
      <PublicShell title={t('browse.title', 'Browse')} description="By category">
        {QUEUE_CATEGORIES.map((category) => (
          <ThemedText key={category.value}>{t(category.labelKey)}</ThemedText>
        ))}
      </PublicShell>
    </>
  );
}
