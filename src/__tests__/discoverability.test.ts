import {
  discoveryAnswers,
  discoveryDocument,
  publicHttpUrl,
  type DiscoveryQueue,
} from '@/lib/discoverability';

const queue: DiscoveryQueue = {
  id: 'queue-1',
  status: 'active',
  visibility: 'listed',
  is_indexable: true,
  default_locale: 'en',
  mode: 'attendance',
  is_paid: false,
  queue_translations: [
    {
      locale: 'en',
      name: 'Meetup',
      description: 'A practical workshop.',
      address: '12 Main St',
      city: 'Yerevan',
    },
    {
      locale: 'es',
      name: 'Encuentro',
      description: 'Un taller práctico.',
      address: '12 Main St',
      city: 'Ereván',
    },
  ],
  organizations: {
    id: 'org-1',
    status: 'confirmed',
    is_indexable: true,
    default_locale: 'en',
    organization_translations: [{ locale: 'en', name: 'Community' }],
  },
};
// Keep the fixture inside the 180-day publication window without expiring on
// a fixed calendar date.
const eventStart = new Date(Date.now() + 30 * 86_400_000);
eventStart.setUTCHours(10, 0, 0, 0);
const eventEnd = new Date(eventStart.getTime() + 2 * 3_600_000);
const event = {
  id: 'event-1',
  status: 'active',
  starts_at: eventStart.toISOString(),
  ends_at: eventEnd.toISOString(),
  timezone: 'Asia/Yerevan',
  queues: queue,
};

it('builds a connected, allowlisted document without copying personal or volatile data', () => {
  const source = { ...event, going_count: 5, manageToken: 'PRIVATE', registrations: ['PRIVATE'] };
  const document = discoveryDocument(
    { kind: 'event', event: source },
    'en',
    'https://example.test',
  );
  expect(document.eligible).toBe(true);
  expect(document.entityId).toBe('https://example.test/events/event-1#entity');
  expect(document.links.map((link) => link.relation)).toEqual(['organization']);
  expect(document.links.some((link) => link.url.includes('/queues/'))).toBe(false);
  expect(JSON.stringify(document)).not.toMatch(/PRIVATE|going_count|registrations|remaining/i);
  expect(document.facts.find((fact) => fact.key === 'price')).toMatchObject({
    value: '0',
    source: 'derived',
  });
});

it('allows attendance only as events and booking only as service pages', () => {
  const attendanceQueue = discoveryDocument({ kind: 'queue', queue }, 'en', 'https://example.test');
  expect(attendanceQueue.eligible).toBe(false);
  expect(attendanceQueue.issues).toContainEqual({
    code: 'wrong_page_type',
    field: 'mode',
    severity: 'blocked',
  });
  const service = { ...queue, mode: 'booking' };
  expect(
    discoveryDocument({ kind: 'queue', queue: service }, 'en', 'https://example.test').eligible,
  ).toBe(true);
  expect(
    discoveryDocument(
      { kind: 'event', event: { ...event, queues: service } },
      'en',
      'https://example.test',
    ).eligible,
  ).toBe(false);
});

it.each(['unlisted', 'private'])(
  'blocks distribution of %s events and honours parent opt out',
  (visibility) => {
    const document = discoveryDocument(
      { kind: 'event', event: { ...event, queues: { ...queue, visibility } } },
      'en',
      'https://example.test',
    );
    expect(document.eligible).toBe(false);
    expect(document.issues).toContainEqual({
      code: 'not_public',
      field: 'visibility',
      severity: 'blocked',
    });
    expect(
      discoveryDocument(
        {
          kind: 'queue',
          queue: { ...queue, organizations: { ...queue.organizations!, is_indexable: false } },
        },
        'en',
        'https://example.test',
      ).eligible,
    ).toBe(false);
  },
);

it('does not pretend a translated UI means translated entity content', () => {
  const document = discoveryDocument({ kind: 'queue', queue }, 'fr', 'https://example.test');
  expect(document.eligible).toBe(false);
  expect(document.issues.some((issue) => issue.code === 'missing_translation')).toBe(true);
  expect(document.facts.find((fact) => fact.key === 'description')?.sourceLocale).toBe('en');
});

it('answers in Spanish from known facts and does not invent registration or audience rules', () => {
  const document = discoveryDocument(
    { kind: 'event', event: { ...event, status: 'cancelled' } },
    'es',
    'https://example.test',
  );
  const answers = discoveryAnswers(document);
  expect(answers).toContainEqual({
    key: 'price',
    question: '¿Cuánto cuesta la inscripción?',
    answer: 'La inscripción es gratuita.',
  });
  expect(answers.find((answer) => answer.key === 'status')?.answer).toMatch(/cancelado/);
  const datesAnswer = answers.find((answer) => answer.key === 'dates')?.answer ?? '';
  expect(datesAnswer).toContain('Asia/Yerevan');
  expect(datesAnswer).toMatch(/14:00/);
  expect(datesAnswer).toMatch(/16:00/);
  expect(answers.some((answer) => /registration|experience/.test(answer.answer))).toBe(false);
});

it('does not fabricate currency or free admission from missing data', () => {
  const document = discoveryDocument(
    { kind: 'queue', queue: { ...queue, is_paid: true, ticket_price: 10, currency: null } },
    'en',
    'https://example.test',
  );
  expect(document.issues.some((issue) => issue.code === 'missing_currency')).toBe(true);
  expect(document.facts.some((fact) => fact.key === 'price')).toBe(false);
});

it('rejects unsafe URLs, origins and locale paths', () => {
  expect(publicHttpUrl('https://host.test/a?manageToken=private')).toBeNull();
  expect(publicHttpUrl('javascript:alert(1)')).toBeNull();
  expect(publicHttpUrl('https://user:pass@host.test')).toBeNull();
  expect(() =>
    discoveryDocument({ kind: 'queue', queue }, '../owner', 'https://example.test'),
  ).toThrow('Invalid locale');
  expect(() =>
    discoveryDocument({ kind: 'queue', queue }, 'en', 'https://example.test/path'),
  ).toThrow('Invalid site origin');
});

it('normalizes database and REST numeric/date encodings to identical public facts', () => {
  const rest = discoveryDocument(
    {
      kind: 'event',
      event: {
        ...event,
        starts_at: '2026-11-01T10:00:00+00:00',
        ends_at: '2026-11-01T11:00:00+00:00',
        queues: { ...queue, is_paid: true, ticket_price: 10, currency: 'EUR' },
      },
    },
    'en',
    'https://example.test',
  );
  const database = discoveryDocument(
    {
      kind: 'event',
      event: {
        ...event,
        starts_at: '2026-11-01T10:00:00.000Z',
        ends_at: '2026-11-01T11:00:00.000Z',
        queues: { ...queue, is_paid: true, ticket_price: '10.00', currency: 'EUR' },
      },
    },
    'en',
    'https://example.test',
  );
  expect(database).toEqual(rest);
});
