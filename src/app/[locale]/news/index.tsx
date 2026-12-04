import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { PublicShell } from '@/components/public/public-shell';
import { EditorialCard } from '@/components/editorial-card';
import { Button } from '@/components/button';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { SeoData, SeoHead } from '@/components/seo-head';
import { initialEditorialFeed, listEditorial } from '@/lib/public/editorial';
import { generateSeo } from '@/lib/seo/generator';
import { availableLocales } from '@/lib/seo/available-locales';
import { Spacing } from '@/constants/theme';
import {
  EDITORIAL_COUNTRY_CODES,
  editorialCountryName,
  type EditorialEvent,
} from '@/lib/editorial';

export default function EditorialIndex() {
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const { t } = useTranslation();
  const [events, setEvents] = useState<EditorialEvent[]>(() =>
    initialEditorialFeed(locale, 'index'),
  );
  const [country, setCountry] = useState('');
  const [countryName, setCountryName] = useState('');
  const [city, setCity] = useState('');
  const [category, setCategory] = useState('');
  const [topic, setTopic] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const requestGeneration = useRef(0);
  const [more, setMore] = useState(true);
  const [filter, setFilter] = useState({
    country: '',
    city: '',
    category: '',
    topic: '',
    from: '',
    to: '',
  });
  useEffect(() => {
    requestGeneration.current++;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- new filters invalidate pending pagination
    setBusy(false);
    let alive = true;
    void listEditorial({ ...filter, locale, limit: 50 })
      .then((rows) => {
        if (alive) {
          setEvents(rows);
          setMore(rows.length === 50);
          setError('');
        }
      })
      .catch(() => {
        if (alive) setError(t('common.error'));
      });
    return () => {
      alive = false;
      requestGeneration.current++;
    };
  }, [filter, locale, t]);
  async function loadMore() {
    const generation = requestGeneration.current;
    setBusy(true);
    try {
      const rows = await listEditorial({ ...filter, locale, offset: events.length, limit: 50 });
      if (generation !== requestGeneration.current) return;
      setEvents([...events, ...rows]);
      setMore(rows.length === 50);
    } catch {
      if (generation === requestGeneration.current) setError(t('common.error'));
    } finally {
      if (generation === requestGeneration.current) setBusy(false);
    }
  }
  return (
    <PublicShell title={t('home.events')} stackHeader>
      <SeoHead
        meta={generateSeo({
          entity: {
            kind: 'static',
            path: '/news/',
            name: t('home.events'),
            description: t('editorial.independent'),
          },
          locale,
          availableLocales: availableLocales(),
          indexable: events.length > 0,
        })}
      />
      <SeoData cacheKey={`editorial-index:${locale}`} data={events} />
      <View style={{ gap: Spacing.two }}>
        <ThemedInput
          label={t('editorial.country')}
          value={countryName}
          onChangeText={(v) => {
            setCountryName(v);
            setCountry('');
          }}
        />
        {countryName && !country
          ? EDITORIAL_COUNTRY_CODES.filter((code) =>
              editorialCountryName(code, locale)
                .toLocaleLowerCase(locale)
                .includes(countryName.toLocaleLowerCase(locale)),
            )
              .slice(0, 5)
              .map((code) => (
                <Button
                  key={code}
                  variant="ghost"
                  title={editorialCountryName(code, locale)}
                  onPress={() => {
                    setCountry(code);
                    setCountryName(editorialCountryName(code, locale));
                  }}
                />
              ))
          : null}
        <ThemedInput label={t('editorial.city')} value={city} onChangeText={setCity} />
        <ThemedText type="smallBold">{t('editorial.fields.category')}</ThemedText>
        <ScrollView horizontal contentContainerStyle={{ gap: Spacing.two }}>
          <Button
            variant={category ? 'ghost' : 'primary'}
            title={t('editorial.all')}
            onPress={() => setCategory('')}
          />
          {[
            'conference',
            'exhibition',
            'festival',
            'concert',
            'workshop',
            'culture',
            'sport',
            'other',
          ].map((value) => (
            <Button
              key={value}
              variant={category === value ? 'primary' : 'ghost'}
              title={t(`editorial.categories.${value}`)}
              onPress={() => setCategory(value)}
            />
          ))}
        </ScrollView>
        <ThemedInput label={t('editorial.fields.topic')} value={topic} onChangeText={setTopic} />
        <ThemedInput
          label={t('editorial.from')}
          value={from}
          onChangeText={setFrom}
          placeholder="YYYY-MM-DD"
        />
        <ThemedInput
          label={t('editorial.to')}
          value={to}
          onChangeText={setTo}
          placeholder="YYYY-MM-DD"
        />
        <Button
          variant="secondary"
          title={t('editorial.filter')}
          onPress={() =>
            setFilter({
              country,
              city,
              category,
              topic,
              from: /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : '',
              to: /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : '',
            })
          }
        />
      </View>
      {error ? <ThemedText>{error}</ThemedText> : null}
      {events.map((event) => (
        <EditorialCard key={event.id} event={event} locale={locale} />
      ))}
      {!events.length ? <ThemedText>{t('editorial.empty')}</ThemedText> : null}
      {more ? (
        <Button
          variant="secondary"
          title={t('editorial.more')}
          loading={busy}
          onPress={() => void loadMore()}
        />
      ) : null}
    </PublicShell>
  );
}
