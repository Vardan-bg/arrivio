import { createInstance } from 'i18next';
import { attendancePageAnswers } from '@/lib/attendance-page-faq';
import { discoveryDocument } from '@/lib/discoverability';
import { localizedDiscoveryAnswers } from '@/lib/discovery-answers';
import en from '@/i18n/locales/en.json';
import es from '@/__tests__/fixtures/published-spanish.json';

const startsAt = new Date(Date.now() + 86_400_000).toISOString();
const endsAt = new Date(Date.now() + 90_000_000).toISOString();
const context = {
  queueId: 'queue',
  title: 'Workshop',
  venue: '12 Main Street',
  organizer: 'Studio',
  startsAt,
  endsAt,
  timezone: 'Asia/Yerevan',
  status: 'active',
  isPaid: false,
};
async function translator(locale = 'en') {
  const i18n = createInstance();
  await i18n.init({ lng: locale, resources: { en: { translation: en }, es: { translation: es } } });
  return i18n.t;
}

it.each(['en', 'es'])(
  'uses the same %s public facts as discovery, without requiring SEO eligibility',
  async (locale) => {
    const t = await translator(locale);
    const translations = ['en', 'es'].map((locale) => ({
      locale,
      name: context.title,
      address: context.venue,
    }));
    const document = discoveryDocument(
      {
        kind: 'event',
        event: {
          id: 'event',
          status: 'active',
          starts_at: startsAt,
          ends_at: endsAt,
          timezone: context.timezone,
          queues: {
            id: 'queue',
            mode: 'attendance',
            status: 'active',
            visibility: 'listed',
            default_locale: 'en',
            is_paid: false,
            is_indexable: true,
            queue_translations: translations,
            organizations: {
              id: 'org',
              status: 'confirmed',
              default_locale: 'en',
              is_indexable: true,
              organization_translations: ['en', 'es'].map((locale) => ({ locale, name: 'Studio' })),
            },
          },
        },
      },
      locale,
      'https://example.com',
    );
    expect(document.eligible).toBe(true);
    const answers = attendancePageAnswers(context, locale, t);
    expect(answers).toEqual(localizedDiscoveryAnswers(document, t));
    expect(answers.find((answer) => answer.key === 'price')?.answer).toBe(
      locale === 'es' ? es.discoverability.free : en.discoverability.free,
    );
    expect(
      attendancePageAnswers(
        { ...context, startsAt: '2020-01-01T10:00:00Z', endsAt: '2020-01-01T11:00:00Z' },
        locale,
        t,
      ).some((answer) => answer.key === 'dates'),
    ).toBe(true);
  },
);

it('reflects changed dates, venue, fee and cancellation without copying personal RSVP or live counts', async () => {
  const t = await translator();
  const answers = attendancePageAnswers(
    {
      ...context,
      venue: 'New venue',
      status: 'cancelled',
      isPaid: true,
      ticketPrice: 2500,
      currency: 'AMD',
      capacity: 12,
      goingCount: 5,
    },
    'en',
    t,
  );
  expect(answers).toContainEqual({
    key: 'location',
    question: en.discoverability.questions.location,
    answer: 'New venue',
  });
  expect(answers.find((answer) => answer.key === 'price')?.answer).toBe('2500 AMD');
  expect(answers.find((answer) => answer.key === 'status')?.answer).toBe(
    en.discoverability.cancelled,
  );
  expect(JSON.stringify(answers)).not.toMatch(/capacity|goingCount|registrationId|remaining/);
});

it('omits incomplete or invalid facts without guessing a fee or a date', async () => {
  const t = await translator();
  expect(
    attendancePageAnswers(
      { queueId: 'queue', title: 'Draft', isPaid: true, ticketPrice: 12 },
      'en',
      t,
    ),
  ).toEqual([]);
  const answers = attendancePageAnswers(
    { ...context, startsAt: 'invalid', isPaid: undefined },
    'en',
    t,
  );
  expect(answers.map((answer) => answer.key)).toEqual(['location', 'organizer']);
});
