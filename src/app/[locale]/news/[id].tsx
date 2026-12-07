import { useEffect, useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { PublicShell } from '@/components/public/public-shell';
import { EditorialContent } from '@/components/editorial-content';
import { Button } from '@/components/button';
import { Info } from '@/components/icons';
import { useTheme } from '@/hooks/use-theme';
import { ExternalLink } from '@/components/external-link';
import { ThemedText } from '@/components/themed-text';
import { SeoData, SeoHead } from '@/components/seo-head';
import { NoIndexHead } from '@/components/no-index-head';
import {
  editorialCalendar,
  editorialCalendarLink,
  editorialCountryName,
  editorialLocation,
  editorialText,
  formatEditorialDate,
  type EditorialEvent,
} from '@/lib/editorial';
import { initialEditorial, getEditorial, primeEditorialPages } from '@/lib/public/editorial';
import { editorialMarkdownDocument, editorialSeo } from '@/lib/seo/editorial';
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
  const theme = useTheme();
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
  const location = event ? editorialLocation(event, locale) : null;
  const meta = event ? editorialSeo(event, locale, availableLocales()) : null;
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
    <PublicShell
      title={text?.title ?? t(loading ? 'common.loading' : 'editorial.unavailable')}
      stackHeader
    >
      {!event ? <NoIndexHead /> : null}
      {event && text && meta ? (
        <>
          <SeoHead meta={meta} />
          {meta?.robots === 'index,follow' ? (
            <SeoData
              cacheKey={`markdown:editorial:${id}`}
              data={editorialMarkdownDocument(event, locale, meta)}
            />
          ) : null}
          <SeoData cacheKey={`editorial:${id}`} data={event} />
          <EditorialContent event={event} locale={locale} />
          <ThemedText suppressHydrationWarning>
            {formatEditorialDate(event.facts.start, locale)}
          </ThemedText>
          <ThemedText>
            {[location?.address, location?.city, editorialCountryName(event.country_code, locale)]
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
          <ThemedText type="small" themeColor="textSecondary" suppressHydrationWarning>
            {t('editorial.published')}: {formatEditorialDate(event.published_at!, locale)}
          </ThemedText>
          <View style={[styles.notice, { backgroundColor: theme.backgroundElement }]}>
            <Info size={18} color={theme.textSecondary} />
            <ThemedText type="smallBold" style={styles.noticeText}>
              {t('editorial.bookingUnavailable')}
            </ThemedText>
          </View>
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
        </>
      ) : null}
    </PublicShell>
  );
}

const styles = StyleSheet.create({
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.two,
  },
  noticeText: { flex: 1 },
});
