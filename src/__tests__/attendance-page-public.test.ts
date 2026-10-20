import {
  getPublicEvent,
  primeEventPages,
  readCachedEntity,
  type PublicEvent,
} from '@/lib/public/entities';
import { restGet } from '@/lib/public/rest';
import { defaultAttendancePage } from '@/lib/attendance-page';
jest.mock('@/lib/public/rest', () => {
  const read = jest.fn();
  return { restGet: read, restGetAll: read };
});
const get = jest.mocked(restGet);
beforeEach(() => jest.clearAllMocks());
it('attaches the published design to the event SEO payload without reading drafts or history', async () => {
  const event = { id: 'event', queue_id: 'queue' } as PublicEvent;
  get.mockResolvedValueOnce([event]).mockResolvedValueOnce([
    {
      queue_id: 'queue',
      revision: 7,
      document: defaultAttendancePage('class'),
      published_at: '2026-10-19T00:00:00Z',
    },
  ]);
  const page = await getPublicEvent('event');
  expect(page?.page).toEqual({
    revision: 7,
    document: defaultAttendancePage('class'),
    publishedAt: '2026-10-19T00:00:00Z',
  });
  expect(get.mock.calls.map(([table]) => table)).toEqual([
    'attendance_occurrences',
    'attendance_page_publications',
  ]);
});
it('fails a build read when the published layout cannot be loaded instead of silently losing the design', async () => {
  get
    .mockResolvedValueOnce([{ id: 'event', queue_id: 'queue' }])
    .mockRejectedValueOnce(new Error('Unavailable'));
  await expect(getPublicEvent('event')).rejects.toThrow('Unavailable');
});
it('keeps retired custom blocks out of a legacy publication hydration payload', async () => {
  get.mockResolvedValueOnce([{ id: 'legacy-event', queue_id: 'queue' }]).mockResolvedValueOnce([
    {
      queue_id: 'queue',
      revision: 1,
      published_at: '2026-10-19T00:00:00Z',
      document: {
        schemaVersion: 1,
        theme: { palette: 'system', spacing: 'normal' },
        blocks: [{ id: 'custom', type: 'faq', content: { question: 'Retired custom content' } }],
      },
    },
  ]);
  const event = await getPublicEvent('legacy-event');
  expect(event?.page?.document.schemaVersion).toBe(2);
  expect(JSON.stringify(event)).not.toContain('Retired custom content');
});

it('batches layout reads for a large event export while caching the matching published revision', async () => {
  const events = Array.from({ length: 201 }, (_, index) => ({
    id: `event-${index}`,
    queue_id: `queue-${index}`,
    starts_at: new Date(Date.now() + 86_400_000).toISOString(),
    ends_at: new Date(Date.now() + 90_000_000).toISOString(),
    queues: null,
  }));
  get
    .mockResolvedValueOnce(events)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([
      {
        queue_id: 'queue-200',
        revision: 9,
        document: defaultAttendancePage(),
        published_at: '2026-10-19T00:00:00Z',
      },
    ]);
  await primeEventPages();
  expect(get.mock.calls).toHaveLength(4);
  for (const [, params] of get.mock.calls.slice(1))
    expect(params?.queue_id?.split(',').length).toBeLessThanOrEqual(100);
  expect(readCachedEntity<PublicEvent>('event:event-200')?.page?.revision).toBe(9);
});
