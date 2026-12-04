import { indexableMeta, buildLocaleEntries } from '../../scripts/generate-web-seo.mjs';

describe('sitemap entity eligibility', () => {
  it('excludes every ineligible entity even when its localized HTML exists', async () => {
    const organizations = ['confirmed', 'draft', 'pending', 'rejected'].flatMap((status) =>
      [true, false].map((is_indexable) => ({
        id: `${status}-${is_indexable}`,
        status,
        is_indexable,
        updated_at: '2026-01-01',
        logo_svg: null,
      })),
    );
    const queues = organizations.flatMap((org) =>
      ['active', 'paused', 'closed'].flatMap((status) =>
        ['listed', 'unlisted'].flatMap((visibility) =>
          [true, false].map((is_indexable) => ({
            id: `${org.id}-${status}-${visibility}-${is_indexable}`,
            mode: 'booking',
            status,
            visibility,
            is_indexable,
            organizations: org,
            updated_at: '2026-01-01',
            cover_image_url: 'https://img.example/cover.jpg',
          })),
        ),
      ),
    );
    queues.push({ ...queues[0], id: 'missing-parent', organizations: null! });
    const events = queues.flatMap((queue) =>
      ['active', 'cancelled'].map((status) => ({
        id: `${queue.id}-${status}`,
        status,
        queues: { ...queue, mode: 'attendance' },
        updated_at: '2026-01-01',
      })),
    );
    events.push({ ...events[0], id: 'missing-queue', queues: null! });
    const tables: Record<string, unknown[]> = {
      static_route_indexing: [
        { route_id: 'static:/features', is_indexable: true, updated_at: '2026-01-01' },
        { route_id: 'static:/browse/org/retired', is_indexable: true, updated_at: '2026-01-01' },
      ],
      organizations,
      queues,
      attendance_occurrences: events,
      editorial_events: [],
    };
    const read = jest.fn(async (table: string) => tables[table]);
    const meta = await indexableMeta(read);
    const orgId = 'confirmed-true';
    const queueId = `${orgId}-active-listed-true`;
    const expected = [
      '/features',
      '/queue-management',
      '/appointment-booking',
      '/event-registration',
      '/pricing',
      '/solutions',
      '/solutions/healthcare',
      '/solutions/beauty',
      '/solutions/restaurants',
      '/solutions/retail',
      '/solutions/government',
      '/about',
      '/help',
      '/download',
      '/legal/',
      '/best/',
      '/best/queue-management-2027',
      '/best/appointment-booking-2027',
      '/best/event-registration-2027',
      '/best/waitwhile-alternatives-2027',
      '/best/qminder-alternatives-2027',
      `/org/${orgId}`,
      `/queues/${queueId}`,
      `/events/${queueId}-active`,
      `/events/${queueId}-cancelled`,
    ];
    expect([...meta.keys()].sort()).toEqual(expected.sort());
    expect(meta.get(`/queues/${queueId}`).images).toEqual(['https://img.example/cover.jpg']);
    const exported = new Set([
      '/features',
      '/browse/org/retired',
      ...organizations.map((o) => `/org/${o.id}`),
      ...queues.map((q) => `/queues/${q.id}`),
      ...events.map((e) => `/events/${e.id}`),
    ]);
    const entries = buildLocaleEntries(
      new Map([
        ['en', exported],
        ['es', exported],
      ]),
      meta,
      'en',
    );
    for (const locale of ['en', 'es']) {
      const urls = entries.get(locale)!;
      expect(urls).toHaveLength(5);
      expect(
        urls.every((u: { loc: string }) =>
          expected.some((path) => u.loc.endsWith(`/${locale}${path}`)),
        ),
      ).toBe(true);
    }
    const requests = read.mock.calls as unknown as [string, { select: string }][];
    expect(requests.find(([name]) => name === 'queues')![1].select).toContain(
      'organizations(status,is_indexable)',
    );
    expect(requests.find(([name]) => name === 'attendance_occurrences')![1].select).toContain(
      'status,visibility,is_indexable',
    );
  });

  it('lists a trailing-slash marketing hub in the sitemap with its canonical URL', async () => {
    const read = jest.fn(async (table: string) =>
      table === 'static_route_indexing'
        ? [{ route_id: 'static:/best/', is_indexable: true, updated_at: '2026-01-01' }]
        : [],
    );
    const meta = await indexableMeta(read);
    const entries = buildLocaleEntries(
      new Map([['en', new Set(['/best', '/best/queue-management-2027'])]]),
      meta,
      'en',
    );
    const locs: string[] = entries.get('en')!.map((url: { loc: string }) => url.loc);

    expect(locs.some((loc) => loc.endsWith('/en/best/'))).toBe(true);
    expect(locs.filter((loc) => loc.endsWith('/en/best/'))).toHaveLength(1);
  });

  it('honours a noindex /news hub flag from the admin static list', async () => {
    const read = jest.fn(async (table: string) => {
      if (table === 'static_route_indexing')
        return [{ route_id: 'static:/news/', is_indexable: false, updated_at: '2026-01-01' }];
      if (table === 'editorial_events')
        return [
          {
            id: 'article-1',
            status: 'published',
            updated_at: '2026-01-01',
            is_indexable: true,
            facts: { start: '2999-01-01' },
          },
        ];
      return [];
    });
    const meta = await indexableMeta(read);

    expect(meta.has('/news/')).toBe(false);
    expect(meta.has('/news/article-1')).toBe(true);
  });

  it('omits an empty news hub from the sitemap', async () => {
    const read = jest.fn(async (table: string) => {
      if (table === 'static_route_indexing') return [];
      if (table === 'editorial_events') return [];
      return [];
    });
    const meta = await indexableMeta(read);
    expect(meta.has('/news/')).toBe(false);
  });

  it('does not let an enabled static news row bypass an empty feed', async () => {
    const read = jest.fn(async (table: string) => {
      if (table === 'static_route_indexing')
        return [{ route_id: 'static:/news/', is_indexable: true, updated_at: '2026-01-01' }];
      if (table === 'editorial_events') return [];
      return [];
    });
    const meta = await indexableMeta(read);
    expect(meta.has('/news/')).toBe(false);
  });

  it('lists the news hub while the feed has an upcoming published event', async () => {
    const read = jest.fn(async (table: string) => {
      if (table === 'static_route_indexing') return [];
      if (table === 'editorial_events')
        return [
          {
            id: 'upcoming',
            status: 'published',
            updated_at: '2026-01-02T00:00:00Z',
            is_indexable: true,
            facts: { start: '2999-01-01' },
          },
        ];
      return [];
    });
    const meta = await indexableMeta(read);
    expect(meta.has('/news/')).toBe(true);
    expect(meta.has('/news/upcoming')).toBe(true);
  });

  it('omits a news hub whose published events are all in the past', async () => {
    const read = jest.fn(async (table: string) => {
      if (table === 'static_route_indexing') return [];
      if (table === 'editorial_events')
        return [
          {
            id: 'past',
            status: 'published',
            updated_at: '2026-01-02T00:00:00Z',
            is_indexable: true,
            facts: { start: '2000-01-01' },
          },
        ];
      return [];
    });
    const meta = await indexableMeta(read);
    expect(meta.has('/news/')).toBe(false);
    expect(meta.has('/news/past')).toBe(true);
  });
});
