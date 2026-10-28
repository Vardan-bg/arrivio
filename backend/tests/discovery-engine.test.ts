import { createHash, randomUUID } from 'node:crypto';
import { config } from '../src/config';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { sql } from '../src/db';
import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
} from './helpers';
import {
  claimDiscoveryPublication,
  completeDiscoveryPublication,
  deliverDiscoveryIndexNow,
  failDiscoveryPublication,
  validateDiscoveryManifest,
} from '../src/lib/discovery-publication';
import { probeDiscoveryAccess } from '../src/lib/discovery-access';

const ids = { userIds: [] as string[], orgIds: [] as string[], queueIds: [] as string[] };
let orgId = '',
  queueId = '',
  ownerToken = '',
  adminToken = '',
  otherToken = '',
  runId = '',
  publicationId = '';
const publicationIds: string[] = [];
beforeAll(async () => {
  const owner = await createUser(`discovery-owner-${Date.now()}@attndio.test`, { isOwner: true });
  ids.userIds.push(owner.id);
  ownerToken = owner.token;
  const other = await createUser(`discovery-other-${Date.now()}@attndio.test`);
  ids.userIds.push(other.id);
  otherToken = other.token;
  const admin = await createUser(`discovery-admin-${Date.now()}@attndio.test`);
  ids.userIds.push(admin.id);
  await sql`update profiles set is_admin=true where id=${admin.id}`;
  adminToken = admin.token;
  orgId = await createOrg(ownerToken, 'Discovery engine org');
  ids.orgIds.push(orgId);
  await sql`update organizations set status='confirmed' where id=${orgId}`;
  queueId = (await createQueue(orgId, owner.id, { mode: 'booking', name: 'Public workshop' })).id;
  ids.queueIds.push(queueId);
  await sql`update queues set visibility='listed',is_indexable=true where id=${queueId}`;
  await sql`update queue_translations set description='Practical programming workshop',city='Yerevan',address='12 Main Street' where queue_id=${queueId} and locale='en'`;
});
afterAll(async () => {
  if (publicationIds.length) {
    await sql`delete from discovery_indexnow where publication_id in ${sql(publicationIds)}`;
    await sql`update discovery_changes set publication_id=null where publication_id in ${sql(publicationIds)}`;
    await sql`delete from discovery_runs where publication_id in ${sql(publicationIds)}`;
    await sql`delete from discovery_publications where id in ${sql(publicationIds)}`;
  }
  await cleanupFixture(ids);
  await sql`delete from discovery_changes where organization_id=${orgId}`;
  await closeApp();
});

