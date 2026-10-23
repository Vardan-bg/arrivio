import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function discoveryRobots(registry, restrictions, trainingPolicy = 'inherit') {
  if (!['inherit', 'deny'].includes(trainingPolicy))
    throw new Error('Invalid DISCOVERY_TRAINING_POLICY');
  const search = registry.providers
    .flatMap((provider) => provider.agents)
    .filter((agent) => agent.roles.includes('search') || agent.roles.includes('fetch'));
  const groups = search.map((agent) => `User-agent: ${agent.token}\nAllow: /\n${restrictions}\n`);
  if (trainingPolicy === 'deny') {
    const training = registry.providers
      .flatMap((provider) => provider.agents)
      .filter((agent) => agent.roles.includes('training'));
    groups.push(
      training.map((agent) => `User-agent: ${agent.token}`).join('\n') + '\nDisallow: /\n',
    );
  }
  return groups.join('\n');
}

/** Consume the actual sitemap intersection and allowlisted facts embedded by the renderer. */
export function writeDiscoveryArtifacts(dist, entries, origin, options = {}) {
  const pages = [];
  for (const [locale, urls] of entries) {
    for (const { loc } of urls) {
      const url = new URL(loc);
      if (url.origin !== new URL(origin).origin || url.search || url.hash)
        throw new Error('Invalid discovery target');
      const relative = url.pathname.replace(/^\//, '');
      const candidates = [join(dist, relative + '.html'), join(dist, relative, 'index.html')];
      const file = candidates.find((candidate) => existsSync(candidate));
      if (!file) throw new Error('Missing exported discovery target');
      const html = readFileSync(file, 'utf8');
      const match = html.match(
        /<script\b[^>]*id="__seo_data__:discovery:[^"]+"[^>]*>([\s\S]*?)<\/script>/i,
      );
      const document = match ? JSON.parse(match[1]) : undefined;
      if (
        document &&
        (document.url !== loc || document.locale !== locale || document.eligible !== true)
      )
        throw new Error('Discovery facts disagree with canonical page');
      pages.push({
        url: loc,
        hash: createHash('sha256').update(html).digest('hex'),
        ...(document ? { document } : {}),
      });
    }
  }
  pages.sort((a, b) => a.url.localeCompare(b.url));
  const manifest = {
    schemaVersion: 1,
    publicationId: options.publicationId ?? null,
    origin,
    builtAt: new Date().toISOString(),
    locales: [...entries.keys()].sort(),
    pages,
  };
  const dir = join(dist, '.well-known');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'attndio-discovery.json'), JSON.stringify(manifest) + '\n');
  const docs = pages.filter((page) => page.document?.eligible).slice(0, 50);
  const entryLinks = pages
    .filter((page) =>
      /^\/[a-z]{2,3}(?:-[a-z0-9]+)*(?:\/browse)?$/i.test(new URL(page.url).pathname),
    )
    .map((page) => `- [${new URL(page.url).pathname}](${page.url})`);
  const clean = (value) => value.replace(/[\r\n\[\]]/g, ' ').trim();
  writeFileSync(
    join(dist, 'llms.txt'),
    `# attnd.io\n\n> Public organizations, services and dated events. Follow the linked public pages for authoritative current facts.\n\n## Discover\n\n${entryLinks.join('\n')}\n\n## Public pages\n\n${docs.map(({ document, url }) => `- [${clean(document.title)} (${document.locale})](${url})`).join('\n')}\n`,
  );
  if (options.indexNowKey) {
    if (!/^[a-zA-Z0-9-]{8,128}$/.test(options.indexNowKey)) throw new Error('Invalid INDEXNOW_KEY');
    writeFileSync(join(dist, `${options.indexNowKey}.txt`), options.indexNowKey);
  }
  return manifest;
}
