import { createHash } from 'node:crypto';
import { sql } from '../db';
import type { DiscoveryDocument } from '../shared/discoverability';

export type DiscoveryManifest = {
  schemaVersion: 1;
  publicationId: string;
  origin: string;
  builtAt: string;
  locales: string[];
  pages: { url: string; hash: string; document?: DiscoveryDocument }[];
};
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export function publicDiscoveryPath(path: string): boolean {
  const locale = '[a-z]{2,3}(?:-[a-z0-9]{2,8})*';
  const id = '[0-9a-f-]{36}';
  return new RegExp(
    `^/${locale}(?:/(?:org|queues|events)/${id}|/news(?:/${id})?|/browse(?:/[a-z-]+)?|/features(?:/[a-z-]+)?)?$`,
    'i',
  ).test(path);
}

export function validateDiscoveryManifest(
  value: unknown,
  publicationId: string,
  origin: string,
): DiscoveryManifest {
  const data = value as DiscoveryManifest;
  if (
    !data ||
    data.schemaVersion !== 1 ||
    data.publicationId !== publicationId ||
    data.origin !== origin ||
    !Array.isArray(data.pages) ||
    data.pages.length > 20_000 ||
    !Array.isArray(data.locales)
  )
    throw new Error('invalid_manifest');
  const urls = new Set<string>();
  for (const page of data.pages) {
    const url = new URL(page.url);
    if (
      url.origin !== origin ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !publicDiscoveryPath(url.pathname) ||
      urls.has(page.url) ||
      !/^[a-f0-9]{64}$/.test(page.hash)
    )
      throw new Error('invalid_manifest_target');
    urls.add(page.url);
    const document = page.document;
    if (!document) continue;
    if (
      !UUID.test(document.id) ||
      document.schemaVersion !== 1 ||
      document.url !== page.url ||
      document.eligible !== true ||
      !['organization', 'queue', 'event'].includes(document.kind) ||
      !Array.isArray(document.facts) ||
      document.facts.length > 20
    )
      throw new Error('invalid_manifest_facts');
    const allowed = [
      'schemaVersion',
      'kind',
      'id',
      'locale',
      'sourceLocale',
      'entityId',
      'url',
      'title',
      'facts',
      'links',
      'issues',
      'eligible',
    ];
    if (Object.keys(document).some((key) => !allowed.includes(key)))
      throw new Error('invalid_manifest_facts');
    for (const fact of document.facts)
      if (
        ![
          'description',
          'location',
          'organizer',
          'startsAt',
          'endsAt',
          'timezone',
          'price',
          'status',
          'phone',
          'email',
          'website',
        ].includes(fact.key) ||
        typeof fact.value !== 'string' ||
        fact.value.length > 20_000 ||
        Object.keys(fact).some((key) => !['key', 'value', 'source', 'sourceLocale'].includes(key))
      )
        throw new Error('invalid_manifest_facts');
  }
  return data;
}