describe('platform admin reports and observations', () => {
  it('uses the same public contact fields in owner reports and publication facts', async () => {
    await sql`update organizations set contact_phone='+374 10 123456',contact_email='hello@example.test',website='https://example.test' where id=${orgId}`;
    try {
      const response = await (
        await getApp()
      ).inject({
        url: `/api/discoverability/organization/${orgId}?locale=en`,
        headers: auth(adminToken),
      });
      expect(response.statusCode).toBe(200);
      const document = response.json().document;
      expect(document.facts).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: 'phone', value: '+374 10 123456' }),
          expect.objectContaining({ key: 'email', value: 'hello@example.test' }),
          expect.objectContaining({ key: 'website', value: 'https://example.test/' }),
        ]),
      );
      const origin = new URL(document.url).origin;
      const manifest = {
        schemaVersion: 1,
        publicationId: 'contacts-test',
        origin,
        builtAt: new Date().toISOString(),
        locales: ['en'],
        pages: [{ url: document.url, hash: 'a'.repeat(64), document }],
      };
      expect(validateDiscoveryManifest(manifest, 'contacts-test', origin)).toEqual(manifest);
    } finally {
      await sql`update organizations set contact_phone=null,contact_email=null,website=null where id=${orgId}`;
    }
  });
  it('rejects the retired organization catalog as a publication or IndexNow target', () => {
    const manifest = {
      schemaVersion: 1,
      publicationId: 'alias-test',
      origin: 'https://example.test',
      builtAt: new Date().toISOString(),
      locales: ['en'],
      pages: [{ url: `https://example.test/en/browse/org/${orgId}`, hash: 'a'.repeat(64) }],
    };
    expect(() => validateDiscoveryManifest(manifest, 'alias-test', 'https://example.test')).toThrow(
      'invalid_manifest_target',
    );
    manifest.pages[0].url = `https://example.test/en/org/${orgId}`;
    expect(validateDiscoveryManifest(manifest, 'alias-test', 'https://example.test')).toEqual(
      manifest,
    );
  });
  it('accepts public editorial paths without allowing private news subroutes', () => {
    const manifest = {
      schemaVersion: 1,
      publicationId: 'editorial-test',
      origin: 'https://example.test',
      builtAt: new Date().toISOString(),
      locales: ['en'],
      pages: [
        { url: 'https://example.test/en/news', hash: 'a'.repeat(64) },
        { url: `https://example.test/en/news/${orgId}`, hash: 'b'.repeat(64) },
      ],
    };
    expect(validateDiscoveryManifest(manifest, 'editorial-test', manifest.origin)).toEqual(
      manifest,
    );
    manifest.pages[1].url += '/edit';
    expect(() => validateDiscoveryManifest(manifest, 'editorial-test', manifest.origin)).toThrow(
      'invalid_manifest_target',
    );
  });
  it('requires platform admin even for the owner and reports hosting as unconfigured', async () => {
    const app = await getApp(),
      url = `/api/discoverability/queue/${queueId}?locale=en`;
    expect((await app.inject({ url })).statusCode).toBe(401);
    expect((await app.inject({ url, headers: auth(otherToken) })).statusCode).toBe(403);
    expect((await app.inject({ url, headers: auth(ownerToken) })).statusCode).toBe(403);
    const response = await app.inject({ url, headers: auth(adminToken) });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({
      document: { eligible: true },
      publication: { state: 'not_configured' },
    });
    expect(
      response
        .json()
        .channels.every((channel: { access: string }) => channel.access === 'unverified'),
    ).toBe(true);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/internal/discoverability/claim',
          payload: {},
        })
      ).statusCode,
    ).toBe(401);
  });

  it.each(['organization', 'queue', 'event'])(
    'denies %s reports and run creation before reading data',
    async (kind) => {
      const app = await getApp();
      const id = kind === 'organization' ? orgId : queueId;
      for (const [method, suffix] of [
        ['GET', ''],
        ['POST', '/runs'],
      ] as const) {
        const url = `/api/discoverability/${kind}/${id}${suffix}`;
        expect((await app.inject({ method, url })).statusCode).toBe(401);
        for (const token of [ownerToken, otherToken]) {
          expect((await app.inject({ method, url, headers: auth(token) })).statusCode).toBe(403);
        }
      }
    },
  );

  it('freezes a query set and expected facts without inventing external metrics', async () => {
    const app = await getApp();
    const created = await app.inject({
      method: 'POST',
      url: `/api/discoverability/queue/${queueId}/runs`,
      headers: auth(adminToken),
      payload: { locale: 'en', surfaces: ['chatgpt-search'], discoveryTopic: 'computer classes' },
    });
    expect(created.statusCode, created.body).toBe(200);
    runId = created.json().run.id;
    for (const [method, url] of [
      ['GET', `/api/discoverability/runs/${runId}`],
      ['POST', `/api/discoverability/runs/${runId}/observations`],
    ] as const) {
      expect((await app.inject({ method, url })).statusCode).toBe(401);
      expect((await app.inject({ method, url, headers: auth(ownerToken) })).statusCode).toBe(403);
      expect((await app.inject({ method, url, headers: auth(otherToken) })).statusCode).toBe(403);
    }
    expect(created.json().source).toBe('unpublished-snapshot');
    expect(
      created.json().run.queries.find((query: { id: string }) => query.id === 'discovery-1').text,
    ).toContain('computer classes');
    await sql`update queue_translations set description='Changed workshop information' where queue_id=${queueId} and locale='en'`;
    const repeated = await app.inject({
      method: 'POST',
      url: `/api/discoverability/queue/${queueId}/runs`,
      headers: auth(adminToken),
      payload: {
        locale: 'en',
        surfaces: ['chatgpt-search'],
        previousRunId: runId,
        discoveryTopic: 'a different subject',
      },
    });
    expect(repeated.statusCode, repeated.body).toBe(200);
    expect(repeated.json().run.queries).toEqual(created.json().run.queries);
    expect(repeated.json().run.expected_document.facts).not.toEqual(
      created.json().run.expected_document.facts,
    );
    const result = await app.inject({
      url: `/api/discoverability/runs/${runId}`,
      headers: auth(adminToken),
    });
    expect(result.json().metrics).toMatchObject({
      citationRate: null,
      accuracy: null,
      recorded: 0,
    });
    expect(
      (await app.inject({ url: `/api/discoverability/runs/${runId}`, headers: auth(otherToken) }))
        .statusCode,
    ).toBe(403);
  });

  it('records explicit facts and failures, protects credentials and rejects duplicate observations', async () => {
    const app = await getApp(),
      url = `/api/discoverability/runs/${runId}/observations`;
    const payload = {
      queryId: 'branded-1',
      surface: 'chatgpt-search',
      observedAt: new Date().toISOString(),
      outcome: 'answer',
      answerText: 'A practical workshop in Yerevan.',
      citations: [],
      brandMentioned: true,
      assertedFacts: [{ key: 'location', value: 'Wrong place' }],
    };
    const unsafe = await app.inject({
      method: 'POST',
      url,
      headers: auth(adminToken),
      payload: { ...payload, citations: ['https://site.test/en/verify/queue/PRIVATE'] },
    });
    expect(unsafe.statusCode).toBe(400);
    const answer = await app.inject({ method: 'POST', url, headers: auth(adminToken), payload });
    expect(answer.statusCode, answer.body).toBe(200);
    expect(answer.json().metrics).toMatchObject({
      answered: 1,
      accuracy: 0,
      brandMentions: 1,
      citationRate: 0,
    });
    expect(
      (await app.inject({ method: 'POST', url, headers: auth(adminToken), payload })).statusCode,
    ).toBe(409);
    const failed = await app.inject({
      method: 'POST',
      url,
      headers: auth(adminToken),
      payload: {
        queryId: 'branded-2',
        surface: 'chatgpt-search',
        observedAt: new Date().toISOString(),
        outcome: 'unavailable',
      },
    });
    expect(failed.json().metrics).toMatchObject({ answered: 1, failed: 1, recorded: 2 });
  });
});

