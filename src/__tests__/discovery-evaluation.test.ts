import {
  citationUrl,
  compareDiscoveryFacts,
  discoveryQueries,
  discoveryMetrics,
} from '../../backend/src/shared/discovery-evaluation';
import type { DiscoveryDocument } from '@/lib/discoverability';

const document: DiscoveryDocument = {
  schemaVersion: 1,
  kind: 'event',
  id: 'event',
  locale: 'en',
  sourceLocale: 'en',
  entityId: 'https://example.test/events/event#entity',
  url: 'https://example.test/en/events/event',
  title: 'Workshop',
  facts: [
    { key: 'description', value: 'Programming workshop', source: 'organizer', sourceLocale: 'en' },
    { key: 'location', value: 'Yerevan', source: 'organizer', sourceLocale: 'en' },
    { key: 'startsAt', value: '2026-11-01T10:00:00Z', source: 'organizer', sourceLocale: null },
  ],
  links: [],
  issues: [],
  eligible: true,
};

it('keeps branded, discovery and known-URL extraction scenarios separate', () => {
  const queries = discoveryQueries(document);
  expect(queries).toHaveLength(24);
  expect(new Set(queries.map((query) => query.id)).size).toBe(24);
  expect(
    queries
      .filter((query) => query.group === 'discovery')
      .every((query) => !query.text.includes('https:')),
  ).toBe(true);
  expect(
    queries
      .filter((query) => query.group === 'extraction')
      .every((query) => query.text.includes(document.url)),
  ).toBe(true);
});

it('reports missing data as unknown, and retains failed attempts in coverage', () => {
  expect(discoveryMetrics([], 24, 'https://example.test')).toMatchObject({
    recorded: 0,
    pending: 24,
    citationRate: null,
    accuracy: null,
    shareOfCitation: null,
  });
  const metrics = discoveryMetrics(
    [
      {
        surface: 'chatgpt-search',
        outcome: 'answer',
        brandMentioned: true,
        citations: ['https://example.test/en/events/event', 'https://reference.test/page'],
        factChecks: [{ key: 'location', expected: 'Yerevan', observed: 'Wrong', correct: false }],
      },
      {
        surface: 'chatgpt-search',
        outcome: 'unavailable',
        brandMentioned: null,
        citations: [],
        factChecks: [],
      },
    ],
    24,
    'https://example.test',
    ['reference.test'],
  );
  expect(metrics).toMatchObject({
    recorded: 2,
    answered: 1,
    failed: 1,
    pending: 22,
    citationRate: 1,
    shareOfCitation: 0.5,
    accuracy: 0,
  });
});

it('binds templates to each current entity and accepts an explicit discovery topic', () => {
  const other = {
    ...document,
    title: 'Ceramic studio',
    url: 'https://example.test/en/events/second',
    facts: document.facts.map((fact) =>
      fact.key === 'location' ? { ...fact, value: 'Madrid' } : fact,
    ),
  };
  const first = discoveryQueries(document);
  const second = discoveryQueries(other, 'pottery classes');
  expect(second.find((query) => query.id === 'branded-1')?.text).toContain('Ceramic studio');
  expect(second.find((query) => query.id === 'discovery-1')?.text).toBe(
    'Find options for pottery classes in Madrid.',
  );
  expect(second.filter((query) => query.group === 'extraction')[0].text).toContain(other.url);
  expect(first.find((query) => query.id === 'discovery-1')?.text).toContain('Yerevan');
  expect(first).not.toEqual(second);
  expect(
    discoveryQueries({ ...other, facts: [] }, 'pottery classes')
      .filter((query) => query.group === 'discovery')
      .every((query) => !query.text.includes(' near ') && !query.text.includes(' on ')),
  ).toBe(true);
});

it('distinguishes citations of this entity from other pages on the same site', () => {
  const metrics = discoveryMetrics(
    [
      {
        surface: 'chatgpt-search',
        outcome: 'answer',
        brandMentioned: null,
        factChecks: [],
        citations: ['https://example.test/en/events/different'],
      },
    ],
    1,
    'https://example.test',
    [],
    document.url,
  );
  expect(metrics).toMatchObject({
    citationRate: 0,
    siteCitationRate: 1,
    brandMentions: null,
    brandMentionChecks: 0,
    accuracy: null,
  });
});

it('normalizes attribution URLs without retaining credentials or action links', () => {
  expect(citationUrl('https://example.test/en/events/event?utm_source=chatgpt.com')).toBe(
    'https://example.test/en/events/event',
  );
  expect(citationUrl('https://example.test/en/events/event?manageToken=private')).toBeNull();
  expect(citationUrl('https://example.test/en/verify/queue/PRIVATE')).toBeNull();
});

it('checks explicit facts against the frozen document and rejects unknown assertions', () => {
  expect(
    compareDiscoveryFacts(document, [
      { key: 'location', value: '  Yerevan ' },
      { key: 'startsAt', value: '2026-11-01T14:00:00+04:00' },
    ]).every((check) => check.correct),
  ).toBe(true);
  expect(() => compareDiscoveryFacts(document, [{ key: 'capacity', value: '50' }])).toThrow(
    'Unknown fact',
  );
});