/** Claim concrete IDs, not a sequence watermark: late commits cannot be acknowledged accidentally. */
export async function claimDiscoveryPublication(
  reconcile = false,
  force = false,
  organizationId: string | null = null,
) {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('arrivio:discovery:publish'))`;
    const expired =
      await tx`update discovery_publications set status='failed',error_code='lease_expired' where status='building' and created_at < now()-interval '30 minutes' returning id`;
    for (const row of expired)
      await tx`update discovery_changes set publication_id=null where publication_id=${row.id} and processed_at is null`;
    if ((await tx`select id from discovery_publications where status='building'`).length)
      return null;
    const changes =
      await tx`select id from discovery_changes where processed_at is null and publication_id is null and (${organizationId}::uuid is null or organization_id=${organizationId}) order by priority desc,created_at limit 5000 for update skip locked`;
    const [last] =
      await tx`select created_at from discovery_publications where status='deployed' order by created_at desc limit 1`;
    // Editorial upcoming lists expire by UTC day, without changing the stored article.
    const [boundary] =
      last && reconcile
        ? await tx`select exists(
      select 1 from attendance_occurrences e join queues q on q.id=e.queue_id join organizations o on o.id=q.organization_id
      where q.status='active' and q.visibility='listed' and q.is_indexable and o.status='confirmed' and o.is_indexable and (
        (e.ends_at > ${last.created_at} and e.ends_at<=now()) or
        (e.starts_at > ${last.created_at}::timestamptz+interval '180 days' and e.starts_at<=now()+interval '180 days') or
        (e.ends_at+interval '90 days' > ${last.created_at} and e.ends_at+interval '90 days'<=now()) or
        (e.status='cancelled' and greatest(e.ends_at,e.cancelled_at)+interval '90 days'>${last.created_at} and greatest(e.ends_at,e.cancelled_at)+interval '90 days'<=now())
      )) or exists (
        select 1 from editorial_events e where e.status='published' and e.merged_into is null
        and left(e.facts->>'start',10)>=((${last.created_at}::timestamptz at time zone 'UTC')::date)::text
        and left(e.facts->>'start',10)<${new Date().toISOString().slice(0,10)}
      ) as needed`
        : [{ needed: !last }];
    const shouldReconcile = force || (reconcile && boundary?.needed);
    if (!changes.length && !shouldReconcile) return null;
    const [publication] =
      await tx`insert into discovery_publications(status) values('building') returning id,created_at`;
    if (changes.length)
      await tx`update discovery_changes set publication_id=${publication.id} where id in ${tx(changes.map((row) => row.id))}`;
    return {
      id: publication.id as string,
      changes: changes.length,
      createdAt: publication.created_at,
    };
  });
}

export async function failDiscoveryPublication(id: string) {
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('arrivio:discovery:publish'))`;
    const rows =
      await tx`update discovery_publications set status='failed',error_code='worker_failed' where id=${id} and status='building' returning id`;
    if (rows.length)
      await tx`update discovery_changes set publication_id=null where publication_id=${id} and processed_at is null`;
  });
}

