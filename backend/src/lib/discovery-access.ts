import { createHash } from 'node:crypto';
import { sql } from '../db';
import registry from '../shared/discovery-crawlers.json';
import { validateDiscoveryManifest } from './discovery-publication';

/** This is a simulation from our server, never evidence of a real provider crawl. */
export async function probeDiscoveryAccess(origin: string, fetcher: typeof fetch = fetch) {
  const [publication] =
    await sql`select id,manifest from discovery_publications where status='deployed' order by verified_at desc limit 1`;
  if (!publication) throw new Error('not_published');
  const manifest = validateDiscoveryManifest(publication.manifest, publication.id, origin);
  const targets = manifest.locales.slice(0, 3).flatMap((locale) => {
    const page =
      manifest.pages.find((page) => page.document?.locale === locale) ??
      manifest.pages.find((page) => new URL(page.url).pathname.split('/')[1] === locale);
    return page ? [page] : [];
  });
  if (!targets.length) throw new Error('empty_manifest');
  const providers = registry.providers.filter((provider) =>
    provider.agents.some((agent) => agent.roles.includes('search')),
  );
  const checks = [];
  for (let offset = 0; offset < providers.length; offset += 3) {
    checks.push(
      ...(await Promise.all(
        providers.slice(offset, offset + 3).map(async (provider) => {
          const agent = provider.agents.find((agent) => agent.roles.includes('search'))!;
          let ok = true;
          for (const target of targets) {
            try {
              const response = await fetcher(target.url, {
                redirect: 'error',
                signal: AbortSignal.timeout(8_000),
                headers: {
                  'user-agent': `attnd.io-Discovery-Probe ${agent.token}`,
                  'cache-control': 'no-cache',
                },
              });
              if (
                !response.ok ||
                createHash('sha256')
                  .update(await response.text())
                  .digest('hex') !== target.hash
              )
                ok = false;
            } catch {
              ok = false;
            }
          }
          const [row] =
            await sql`insert into discovery_channel_checks(publication_id,provider_id,access,targets) values(${publication.id},${provider.id},${ok ? 'sample_ok' : 'sample_failed'},${targets.length}) on conflict(publication_id,provider_id) do update set checked_at=now(),access=excluded.access,targets=excluded.targets returning provider_id as "providerId",access,checked_at as "checkedAt",method,targets`;
          return row;
        }),
      )),
    );
  }
  return checks;
}