describe('durable publication and notification', () => {
  it('reconciles an editorial listing when its start day passes without editing the article', async () => {
    const today = Date.now();
    const tomorrow = new Date(today + 86400_000).toISOString().slice(0, 10);
    const [event] =
      await sql`insert into editorial_events(scope,country_code,facts,translations,status,verified,published_at)
      values(${config.jobScope},'GB',${sql.json({ title: 'Boundary fixture', description: '', country: 'GB', start: tomorrow, sourceUrl: 'https://example.test/fair', officialUrl: 'https://example.test/fair' })},${sql.json({ en: { title: 'Boundary fixture', sentences: ['A science fair.'] } })},'published',true,now()) returning id`;
    const [baseline] =
      await sql`insert into discovery_publications(status,verified_at,manifest) values('deployed',now(),'{}') returning id`;
    let claimed: { id: string } | null = null;
    try {
      const unrelatedOrg = randomUUID();
      expect(await claimDiscoveryPublication(true, false, unrelatedOrg)).toBeNull();
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(today + 2 * 86400_000));
      claimed = await claimDiscoveryPublication(true, false, unrelatedOrg);
      expect(claimed).not.toBeNull();
      expect(
        (await sql`select facts from editorial_events where id=${event.id}`)[0].facts.start,
      ).toBe(tomorrow);
    } finally {
      vi.useRealTimers();
      if (claimed) await sql`delete from discovery_publications where id=${claimed.id}`;
      await sql`delete from discovery_publications where id=${baseline.id}`;
      await sql`delete from editorial_events where id=${event.id}`;
      await sql`delete from discovery_changes where entity_id=${event.id}`;
    }
  });
  it('records meaningful changes but not RSVP counters, and claims only one publication', async () => {
    const [before] =
      await sql`select count(*)::int as count from discovery_changes where organization_id=${orgId}`;
    await sql`update queues set updated_at=now() where id=${queueId}`;
    const [after] =
      await sql`select count(*)::int as count from discovery_changes where organization_id=${orgId}`;
    expect(after.count).toBe(before.count);
    const publication = await claimDiscoveryPublication(false, false, orgId);
    expect(publication).toBeTruthy();
    publicationId = publication!.id;
    publicationIds.push(publicationId);
    expect(await claimDiscoveryPublication(false, false, orgId)).toBeNull();
  });

  it('verifies actual HTML, acknowledges claimed IDs only, and makes completion idempotent', async () => {
    await sql`update queue_translations set description='Updated after the build was claimed' where queue_id=${queueId} and locale='en'`;
    const html =
      '<html lang="en"><head><meta name="robots" content="index,follow"/></head><body>Public page</body></html>';
    const manifest = {
      schemaVersion: 1,
      publicationId,
      origin: 'https://example.test',
      builtAt: new Date().toISOString(),
      locales: ['en'],
      pages: [
        {
          url: `https://example.test/en/queues/${queueId}`,
          hash: createHash('sha256').update(html).digest('hex'),
        },
        {
          url: 'https://example.test/en/news',
          hash: createHash('sha256').update(html).digest('hex'),
        },
        {
          url: `https://example.test/en/news/${queueId}`,
          hash: createHash('sha256').update(html).digest('hex'),
        },
      ],
    };
    const fetcher = vi.fn(
      async (url: unknown) =>
        new Response(String(url).endsWith('.json') ? JSON.stringify(manifest) : html, {
          status: 200,
        }),
    );
    await completeDiscoveryPublication(
      publicationId,
      'https://example.test',
      fetcher as typeof fetch,
    );
    const [pending] =
      await sql`select count(*)::int as count from discovery_changes where organization_id=${orgId} and processed_at is null`;
    expect(pending.count).toBeGreaterThan(0);
    const calls = fetcher.mock.calls.length;
    await completeDiscoveryPublication(
      publicationId,
      'https://example.test',
      fetcher as typeof fetch,
    );
    expect(fetcher).toHaveBeenCalledTimes(calls);
    expect(
      await sql`select id from discovery_indexnow where publication_id=${publicationId}`,
    ).toHaveLength(3);
  });

  it('backs off notification failures and does not equate acceptance with indexing', async () => {
    const failed = await deliverDiscoveryIndexNow(
      'https://example.test',
      'test-key-123',
      vi.fn(async () => new Response('wrong-key', { status: 200 })) as typeof fetch,
      publicationId,
    );
    expect(failed).toMatchObject({ status: 'retry_scheduled', sent: 0 });
    const [row] =
      await sql`select next_attempt_at,sent_at from discovery_indexnow where publication_id=${publicationId}`;
    expect(row.sent_at).toBeNull();
    expect(new Date(row.next_attempt_at).getTime()).toBeGreaterThan(Date.now());
    await sql`update discovery_indexnow set next_attempt_at=now() where publication_id=${publicationId}`;
    const fetcher = vi.fn(
      async (url: unknown) =>
        new Response(String(url).endsWith('.txt') ? 'test-key-123' : '', {
          status: String(url).endsWith('.txt') ? 200 : 202,
        }),
    );
    expect(
      await deliverDiscoveryIndexNow(
        'https://example.test',
        'test-key-123',
        fetcher as typeof fetch,
        publicationId,
      ),
    ).toMatchObject({ status: 'accepted', sent: 3 });
  });

  it('rejects a stale sidecar and returns changes for retry after worker failure', async () => {
    const publication = await claimDiscoveryPublication(false, false, orgId);
    expect(publication).toBeTruthy();
    publicationIds.push(publication!.id);
    await expect(
      completeDiscoveryPublication(
        publication!.id,
        'https://example.test',
        vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                schemaVersion: 1,
                publicationId: 'stale',
                origin: 'https://example.test',
                pages: [],
                locales: ['en'],
              }),
            ),
        ) as typeof fetch,
      ),
    ).rejects.toThrow('invalid_manifest');
    await failDiscoveryPublication(publication!.id);
    const [row] = await sql`select status from discovery_publications where id=${publication!.id}`;
    expect(row.status).toBe('failed');
    const [pending] =
      await sql`select count(*)::int as count from discovery_changes where organization_id=${orgId} and processed_at is null and publication_id is null`;
    expect(pending.count).toBeGreaterThan(0);
  });

  it('reverifies a restored deployment and labels crawler probes as simulated', async () => {
    const html = '<!doctype html><h1>Restored public page</h1>';
    const manifestFor = (id: string, body: string) => ({
      schemaVersion: 1,
      publicationId: id,
      origin: 'https://example.test',
      builtAt: new Date().toISOString(),
      locales: ['en'],
      pages: [
        {
          url: `https://example.test/en/queues/${queueId}`,
          hash: createHash('sha256').update(body).digest('hex'),
        },
      ],
    });
    const fetcherFor = (id: string, body: string) =>
      vi.fn(
        async (url: unknown) =>
          new Response(
            String(url).endsWith('.json') ? JSON.stringify(manifestFor(id, body)) : body,
            { status: 200 },
          ),
      ) as typeof fetch;
    const first = await claimDiscoveryPublication(false, true, orgId);
    publicationIds.push(first!.id);
    await completeDiscoveryPublication(
      first!.id,
      'https://example.test',
      fetcherFor(first!.id, html),
    );
    const second = await claimDiscoveryPublication(false, true, orgId);
    publicationIds.push(second!.id);
    await expect(
      completeDiscoveryPublication(
        first!.id,
        'https://example.test',
        fetcherFor(first!.id, html),
        'rollback',
      ),
    ).rejects.toThrow('publication_in_progress');
    await completeDiscoveryPublication(
      second!.id,
      'https://example.test',
      fetcherFor(second!.id, '<h1>New version</h1>'),
    );
    const systemBefore = await sql`select id from discovery_changes where kind='system'`;
    await completeDiscoveryPublication(
      first!.id,
      'https://example.test',
      fetcherFor(first!.id, html),
      'rollback',
    );
    const [current] =
      await sql`select id,last_action from discovery_publications where status='deployed' order by verified_at desc limit 1`;
    expect(current).toMatchObject({ id: first!.id, last_action: 'rollback' });
    const systemAfter = await sql`select id from discovery_changes where kind='system'`;
    const added = systemAfter.filter((row) => !systemBefore.some((before) => before.id === row.id));
    expect(added).toHaveLength(1);
    await sql`delete from discovery_changes where id=${added[0].id}`;

    const fetcher = vi.fn(
      async (_url: unknown, options?: RequestInit) =>
        new Response(html, {
          status: String((options?.headers as Record<string, string>)?.['user-agent']).includes(
            'Perplexity',
          )
            ? 403
            : 200,
        }),
    );
    const checks = await probeDiscoveryAccess('https://example.test', fetcher as typeof fetch);
    expect(checks.some((check) => check.access === 'sample_failed')).toBe(true);
    expect(checks.some((check) => check.access === 'sample_ok')).toBe(true);
    expect(checks.every((check) => check.method === 'simulated-user-agent')).toBe(true);
    expect(
      fetcher.mock.calls.every(([, options]) =>
        String((options?.headers as Record<string, string>)?.['user-agent']).startsWith(
          'attnd.io-Discovery-Probe ',
        ),
      ),
    ).toBe(true);
    expect(() =>
      validateDiscoveryManifest(
        {
          ...manifestFor(first!.id, html),
          pages: [
            {
              ...manifestFor(first!.id, html).pages[0],
              url: 'https://example.test/en/verify/queue/private',
            },
          ],
        },
        first!.id,
        'https://example.test',
      ),
    ).toThrow('invalid_manifest_target');
    expect(() =>
      validateDiscoveryManifest(
        {
          ...manifestFor(first!.id, html),
          pages: [
            {
              ...manifestFor(first!.id, html).pages[0],
              url: `https://user:private@example.test/en/queues/${queueId}`,
            },
          ],
        },
        first!.id,
        'https://example.test',
      ),
    ).toThrow('invalid_manifest_target');

    const app = await getApp();
    expect(
      (
        await app.inject({
          url: '/api/admin/discoverability',
          headers: auth(ownerToken),
        })
      ).statusCode,
    ).toBe(403);

    const before = await app.inject({
      url: '/api/admin/discoverability',
      headers: auth(adminToken),
    });
    expect(before.statusCode).toBe(200);
    expect(before.json().checks.length).toBeGreaterThan(0);
    const third = await claimDiscoveryPublication(false, true, orgId);
    publicationIds.push(third!.id);
    await completeDiscoveryPublication(
      third!.id,
      'https://example.test',
      fetcherFor(third!.id, html),
    );
    const after = await app.inject({
      url: '/api/admin/discoverability',
      headers: auth(adminToken),
    });
    expect(after.json().checks).toEqual([]);
  });
});
