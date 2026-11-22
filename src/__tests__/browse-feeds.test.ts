import { getOrgsByCategory, getOrgActiveQueues, getDiscoverServices } from '@/lib/api/browse';
import {
  primePublicDiscovery,
  readCachedDiscovery,
  type CategoryFeed,
  type OrgQueueItem,
  type HomeFeed,
} from '@/lib/public/discovery';

jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn() } }));
jest.mock('@/lib/public/rest', () => {
  const read = jest.fn();
  return { restGet: read, restGetAll: read };
});
const from = jest.requireMock('@/lib/supabase').supabase.from as jest.Mock;
const restGet = jest.requireMock('@/lib/public/rest').restGet as jest.Mock;

it('limits Booking organizations and their queue lists to listed service queues', async () => {
  const query: Record<string, jest.Mock> = {};
  for (const method of ['select', 'eq', 'in', 'not', 'order', 'limit'])
    query[method] = jest.fn(() => query);
  // Empty results avoid unrelated localization/ticket fetches.
  Object.assign(query, { then: (resolve: (data: unknown) => void) => resolve({ data: [] }) });
  from.mockReturnValue(query);
  await getOrgsByCategory('community', null, null, 'en');
  expect(query.in).toHaveBeenCalledWith('mode', ['booking', 'queue']);
  expect(query.eq).toHaveBeenCalledWith('visibility', 'listed');
  await getOrgsByCategory('community', null, null, 'en', 'am');
  expect(query.eq).toHaveBeenCalledWith('country_code', 'AM');
  await getDiscoverServices(null, null, 10, 'en', 'gb');
  expect(query.eq).toHaveBeenCalledWith('country_code', 'GB');
  jest.clearAllMocks();
  await getOrgActiveQueues('org', 'community', 'en');
  expect(query.in).toHaveBeenCalledWith('mode', ['booking', 'queue']);
  expect(query.eq).toHaveBeenCalledWith('visibility', 'listed');
  expect(query.eq).toHaveBeenCalledWith('category', 'community');
});

it('propagates a resolved PostgREST service error so exported cards can be retained', async () => {
  const query: Record<string, jest.Mock> = {};
  for (const method of ['select', 'eq', 'in', 'not', 'order', 'limit'])
    query[method] = jest.fn(() => query);
  Object.assign(query, {
    then: (resolve: (data: unknown) => void) =>
      resolve({
        data: null,
        error: { message: 'PostgREST unavailable' },
      }),
  });
  from.mockReturnValue(query);
  await expect(getDiscoverServices(null, null, 10, 'en')).rejects.toThrow('PostgREST unavailable');
});

it('prerenders event-only categories as flat events and keeps attendance out of Booking', async () => {
  const translation = (name: string) => [
    { locale: 'en', name },
    { locale: 'es', name: 'ES ' + name },
  ];
  restGet.mockImplementation((table: string, query: { order?: string }) =>
    Promise.resolve(
      {
        queues_with_content: [
          {
            id: 'service',
            category: 'healthcare',
            mode: 'booking',
            organization_id: 'mixed',
            default_locale: 'en',
            translations: translation('Clinic'),
          },
          {
            id: 'event',
            category: 'community',
            mode: 'attendance',
            organization_id: 'mixed',
            default_locale: 'en',
            translations: translation('Concert'),
          },
        ],
        organizations_with_content: [
          { id: 'mixed', default_locale: 'en', translations: translation('Center') },
        ],
        editorial_events: [
          {
            id: 'editorial',
            country_code: 'US',
            facts: {
              title: 'Fair',
              description: '',
              country: 'US',
              start: '2099-06-01',
              sourceUrl: 'https://example.org/fair',
              officialUrl: 'https://example.org/fair',
            },
            category: 'festival',
            topic: 'science',
            status: 'published',
            published_at: '2026-10-30T12:00:00Z',
            updated_at: '2026-10-30T12:00:00Z',
            translations: {
              en: { title: 'My fair', sentences: ['I am curious about this fair.'] },
              es: { title: 'Mi feria', sentences: ['Me interesa esta feria.'] },
            },
          },
        ],
        tickets: [],
        attendance_registrations: [],
        attendance_occurrences:
          query.order === 'going_count.desc,starts_at.asc'
            ? [
                {
                  id: 'popular',
                  queue_id: 'event',
                  going_count: 100,
                  starts_at: '2099-12-01T10:00:00Z',
                  ends_at: '2099-12-01T12:00:00Z',
                  queues_with_content: {
                    category: 'community',
                    default_locale: 'en',
                    translations: translation('Popular concert'),
                  },
                },
              ]
            : [
                {
                  id: 'occ',
                  going_count: 2,
                  queue_id: 'event',
                  starts_at: '2099-01-01T10:00:00Z',
                  ends_at: '2099-01-01T12:00:00Z',
                  queues_with_content: {
                    category: 'community',
                    default_locale: 'en',
                    translations: translation('Concert'),
                  },
                },
              ],
      }[table] ?? [],
    ),
  );
  await primePublicDiscovery(['en', 'es']);
  const events = readCachedDiscovery<CategoryFeed>('category:community:en');
  expect(events?.orgs).toEqual([]);
  expect(events?.events.map((e) => e.id)).toEqual(['occ', 'editorial', 'popular']);
  expect(events?.events[1]).toMatchObject({
    editorialId: 'editorial',
    queueId: null,
    dateOnly: true,
  });
  expect(readCachedDiscovery<CategoryFeed>('category:community:es')?.events[1].queueName).toBe(
    'Mi feria',
  );
  expect(readCachedDiscovery<HomeFeed>('home:en')?.popular.map((e) => e.id)).toEqual([
    'popular',
    'occ',
    'editorial',
  ]);
  expect(readCachedDiscovery<HomeFeed>('home:es')?.popular[0].queueName).toBe('ES Popular concert');
  expect(restGet.mock.calls.some(([table]) => table === 'attendance_registrations')).toBe(false);
  const services = readCachedDiscovery<CategoryFeed>('category:healthcare:en');
  expect(services?.orgs.map((o) => o.id)).toEqual(['mixed']);
  expect(readCachedDiscovery<OrgQueueItem[]>('orgqueues:mixed:en')?.map((q) => q.id)).toEqual([
    'service',
  ]);
});