export async function completeDiscoveryPublication(
  id: string,
  origin: string,
  fetcher: typeof fetch = fetch,
  action: 'publish' | 'rollback' = 'publish',
) {
  const [existing] = await sql`select status from discovery_publications where id=${id}`;
  if (existing?.status === 'deployed' && action === 'publish')
    return { id, status: 'deployed' as const };
  if (
    existing?.status !== 'building' &&
    !(action === 'rollback' && existing?.status === 'deployed')
  )
    throw new Error('publication_not_building');
  const response = await fetcher(`${origin}/.well-known/attndio-discovery.json`, {
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
    headers: { 'cache-control': 'no-cache' },
  });
  if (!response.ok || Number(response.headers.get('content-length') ?? 0) > 25 * 1024 * 1024)
    throw new Error('manifest_unavailable');
  const raw = await response.text();
  if (Buffer.byteLength(raw, 'utf8') > 25 * 1024 * 1024) throw new Error('manifest_too_large');
  const manifest = validateDiscoveryManifest(JSON.parse(raw), id, origin);
  if (!manifest.pages.length) throw new Error('empty_manifest');
  // A sidecar alone is insufficient: check actual HTML hashes on a bounded sample.
  const sample = [
    ...manifest.pages.slice(0, 3),
    ...manifest.pages.filter((page) => page.document).slice(-3),
  ];
  for (const page of sample) {
    const html = await fetcher(page.url, {
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: { 'cache-control': 'no-cache' },
    });
    if (
      !html.ok ||
      createHash('sha256')
        .update(await html.text())
        .digest('hex') !== page.hash
    )
      throw new Error('html_verification_failed');
  }
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('arrivio:discovery:publish'))`;
    const [active] = await tx`select status from discovery_publications where id=${id} for update`;
    if (active?.status === 'deployed' && action === 'publish') return;
    if (
      action === 'rollback' &&
      (await tx`select id from discovery_publications where status='building'`).length
    )
      throw new Error('publication_in_progress');
    if (active?.status !== 'building' && !(action === 'rollback' && active?.status === 'deployed'))
      throw new Error('publication_not_building');
    const [previous] =
      await tx`select id,manifest from discovery_publications where status='deployed' order by verified_at desc limit 1`;
    const oldPages = new Map<string, string>(
      (previous?.manifest?.pages ?? [])
        .filter((page: { url: string }) => new URL(page.url).origin === origin)
        .map((page: { url: string; hash: string }) => [page.url, page.hash]),
    );
    const current = new Set(manifest.pages.map((page) => page.url));
    const changed = manifest.pages
      .filter((page) => oldPages.get(page.url) !== page.hash)
      .map((page) => page.url);
    changed.push(...[...oldPages.keys()].filter((url) => !current.has(url)));
    await tx`update discovery_publications set status='deployed',verified_at=now(),last_action=${action},manifest=${tx.json(manifest)},manifest_hash=${createHash('sha256').update(raw).digest('hex')} where id=${id}`;
    await tx`update discovery_changes set processed_at=now() where publication_id=${id}`;
    for (const url of changed) {
      if (action === 'rollback')
        await tx`insert into discovery_indexnow(publication_id,url) values(${id},${url}) on conflict(publication_id,url) do update set sent_at=null,next_attempt_at=now(),last_error=null`;
      else
        await tx`insert into discovery_indexnow(publication_id,url) values(${id},${url}) on conflict do nothing`;
    }
    if (action === 'rollback' && previous?.id !== id)
      await tx`insert into discovery_changes(kind,priority) values('system',true)`;
  });
  return { id, status: 'deployed' as const };
}

/** The key is a proof file, never a client API credential. Retries survive process restarts. */
export async function deliverDiscoveryIndexNow(
  origin: string,
  key: string,
  fetcher: typeof fetch = fetch,
  publicationId: string | null = null,
) {
  if (!/^[A-Za-z0-9-]{8,128}$/.test(key)) return { status: 'not_configured', sent: 0 };
  return sql.begin(async (tx) => {
    const rows =
      await tx`select n.id,n.url from discovery_indexnow n join discovery_publications p on p.id=n.publication_id where n.sent_at is null and n.next_attempt_at<=now() and p.status='deployed' and (${publicationId}::uuid is null or n.publication_id=${publicationId}) order by n.next_attempt_at limit 500 for update of n skip locked`;
    if (!rows.length) return { status: 'idle', sent: 0 };
    const urls = [...new Set(rows.map((row) => row.url as string))];
    if (
      urls.some(
        (url) => new URL(url).origin !== origin || !publicDiscoveryPath(new URL(url).pathname),
      )
    )
      throw new Error('invalid_indexnow_target');
    let accepted = false;
    try {
      const proof = await fetcher(`${origin}/${key}.txt`, {
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
      if (proof.ok && (await proof.text()).trim() === key) {
        const response = await fetcher('https://api.indexnow.org/indexnow', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal: AbortSignal.timeout(15_000),
          body: JSON.stringify({
            host: new URL(origin).host,
            key,
            keyLocation: `${origin}/${key}.txt`,
            urlList: urls,
          }),
        });
        accepted = response.status === 200 || response.status === 202;
      }
    } catch {
      /* Retry with a generic error; provider bodies may contain query values. */
    }
    const ids = rows.map((row) => row.id);
    if (accepted)
      await tx`update discovery_indexnow set sent_at=now(),attempts=attempts+1,last_error=null where id in ${tx(ids)}`;
    else
      await tx`update discovery_indexnow set attempts=attempts+1,last_error='delivery_failed',next_attempt_at=now()+least(interval '24 hours',interval '5 minutes'*power(2,least(attempts,8))) where id in ${tx(ids)}`;
    return { status: accepted ? 'accepted' : 'retry_scheduled', sent: accepted ? urls.length : 0 };
  });
}
