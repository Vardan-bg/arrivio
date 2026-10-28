import { useEffect, useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { PublicShell } from '@/components/public/public-shell';
import { EditorialContent } from '@/components/editorial-content';
import { Button } from '@/components/button';
import { ExternalLink } from '@/components/external-link';
import { ThemedText } from '@/components/themed-text';
import { SeoData, SeoHead } from '@/components/seo-head';
import { NoIndexHead } from '@/components/no-index-head';
import {
  editorialCalendar,
  editorialCalendarLink,
  editorialText,
  formatEditorialDate,
  type EditorialEvent,
} from '@/lib/editorial';
import { initialEditorial, getEditorial, primeEditorialPages } from '@/lib/public/editorial';
import { editorialSeo } from '@/lib/seo/editorial';
import { availableLocales } from '@/lib/seo/available-locales';
import { Spacing } from '@/constants/theme';

export async function generateStaticParams({ params }: { params: { locale: string } }) {
  return (await primeEditorialPages())
    .filter((e) => Boolean(e.translations[params.locale]))
    .map((e) => ({ locale: params.locale, id: e.id }));
}
export default function EditorialEventPage() {
  const { id, locale = 'en' } = useLocalSearchParams<{ id: string; locale: string }>();
  const { t } = useTranslation();
  const [event, setEvent] = useState<EditorialEvent | null>(() => initialEditorial(id));
  const [loading, setLoading] = useState(!event);
  const [calendarOpen, setCalendarOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    void getEditorial(id)
      .then((row) => {
        if (alive) {
          setEvent(row);
          setLoading(false);
        }
      })
      .catch(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [id]);
  const text = event ? editorialText(event, locale) : null;
  function calendar() {
    if (!event) return;
    const content = editorialCalendar(event, locale);
    if (Platform.OS === 'web') {
      const url = URL.createObjectURL(new Blob([content], { type: 'text/calendar;charset=utf-8' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'event.ics';
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } else void Share.share({ message: content });
  }
  return (
    <PublicShell title={text?.title ?? t(loading ? 'common.loading' : 'editorial.unavailable')}>
      {!event ? <NoIndexHead /> : null}
      {event && text ? (
        <>
          <SeoHead meta={editorialSeo(event, locale, availableLocales())} />
          <SeoData cacheKey={`editorial:${id}`} data={event} />
          <ThemedText type="small" themeColor="textSecondary">
            {t('editorial.badge')}
          </ThemedText>
          <EditorialContent event={event} locale={locale} />
          <ThemedText>{formatEditorialDate(event.facts.start, locale)}</ThemedText>
          <ThemedText>
            {[
              event.facts.address,
              event.facts.city,
              new Intl.DisplayNames([locale], { type: 'region' }).of(event.country_code),
            ]
              .filter(Boolean)
              .join(', ')}
          </ThemedText>
          {event.facts.organizer ? (
            <ThemedText>
              {t('editorial.organizer')}: {event.facts.organizer}
            </ThemedText>
          ) : null}
          <ThemedText type="small">{t('editorial.independent')}</ThemedText>
          <ExternalLink href={event.facts.officialUrl as never}>
            <ThemedText type="link">
              {t(
                event.facts.officialUrl === event.facts.sourceUrl
                  ? 'editorial.source'
                  : 'editorial.official',
              )}
            </ThemedText>
          </ExternalLink>
          {event.facts.sourceUrl !== event.facts.officialUrl ? (
            <ExternalLink href={event.facts.sourceUrl as never}>
              <ThemedText type="link">{t('editorial.source')}</ThemedText>
            </ExternalLink>
          ) : null}
          <Button
            variant="secondary"
            title={t('editorial.calendar')}
            accessibilityState={{ expanded: calendarOpen }}
            onPress={() => setCalendarOpen((open) => !open)}
          />
          {calendarOpen ? (
            <View style={{ gap: Spacing.one }}>
              <ExternalLink href={editorialCalendarLink(event, locale, 'google') as never}>
                <ThemedText type="linkPrimary">{t('editorial.calendarGoogle')}</ThemedText>
              </ExternalLink>
              <ExternalLink href={editorialCalendarLink(event, locale, 'outlook') as never}>
                <ThemedText type="linkPrimary">{t('editorial.calendarOutlook')}</ThemedText>
              </ExternalLink>
              <Button variant="ghost" title={t('editorial.calendarFile')} onPress={calendar} />
            </View>
          ) : null}
          <ThemedText type="small" themeColor="textSecondary">
            {t('editorial.published')}: {formatEditorialDate(event.published_at!, locale)}
          </ThemedText>
        </>
      ) : null}
    </PublicShell>
  );
}
