import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { EditorialCard } from './editorial-card';
import { PublicLink } from './public-link';
import { ThemedText } from './themed-text';
import { SeoData } from './seo-head';
import { initialEditorialFeed, listEditorial } from '@/lib/public/editorial';
import { Spacing } from '@/constants/theme';
export function EditorialFeed({ locale }: { locale: string }) {
  const { t } = useTranslation();
  const [events, setEvents] = useState(() => initialEditorialFeed(locale));
  useEffect(() => {
    let alive = true;
    void listEditorial({ limit: 6 })
      .then((rows) => {
        if (alive) setEvents(rows);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [locale]);
  return (
    <View style={{ gap: Spacing.two }}>
      <SeoData cacheKey={`editorial-home:${locale}`} data={events} />
      <PublicLink href={`/${locale}/news/`} label={t('home.events')}>
        <ThemedText type="subtitle">{t('home.events')}</ThemedText>
      </PublicLink>
      {events.map((event) => (
        <EditorialCard key={event.id} event={event} locale={locale} />
      ))}
    </View>
  );
}
