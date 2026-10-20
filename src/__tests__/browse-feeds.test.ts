import { getOrgsByCategory, getOrgActiveQueues } from '@/lib/api/browse';
import {
  primePublicDiscovery,
  readCachedDiscovery,
  type CategoryFeed,
  type OrgQueueItem,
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
  for (const method of ['select', 'eq', 'in', 'not', 'order']) query[method] = jest.fn(() => query);
  // Empty results avoid unrelated localization/ticket fetches.
  Object.assign(query, { then: (resolve: (data: unknown) => void) => resolve({ data: [] }) });
  from.mockReturnValue(query);
  await getOrgsByCategory('community', null, null, 'en');
  expect(query.in).toHaveBeenCalledWith('mode', ['booking', 'queue']);
  expect(query.eq).toHaveBeenCalledWith('visibility', 'listed');
  jest.clearAllMocks();
  await getOrgActiveQueues('org', 'community', 'en');
  expect(query.in).toHaveBeenCalledWith('mode', ['booking', 'queue']);
  expect(query.eq).toHaveBeenCalledWith('visibility', 'listed');
  expect(query.eq).toHaveBeenCalledWith('category', 'community');
});

it('prerenders event-only categories as flat events and keeps attendance out of Booking', async () => {
  const translation = (name: string) => [{ locale: 'en', name }];
  restGet.mockImplementation((table: string) =>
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
        tickets: [],
        attendance_registrations: [],
        attendance_occurrences: [
          {
            id: 'occ',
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
  await primePublicDiscovery(['en']);
  const events = readCachedDiscovery<CategoryFeed>('category:community:en');
  expect(events?.orgs).toEqual([]);
  expect(events?.events.map((e) => e.id)).toEqual(['occ']);
  const services = readCachedDiscovery<CategoryFeed>('category:healthcare:en');
  expect(services?.orgs.map((o) => o.id)).toEqual(['mixed']);
  expect(readCachedDiscovery<OrgQueueItem[]>('orgqueues:mixed:en')?.map((q) => q.id)).toEqual([
    'service',
  ]);
});
