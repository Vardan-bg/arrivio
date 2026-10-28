import { editorialCalendar, editorialCalendarLink, type EditorialEvent } from '@/lib/editorial';

const event: EditorialEvent = {
  id: '00000000-0000-4000-8000-000000000001',
  country_code: 'AM',
  facts: {
    title: 'Astronomy & Art / 2027',
    description: '',
    country: 'AM',
    city: 'Yerevan',
    address: 'Science Hall, 5 & 7',
    start: '2027-02-10',
    sourceUrl: 'https://source.example/event',
    officialUrl: 'https://official.example/forum?edition=2027&section=astronomy',
  },
  category: 'conference',
  topic: 'astronomy',
  translations: {
    en: { title: 'Astronomy & Art / 2027', sentences: ['A meeting about astronomy and art.'] },
    hy: { title: 'Աստղագիտություն և արվեստ', sentences: ['Աստղագիտության և արվեստի հանդիպում։'] },
  },
  status: 'published',
  published_at: '2026-10-28T10:30:00Z',
  updated_at: '2026-10-28T10:30:00Z',
};

it('opens one all-day date with an exclusive next-day end in both providers', () => {
  const google = new URL(editorialCalendarLink(event, 'en', 'google'));
  expect(google.origin).toBe('https://calendar.google.com');
  expect(google.searchParams.get('action')).toBe('TEMPLATE');
  expect(google.searchParams.get('dates')).toBe('20270210/20270211');
  const outlook = new URL(editorialCalendarLink(event, 'en', 'outlook'));
  expect(outlook.origin).toBe('https://outlook.live.com');
  expect(outlook.searchParams.get('startdt')).toBe('2027-02-10');
  expect(outlook.searchParams.get('enddt')).toBe('2027-02-11');
  expect(outlook.searchParams.get('allday')).toBe('true');
});

it('preserves all days of a multi-day date-only event, including a month boundary', () => {
  const multi = { ...event, facts: { ...event.facts, start: '2027-02-27', end: '2027-02-28' } };
  const google = new URL(editorialCalendarLink(multi, 'en', 'google'));
  expect(google.searchParams.get('dates')).toBe('20270227/20270301');
  const outlook = new URL(editorialCalendarLink(multi, 'en', 'outlook'));
  expect(outlook.searchParams.get('startdt')).toBe('2027-02-27');
  expect(outlook.searchParams.get('enddt')).toBe('2027-03-01');
  expect(outlook.searchParams.get('allday')).toBe('true');
});

it('preserves explicit UTC times without converting them into all-day dates', () => {
  const timed = {
    ...event,
    facts: { ...event.facts, start: '2027-02-10T19:00:00Z', end: '2027-02-10T21:15:00Z' },
  };
  const google = new URL(editorialCalendarLink(timed, 'en', 'google'));
  expect(google.searchParams.get('dates')).toBe('20270210T190000Z/20270210T211500Z');
  const outlook = new URL(editorialCalendarLink(timed, 'en', 'outlook'));
  expect(outlook.searchParams.get('startdt')).toBe('2027-02-10T19:00:00Z');
  expect(outlook.searchParams.get('enddt')).toBe('2027-02-10T21:15:00Z');
  expect(outlook.searchParams.get('allday')).toBe('false');
});

it('does not invent an end time from a date-only end for a timed event', () => {
  const mixed = {
    ...event,
    facts: { ...event.facts, start: '2027-02-10T19:00:00Z', end: '2027-02-10' },
  };
  expect(editorialCalendar(mixed, 'en')).not.toContain('DTEND');
  expect(new URL(editorialCalendarLink(mixed, 'en', 'google')).searchParams.get('dates')).toBe(
    '20270210T190000Z/20270210T190000Z',
  );
  expect(new URL(editorialCalendarLink(mixed, 'en', 'outlook')).searchParams.get('enddt')).toBe(
    mixed.facts.start,
  );
});
it('keeps matching all-day value types when the source has an end timestamp', () => {
  const mixed = { ...event, facts: { ...event.facts, end: '2027-02-11T19:00:00Z' } };
  const calendar = editorialCalendar(mixed, 'en');
  expect(calendar).toContain('DTSTART;VALUE=DATE:20270210');
  expect(calendar).toContain('DTEND;VALUE=DATE:20270212');
});

it.each(['google', 'outlook'] as const)(
  'encodes localized titles, location and the source link for %s',
  (provider) => {
    const url = new URL(editorialCalendarLink(event, 'hy', provider));
    const titleKey = provider === 'google' ? 'text' : 'subject';
    const bodyKey = provider === 'google' ? 'details' : 'body';
    expect(url.searchParams.get(titleKey)).toBe(event.translations.hy.title);
    expect(url.searchParams.get('location')).toBe('Science Hall, 5 & 7, Yerevan, AM');
    expect(url.searchParams.get(bodyKey)).toBe(
      event.translations.hy.sentences[0] + '\n' + event.facts.officialUrl,
    );
    expect(url.searchParams.has('section')).toBe(false);
    expect(new URL(editorialCalendarLink(event, 'en', provider)).searchParams.get(titleKey)).toBe(
      'Astronomy & Art / 2027',
    );
  },
);
