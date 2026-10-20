import {
  getPublicOrganization,
  primeOrganizationPages,
  readCachedEntity,
  primeQueuePages,
  type PublicQueue,
} from '@/lib/public/entities';
import { restGet, restGetAll } from '@/lib/public/rest';
jest.mock('@/lib/public/rest', () => ({ restGet: jest.fn(), restGetAll: jest.fn() }));
beforeEach(() => jest.clearAllMocks());
it('reads public contacts and listed active offerings together for direct links and the export', async () => {
  const org = {
    id: 'org',
    default_locale: 'en',
    organization_translations: [{ locale: 'en', name: 'Studio' }],
    queues: [],
  };
  jest.mocked(restGet).mockResolvedValueOnce([org]);
  jest.mocked(restGetAll).mockResolvedValueOnce([org]);
  expect(await getPublicOrganization('org')).toEqual(org);
  await primeOrganizationPages();
  for (const read of [jest.mocked(restGet), jest.mocked(restGetAll)])
    expect(read).toHaveBeenCalledWith(
      'organizations',
      expect.objectContaining({
        'queues.status': 'eq.active',
        'queues.visibility': 'eq.listed',
        select: expect.stringContaining('queues('),
      }),
    );
  expect(readCachedEntity('organization:org')).toEqual(org);
});
it('gives a series date links instead of copying the dated event into the series page', async () => {
  const start = new Date(Date.now() + 86_400_000).toISOString();
  const end = new Date(Date.now() + 90_000_000).toISOString();
  const queue = {
    id: 'series',
    default_locale: 'en',
    queue_translations: [{ locale: 'en', name: 'Series' }],
  };
  const event = {
    id: 'date',
    queue_id: 'series',
    starts_at: start,
    ends_at: end,
    status: 'active',
    timezone: 'UTC',
    queues: queue,
  };
  jest
    .mocked(restGetAll)
    .mockImplementation(async (table) => (table === 'queues' ? [queue] : [event]));
  jest.mocked(restGet).mockResolvedValue([]);
  await primeQueuePages();
  expect(readCachedEntity<PublicQueue>('queue:series')?.events).toEqual([
    { id: 'date', starts_at: start, ends_at: end, status: 'active', timezone: 'UTC' },
  ]);
});
