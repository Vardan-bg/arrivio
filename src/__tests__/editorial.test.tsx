import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { AdminEditorial } from '@/components/admin-editorial';
import { EditorialContent } from '@/components/editorial-content';
import { EditorialCard } from '@/components/editorial-card';
import { EditorialProcessingTimes } from '@/components/editorial-processing-times';
import EditorialEventPage from '@/app/[locale]/news/[id]';
import {
  editorialCalendar,
  editorialIsOutdated,
  editorialLocation,
  editorialNarrativeSentences,
  normalizeEditorialSentence,
  type EditorialEvent,
} from '@/lib/editorial';
import { editorialMarkdownDocument, editorialSeo } from '@/lib/seo/editorial';
import { editorialDiscoveryOccurrence } from '../../backend/src/shared/editorial-discovery';
import { getEditorialAdmin, getEditorialEvents, editorialAdminWrite } from '@/lib/api/editorial';
import {
  getEditorial,
  listEditorial,
  primeEditorialPages,
  initialEditorialFeed,
  EDITORIAL_SELECT,
} from '@/lib/public/editorial';
import { restGet, restGetAll } from '@/lib/public/rest';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/components/entity-cover', () => ({ EntityCover: () => null }));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: '00000000-0000-4000-8000-000000000001', locale: 'es' }),
}));
jest.mock('@/components/public/public-shell', () => ({
  PublicShell: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/components/seo-head', () => ({ SeoHead: () => null, SeoData: () => null }));
jest.mock('@/components/no-index-head', () => ({ NoIndexHead: () => null }));
jest.mock('@/lib/seo/available-locales', () => ({ availableLocales: () => ['en', 'es'] }));
jest.mock('@/components/public-link', () => ({
  PublicLink: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/components/external-link', () => ({
  ExternalLink: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/lib/api/editorial', () => ({
  getEditorialAdmin: jest.fn(),
  getEditorialEvents: jest.fn(),
  editorialAdminWrite: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'View' }));
jest.mock('@/lib/public/rest', () => ({ restGet: jest.fn(), restGetAll: jest.fn() }));
jest.mock('react-i18next', () => {
  const t = (key: string, args?: Record<string, unknown>) =>
    key === 'editorial.admin.estimate'
      ? `${args?.days} days, ${args?.count} remaining`
      : key === 'editorial.timing.values'
        ? `Search: ${args?.search} s · Writing: ${args?.generation} s`
        : key;
  return { useTranslation: () => ({ t }) };
});

const event: EditorialEvent = {
  id: '00000000-0000-4000-8000-000000000001',
  country_code: 'AM',
  facts: {
    title: 'Science Forum',
    description: '',
    country: 'AM',
    start: '2027-02-10',
    sourceUrl: 'https://source.example/event',
    officialUrl: 'https://official.example/forum',
  },
  category: 'conference',
  topic: 'science',
  translations: {
    en: {
      title: 'Science Forum',
      sentences: ['Researchers gather to discuss astronomy.'],
      audience: 'Researchers',
    },
    es: { title: 'Foro de ciencia', sentences: ['Un encuentro dedicado a la astronomía.'] },
  },
  status: 'published',
  published_at: '2026-10-27T12:01:00Z',
  updated_at: '2026-10-27T12:01:00Z',
};

beforeEach(() => {
  jest.clearAllMocks();
});
it('recalculates the remaining duration immediately when the admin edits daily throughput, then saves it', async () => {
  jest.mocked(getEditorialAdmin).mockResolvedValue({
    settings: { enabled: false, use_system_models: false, daily_limit: 2, daily_attempt_limit: 8 },
    countries: [
      {
        code: 'AM',
        name: 'Armenia',
        population: 3e6,
        population_year: 2024,
        quota: 10,
        published_count: 1,
        locales: ['en', 'hy'],
        enabled: true,
      },
      {
        code: 'VA',
        name: 'Vatican',
        population: null,
        population_year: 2024,
        quota: 1,
        published_count: 0,
        locales: ['en'],
        enabled: false,
      },
    ],
    providers: [],
    sources: [],
    events: [],
    runs: [],
    providerOptions: ['groq'],
  });
  jest.mocked(editorialAdminWrite).mockResolvedValue({});
  const view = await render(<AdminEditorial />);
  await view.findByText('5 days, 9 remaining');
  await fireEvent.changeText(view.getByLabelText('editorial.admin.daily'), '3');
  await waitFor(() => expect(view.getByText('3 days, 9 remaining')).toBeTruthy());
  await fireEvent.press(view.getByText('common.save'));
  await waitFor(() =>
    expect(editorialAdminWrite).toHaveBeenCalledWith('settings', { attempts_per_day: 3 }, 'PATCH'),
  );
});
it('renders localized editorial copy and omits missing fields, prices and all attendance actions', async () => {
  const card = await render(<EditorialCard event={event} locale="es" />);
  expect(card.getByText('Foro de ciencia')).toBeTruthy();
  expect(card.getByText('editorial.bookingUnavailable')).toBeTruthy();
  expect(card.queryByText(/free|paid|RSVP|home.going/i)).toBeNull();
  const content = await render(<EditorialContent event={event} locale="en" />);
  expect(content.getByText('Researchers gather to discuss astronomy. Researchers.')).toBeTruthy();
  expect(content.queryByText('editorial.fields.importance')).toBeNull();
  expect(content.queryByText('editorial.perspective')).toBeNull();
});
it('treats date-only events as current through their day and timed events by their end', () => {
  const dateOnly = {
    ...event,
    facts: { ...event.facts, start: '2026-10-30', end: '2026-10-30' },
  };
  expect(editorialIsOutdated(dateOnly, new Date('2026-10-30T23:59:00Z'))).toBe(false);
  expect(editorialIsOutdated(dateOnly, new Date('2026-10-31T00:00:00Z'))).toBe(true);
  const timed = {
    ...event,
    facts: { ...event.facts, start: '2026-10-30T10:00:00Z', end: '2026-10-31T10:00:00Z' },
  };
  expect(editorialIsOutdated(timed, new Date('2026-10-31T09:59:00Z'))).toBe(false);
  expect(editorialIsOutdated(timed, new Date('2026-10-31T10:01:00Z'))).toBe(true);
});
it('uses translated editorial address and city in the feed, calendar and SEO', () => {
  const localized = {
    ...event,
    facts: {
      ...event.facts,
      address: '38/5 Sarjapur Rd',
      city: 'Bengaluru',
    },
    translations: {
      ...event.translations,
      en: {
        ...event.translations.en,
        address: '38/5 सरजापुर रोड',
        city: 'बेंगलुरु',
      },
    },
  };
  expect(editorialLocation(localized, 'en')).toEqual({
    address: '38/5 सरजापुर रोड',
    city: 'बेंगलुरु',
  });
  const occurrence = editorialDiscoveryOccurrence(localized, 'en');
  expect(occurrence.address).toBe('38/5 सरजापुर रोड');
  expect(occurrence.city).toBe('बेंगलुरु');
  expect(editorialCalendar(localized, 'en')).toContain('38/5 सरजापुर रोड');
  expect(editorialSeo(localized, 'en', ['en']).jsonLd[0]).toMatchObject({
    about: {
      location: {
        address: {
          streetAddress: '38/5 सरजापुर रोड',
          addressLocality: 'बेंगलुरु',
        },
      },
    },
  });
  expect(
    editorialLocation({ ...localized, translations: { en: { ...event.translations.en } } }, 'en'),
  ).toEqual({ address: '38/5 Sarjapur Rd', city: 'Bengaluru' });
});
it('shows optional editorial details after the description with bold field labels', async () => {
  const detailed = {
    ...event,
    translations: {
      en: {
        title: 'Science Forum',
        sentences: ['I am curious about this astronomy gathering.'],
        importance: 'high' as const,
        category: 'Conference programme',
        topic: 'Astronomy',
        highlights: 'I would look for the hands-on telescope session.',
      },
    },
  };
  const view = await render(<EditorialContent event={detailed} locale="en" />);
  expect(view.getByText(/editorial\.fields\.importance: editorial\.importance\.high/)).toBeTruthy();
  expect(view.getByText(/editorial\.fields\.category: Conference programme/)).toBeTruthy();
  expect(view.getByText(/editorial\.fields\.topic: Astronomy/)).toBeTruthy();
  expect(view.getByText(/editorial\.fields\.highlights: I would look/)).toBeTruthy();
  expect(view.queryByText('editorial.perspective')).toBeNull();
});
it.each(['card', 'article'])(
  'renders a country-only %s without Intl.DisplayNames',
  async (surface) => {
    const descriptor = Object.getOwnPropertyDescriptor(Intl, 'DisplayNames')!;
    Object.defineProperty(Intl, 'DisplayNames', { ...descriptor, value: undefined });
    jest.mocked(restGet).mockResolvedValue([event]);
    try {
      const view = await render(
        surface === 'card' ? <EditorialCard event={event} locale="es" /> : <EditorialEventPage />,
      );
      expect(await view.findByText('Armenia')).toBeTruthy();
      expect(view.getByText('editorial.bookingUnavailable')).toBeTruthy();
      if (surface === 'article') {
        expect(view.getByText('editorial.source')).toBeTruthy();
        expect(view.getByText('editorial.official')).toBeTruthy();
        const rendered = JSON.stringify(view.toJSON());
        expect(rendered.indexOf('editorial.bookingUnavailable')).toBeLessThan(
          rendered.indexOf('editorial.calendar'),
        );
      }
      expect(
        view.getByText(surface === 'card' ? 'Foro de ciencia' : event.translations.es.sentences[0]),
      ).toBeTruthy();
    } finally {
      Object.defineProperty(Intl, 'DisplayNames', descriptor);
    }
  },
);
it('keeps connection forms out of the overview and opens them only when requested', async () => {
  jest.mocked(getEditorialAdmin).mockResolvedValue({
    settings: { enabled: false, use_system_models: true, daily_limit: 2, daily_attempt_limit: 8 },
    countries: [],
    providers: [],
    sources: [],
    events: [],
    runs: [],
    providerOptions: ['groq'],
  });
  const view = await render(<AdminEditorial />);
  await view.findByText('editorial.ui.schedule');
  expect(view.queryByText('editorial.admin.key')).toBeNull();
  await fireEvent.press(view.getByText('editorial.ui.tabs.ai'));
  expect(view.queryByText('editorial.admin.key')).toBeNull();
  await fireEvent.press(view.getByText('editorial.admin.addProvider'));
  expect(view.getByText('editorial.admin.key')).toBeTruthy();
});
it('runs one manual search without enabling the automatic cycle', async () => {
  jest.mocked(getEditorialAdmin).mockResolvedValue({
    settings: { enabled: false, use_system_models: true, daily_limit: 2, daily_attempt_limit: 8 },
    countries: [],
    providers: [],
    sources: [],
    events: [],
    runs: [],
    providerOptions: ['groq'],
  });
  jest.mocked(editorialAdminWrite).mockResolvedValue({ status: 'skipped' });
  const view = await render(<AdminEditorial />);
  await view.findByText('editorial.admin.publishOne');
  expect(view.getByLabelText('editorial.admin.enabled').props.value).toBe(false);
  await fireEvent.press(view.getByText('editorial.admin.publishOne'));
  await waitFor(() =>
    expect(editorialAdminWrite).toHaveBeenCalledWith('run', { preview: false }, 'POST'),
  );
  expect(editorialAdminWrite).not.toHaveBeenCalledWith(
    'settings',
    expect.anything(),
    expect.anything(),
  );
  expect(view.getByLabelText('editorial.admin.enabled').props.value).toBe(false);
});
it('loads the searchable article library and saves edits while preserving other languages', async () => {
  jest.mocked(getEditorialAdmin).mockResolvedValue({
    settings: { enabled: false, use_system_models: true, daily_limit: 2, daily_attempt_limit: 8 },
    countries: [],
    providers: [],
    sources: [],
    events: [],
    runs: [],
    providerOptions: ['groq'],
  });
  jest.mocked(getEditorialEvents).mockResolvedValue({
    events: [{ ...event, status: 'draft', published_at: null, warnings: [] }],
    total: 1,
  });
  jest.mocked(editorialAdminWrite).mockResolvedValue({});
  const view = await render(<AdminEditorial />);
  await view.findByText('editorial.ui.schedule');
  await fireEvent.press(view.getByText('editorial.ui.tabs.library'));
  await view.findByText('Science Forum');
  expect(getEditorialEvents).toHaveBeenCalledWith({ q: '', status: 'all', offset: 0 });
  await fireEvent.press(view.getByText('common.edit'));
  await view.findByText('editorial.ui.preview');
  await fireEvent.changeText(view.getByDisplayValue('Science Forum'), 'Edited Science Forum');
  await fireEvent.press(view.getByText('common.save'));
  await waitFor(() =>
    expect(editorialAdminWrite).toHaveBeenCalledWith(
      `events/${event.id}`,
      expect.objectContaining({
        category: 'conference',
        translations: expect.objectContaining({
          en: expect.objectContaining({ title: 'Edited Science Forum' }),
          es: event.translations.es,
        }),
      }),
      'PATCH',
    ),
  );
});
it('marks a past draft as outdated in the admin library before publication', async () => {
  jest.mocked(getEditorialAdmin).mockResolvedValue({
    settings: { enabled: false, use_system_models: true, daily_limit: 2, daily_attempt_limit: 8 },
    countries: [],
    providers: [],
    sources: [],
    events: [],
    runs: [],
    providerOptions: ['groq'],
  });
  jest.mocked(getEditorialEvents).mockResolvedValue({
    events: [
      {
        ...event,
        facts: { ...event.facts, start: '2026-10-30', end: '2026-10-30' },
        status: 'draft',
        published_at: null,
        warnings: [],
      },
    ],
    total: 1,
  });
  const view = await render(<AdminEditorial />);
  await view.findByText('editorial.ui.schedule');
  await fireEvent.press(view.getByText('editorial.ui.tabs.library'));
  await view.findByText('Science Forum');
  expect(view.getByText('editorial.outdated')).toBeTruthy();
});
it('publishes visible draft edits in one request while preserving other language versions', async () => {
  jest.mocked(getEditorialAdmin).mockResolvedValue({
    settings: { enabled: false, use_system_models: true, daily_limit: 2, daily_attempt_limit: 8 },
    countries: [],
    providers: [],
    sources: [],
    events: [],
    runs: [],
    providerOptions: ['groq'],
  });
  jest.mocked(getEditorialEvents).mockResolvedValue({
    events: [{ ...event, status: 'draft', published_at: null, warnings: [] }],
    total: 1,
  });
  jest.mocked(editorialAdminWrite).mockResolvedValue({});
  const view = await render(<AdminEditorial />);
  await view.findByText('editorial.ui.schedule');
  await fireEvent.press(view.getByText('editorial.ui.tabs.library'));
  await view.findByText('Science Forum');
  await fireEvent.press(view.getByText('common.edit'));
  await view.findByText('editorial.ui.preview');
  await fireEvent.changeText(view.getByDisplayValue('Science Forum'), 'Revised Science Forum');
  await fireEvent.changeText(
    view.getByDisplayValue(event.translations.en.sentences[0]),
    'Researchers share new astronomy findings.',
  );
  await fireEvent.press(view.getByText('editorial.categories.culture'));
  await fireEvent.press(view.getByText('editorial.ui.editContext'));
  await fireEvent.changeText(view.getByDisplayValue('Researchers'), 'Curious readers');
  await fireEvent.press(view.getByText('editorial.ui.publishDraft'));
  await waitFor(() =>
    expect(editorialAdminWrite).toHaveBeenCalledWith(
      `events/${event.id}`,
      {
        status: 'published',
        category: 'culture',
        translations: {
          en: {
            title: 'Revised Science Forum',
            sentences: ['Researchers share new astronomy findings.'],
            audience: 'Curious readers',
          },
          es: event.translations.es,
        },
      },
      'PATCH',
    ),
  );
  expect(editorialAdminWrite).toHaveBeenCalledTimes(1);
});
it.each(['published', 'disabled'] as const)(
  'changes %s article visibility without sending editorial text',
  async (status) => {
    jest.mocked(getEditorialAdmin).mockResolvedValue({
      settings: { enabled: false, use_system_models: true, daily_limit: 2, daily_attempt_limit: 8 },
      countries: [],
      providers: [],
      sources: [],
      events: [],
      runs: [],
      providerOptions: ['groq'],
    });
    jest
      .mocked(getEditorialEvents)
      .mockResolvedValue({ events: [{ ...event, status, warnings: [] }], total: 1 });
    jest.mocked(editorialAdminWrite).mockResolvedValue({});
    const view = await render(<AdminEditorial />);
    await view.findByText('editorial.ui.schedule');
    await fireEvent.press(view.getByText('editorial.ui.tabs.library'));
    await view.findByText('Science Forum');
    await fireEvent.press(view.getByText('common.view'));
    await view.findByText('editorial.ui.immutable');
    await fireEvent.press(
      view.getByText(status === 'published' ? 'editorial.admin.disable' : 'editorial.ui.restore'),
    );
    await waitFor(() =>
      expect(editorialAdminWrite).toHaveBeenCalledWith(
        `events/${event.id}`,
        { status: status === 'published' ? 'disabled' : 'published' },
        'PATCH',
      ),
    );
    expect(editorialAdminWrite).toHaveBeenCalledTimes(1);
  },
);
it('emits real editorial dates, accurate locale alternates and Event facts without offers or geo', () => {
  const meta = editorialSeo(event, 'es', ['en', 'es', 'fr']);
  expect(meta.robots).toBe('index,follow');
  expect(meta.canonical).toContain(`/es/news/${event.id}`);
  expect(meta.alternates.map((a) => a.hreflang)).toEqual(['en', 'es', 'x-default']);
  expect(meta.jsonLd[0]).toMatchObject({
    author: { '@type': 'Person', name: 'Tanchez V.' },
    publisher: { '@type': 'Organization', name: 'attnd.io' },
    datePublished: event.published_at,
    dateModified: event.updated_at,
    about: { '@type': 'Event', startDate: '2027-02-10' },
  });
  expect(JSON.stringify(meta)).not.toMatch(/"offers"|"price"|"geo"|"latitude"|"attendee"/);
  expect(meta.jsonLd[0].about).not.toHaveProperty('author');
  expect(editorialSeo(event, 'fr', ['en', 'es', 'fr']).robots).toBe('noindex,follow');
  expect(editorialSeo({ ...event, is_indexable: false }, 'en', ['en']).robots).toBe(
    'noindex,follow',
  );
});
it('exports a date-only calendar entry without invented times or coordinates and escapes content', () => {
  const calendar = editorialCalendar(event, 'en');
  expect(calendar).toContain('DTSTART;VALUE=DATE:20270210');
  expect(calendar).not.toContain('20270210T000000');
  expect(calendar).not.toContain('GEO:');
  expect(calendar).toContain('SUMMARY:Science Forum');
  expect(
    editorialCalendar({ ...event, facts: { ...event.facts, end: '2027-02-12' } }, 'en'),
  ).toContain('DTEND;VALUE=DATE:20270213');
});
it('reads only public columns through PostgREST, with country/topic/date filters', async () => {
  jest.mocked(restGet).mockResolvedValue([event]);
  expect(await getEditorial(event.id)).toEqual(event);
  expect(restGet).toHaveBeenCalledWith(
    'editorial_events',
    expect.objectContaining({
      select: EDITORIAL_SELECT,
      status: 'eq.published',
      id: `eq.${event.id}`,
    }),
  );
  await listEditorial({ country: 'AM', topic: 'science', from: '2027-01-01' });
  expect(restGet).toHaveBeenLastCalledWith(
    'editorial_events',
    expect.objectContaining({
      country_code: 'eq.AM',
      topic: 'eq.science',
      'facts->>start': 'gte.2027-01-01',
    }),
  );
  expect(EDITORIAL_SELECT).not.toMatch(/warnings|scope|provider|usage/);
});
it('initially selects the newest six publications from ID-ordered primed pages', async () => {
  const now = Date.now();
  const rows = Array.from({ length: 8 }, (_, index) => ({
    ...event,
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    facts: { ...event.facts, start: new Date(now + 86_400_000).toISOString().slice(0, 10) },
    published_at: new Date(now - (8 - index) * 60_000).toISOString(),
  }));
  rows[6].published_at = rows[5].published_at;
  jest.mocked(restGetAll).mockResolvedValue(rows);
  await primeEditorialPages();
  expect(initialEditorialFeed('en').map((row) => row.id)).toEqual([
    rows[7].id,
    rows[5].id,
    rows[6].id,
    rows[4].id,
    rows[3].id,
    rows[2].id,
  ]);
});
it('renders the first-person introduction and reflection as one paragraph without a perspective heading', async () => {
  const copy = {
    ...event,
    translations: {
      en: {
        title: 'Science Forum',
        sentences: ['I am drawn to this forum.'],
        why: '\n I like its astronomy\nfocus. \n',
        audience: 'I would recommend it to curious readers.',
      },
    },
  };
  const view = await render(<EditorialContent event={copy} locale="en" />);
  expect(
    view.getByText(
      'I am drawn to this forum. I like its astronomy focus. I would recommend it to curious readers.',
    ),
  ).toBeTruthy();
  expect(view.queryByText(/perspective/)).toBeNull();
  expect(view.queryByText(/editorial\.fields\.(why|audience)/)).toBeNull();
});
it('shows recorded timings and identifies a shared batch without inventing old measurements', async () => {
  const view = await render(
    <EditorialProcessingTimes
      timings={{ search_ms: 1250, generation_ms: 25400, search_shared: true }}
    />,
  );
  expect(view.getByText(/Search: 1.3 s · Writing: 25.4 s/)).toBeTruthy();
  expect(view.getByText(/editorial.timing.shared/)).toBeTruthy();
  await view.rerender(<EditorialProcessingTimes timings={null} />);
  expect(view.getByText('editorial.timing.unrecorded')).toBeTruthy();
});

it('keeps the entire legacy description within three sentences in the page and SEO', async () => {
  const copy = {
    ...event,
    translations: {
      en: {
        title: 'Science Forum',
        sentences: ['I am drawn to this forum.', 'I notice its date.', 'I am curious about it.'],
        why: 'I like its astronomy focus. I want to know more.',
        audience: 'I would recommend it to curious readers.',
        highlights: 'This must not create an extra sentence.',
      },
    },
  };
  const paragraph =
    'I am drawn to this forum. I like its astronomy focus. I would recommend it to curious readers.';
  expect(editorialNarrativeSentences(copy.translations.en)).toHaveLength(3);
  const view = await render(<EditorialContent event={copy} locale="en" />);
  expect(view.getByText(paragraph)).toBeTruthy();
  expect(view.queryByText(/I notice its date/)).toBeNull();
  expect(
    view.getByText(/editorial\.fields\.highlights: This must not create an extra sentence/),
  ).toBeTruthy();
  expect(editorialSeo(copy, 'en', ['en']).jsonLd[0].description).toBe(paragraph);
  const document = editorialMarkdownDocument(copy, 'en', editorialSeo(copy, 'en', ['en']));
  expect(document.facts.find((fact) => fact.key === 'description')?.value).toBe(paragraph);
  expect(document.facts).toContainEqual({ key: 'author', value: 'Tanchez V.' });
  expect(document.facts).toContainEqual({ key: 'sourceUrl', value: copy.facts.sourceUrl });
  expect(document.facts.some((fact) => ['price', 'capacity', 'attendee'].includes(fact.key))).toBe(
    false,
  );
  const calendar = editorialCalendar(copy, 'en').replace(/\r?\n /g, '');
  expect(calendar).toContain(`DESCRIPTION:${paragraph}`);
  expect(calendar).not.toContain('This must not create an extra sentence');
});

it('does not advertise unpublished, unindexed or untranslated editorial Markdown', () => {
  for (const [copy, locale] of [
    [{ ...event, status: 'draft' as const }, 'en'],
    [{ ...event, is_indexable: false }, 'en'],
    [event, 'fr'],
  ] as const) {
    const meta = editorialSeo(copy, locale, ['en', 'es', 'fr']);
    expect(editorialMarkdownDocument(copy, locale, meta).eligible).toBe(false);
  }
});

it('keeps validated sentence entries readable without native sentence segmentation', () => {
  const descriptor = Object.getOwnPropertyDescriptor(Intl, 'Segmenter');
  try {
    Object.defineProperty(Intl, 'Segmenter', { value: undefined, configurable: true });
    expect(
      editorialNarrativeSentences({
        title: 'Forum',
        sentences: ['I am curious', 'I would read more.'],
      }),
    ).toEqual(['I am curious.', 'I would read more.']);
  } finally {
    if (descriptor) Object.defineProperty(Intl, 'Segmenter', descriptor);
  }
  expect(
    editorialNarrativeSentences({ title: 'Forum', sentences: ['I am curious.'] }, 'invalid_locale'),
  ).toEqual(['I am curious.']);
  expect(normalizeEditorialSentence('मैं इस मंच पर गौर कर रहा हूँ।.')).toBe(
    'मैं इस मंच पर गौर कर रहा हूँ।',
  );
  expect(normalizeEditorialSentence('یہ ایک واقعہ ہے۔.')).toBe('یہ ایک واقعہ ہے۔');
  expect(normalizeEditorialSentence('هل هذا حدث؟.')).toBe('هل هذا حدث؟');
  expect(
    editorialNarrativeSentences(
      { title: 'मंच', sentences: ['मैं इस मंच पर गौर कर रहा हूँ।.', 'मुझे यह रोचक लगता है।.'] },
      'hi',
    ),
  ).toEqual(['मैं इस मंच पर गौर कर रहा हूँ।', 'मुझे यह रोचक लगता है।']);
});
