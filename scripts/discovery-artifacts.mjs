import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const markdownText = (value) =>
  String(value)
    .replace(/\s+/g, ' ')
    .replace(/[\\\[\]*_`<>]/g, '\\$&')
    .trim();
const decodeHtml = (value) =>
  value.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt);/gi, (entity, code) => {
    if (code.startsWith('#')) {
      const number =
        code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return number >= 0 && number <= 0x10ffff ? String.fromCodePoint(number) : entity;
    }
    return { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' }[code.toLowerCase()] ?? entity;
  });

function pageSummary(html, url) {
  const meta = html
    .match(/<meta\b[^>]*>/gi)
    ?.find((tag) => /\bname=["']description["']/i.test(tag));
  return {
    title: decodeHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? new URL(url).pathname),
    description: decodeHtml(meta?.match(/\bcontent=(["'])(.*?)\1/i)?.[2] ?? ''),
  };
}

/**
 * Product summary for AI crawlers. Keep this short and factual: it is the
 * first thing an answer engine reads, and it should still be true after a
 * pricing or positioning change. Update it with the landing pages when the
 * free plan or main use cases change.
 */
export const PRODUCT_LLMS_SUMMARY =
  'attnd.io is a free-to-start queue management, appointment booking and event registration app for local services. Customers join a live queue by link or QR code and follow their place; organizers manage the line, bookings and event check-in from a phone or laptop, without a terminal, printer or extra hardware. The Free plan includes 1 active queue, basic booking, manual verification and CSV guest import. Premium adds unlimited queues, QR auto check-in, analytics, team and operator tools, webhooks, embeds and priority support; Personal adds booking reminders and freed-slot alerts.';

const PRODUCT_PATHS = [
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
  '/features/owner',
  '/how-it-works',
  '/best/',
];

const PUBLIC_FACT_LABELS = {
  description: 'Description',
  location: 'Location',
  organizer: 'Organizer',
  startsAt: 'Starts at',
  endsAt: 'Ends at',
  timezone: 'Time zone',
  price: 'Registration fee',
  status: 'Status',
  phone: 'Phone',
  email: 'Email',
  website: 'Website',
  author: 'Author',
  publishedAt: 'Published',
  modifiedAt: 'Updated',
  sourceUrl: 'Source',
  officialUrl: 'Official website',
  highlights: 'Highlights',
};

function documentMarkdown(document) {
  const notice =
    document.kind === 'editorial'
      ? 'Independent editorial introduction. Confirm event details with the linked original source. This article does not create an attnd.io registration.'
      : 'Read the canonical page for current details and availability. This public snapshot is not a booking confirmation.';
  return `# ${markdownText(document.title)}\n\nCanonical page: ${document.url}\n\nLanguage: ${markdownText(document.locale)}. Source language: ${markdownText(document.sourceLocale)}.\n\n${document.facts.map(({ key, value }) => `- **${PUBLIC_FACT_LABELS[key]}:** ${markdownText(value)}`).join('\n')}\n\n${notice}\n`;
}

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
  const summaries = new Map();
  const publicDocuments = new Map();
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
      summaries.set(loc, pageSummary(html, loc));
      const match = html.match(
        /<script\b[^>]*id="__seo_data__:discovery:[^"]+"[^>]*>([\s\S]*?)<\/script>/i,
      );
      const document = match ? JSON.parse(match[1]) : undefined;
      const markdownMatch = html.match(
        /<script\b[^>]*id="__seo_data__:markdown:[^"]+"[^>]*>([\s\S]*?)<\/script>/i,
      );
      const publicDocument = markdownMatch ? JSON.parse(markdownMatch[1]) : document;
      if (document && markdownMatch) throw new Error('Ambiguous public document');
      if (
        publicDocument &&
        (publicDocument.schemaVersion !== 1 ||
          publicDocument.url !== loc ||
          publicDocument.locale !== locale ||
          publicDocument.eligible !== true ||
          typeof publicDocument.title !== 'string' ||
          !publicDocument.title.trim() ||
          typeof publicDocument.sourceLocale !== 'string' ||
          !publicDocument.sourceLocale.trim() ||
          !['organization', 'queue', 'event', 'editorial'].includes(publicDocument.kind) ||
          !Array.isArray(publicDocument.facts) ||
          publicDocument.facts.some(
            (fact) =>
              !Object.hasOwn(PUBLIC_FACT_LABELS, fact.key) || typeof fact.value !== 'string',
          ))
      )
        throw new Error('Discovery facts disagree with canonical page');
      // An empty profile is not an informative AI document. Missing prose alone
      // is fine when the organization supplies useful location/contact facts.
      const useful =
        publicDocument?.kind !== 'organization' ||
        publicDocument.facts.some(
          (fact) =>
            ['description', 'location', 'phone', 'email', 'website'].includes(fact.key) &&
            fact.value.trim(),
        );
      if (publicDocument?.eligible && useful) {
        publicDocuments.set(loc, publicDocument);
        const markdownPath = join(dist, relative + '.md');
        mkdirSync(dirname(markdownPath), { recursive: true });
        writeFileSync(markdownPath, documentMarkdown(publicDocument));
      }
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
  const primaryLocale = entries.has('en') ? 'en' : manifest.locales[0];
  const docs = pages
    .filter((page) => publicDocuments.get(page.url)?.locale === primaryLocale)
    .map((page) => ({ ...page, document: publicDocuments.get(page.url) }));
  const link = (page, markdown = false) => {
    const summary = summaries.get(page.url);
    const description =
      summary.description || page.document?.facts.find((fact) => fact.key === 'description')?.value;
    return `- [${markdownText(page.document?.title ?? summary.title)}](${page.url}${markdown ? '.md' : ''})${description ? `: ${markdownText(description.slice(0, 200))}` : ''}`;
  };
  const overview = pages.filter((page) => {
    const [locale, ...path] = new URL(page.url).pathname.split('/').filter(Boolean);
    const routePath = path.length ? `/${path.join('/')}` : '/';
    return (
      locale === primaryLocale &&
      !page.document &&
      !PRODUCT_PATHS.includes(routePath) &&
      (path.length <= 1 || path[0] === 'legal')
    );
  });
  const sections = [
    ['Organizations', 'organization'],
    ['Queues and services', 'queue'],
    ['Dated events', 'event'],
    ['Independent event articles', 'editorial'],
  ]
    .map(([title, kind]) => {
      // Prefer complete, informative facts over the arbitrary UUID ordering.
      // This only curates examples; every published target stays in the manifest.
      const selection = docs
        .filter((page) => page.document.kind === kind)
        .sort((a, b) => {
          const factsA = a.document.facts;
          const factsB = b.document.facts;
          const descriptionLength = (facts) =>
            Math.min(200, facts.find((fact) => fact.key === 'description')?.value.length ?? 0);
          return (
            factsB.length - factsA.length ||
            descriptionLength(factsB) - descriptionLength(factsA) ||
            a.url.localeCompare(b.url)
          );
        })
        .slice(0, 6);
      return selection.length
        ? `## ${title}\n\n${selection.map((page) => link(page, true)).join('\n')}\n`
        : '';
    })
    .filter(Boolean);
  const pagePath = (page) => {
    const [locale, ...rest] = new URL(page.url).pathname.split('/').filter(Boolean);
    return { locale, path: rest.length ? `/${rest.join('/')}` : '/' };
  };
  const productPages = pages.filter((page) => {
    const { locale, path } = pagePath(page);
    return locale === primaryLocale && PRODUCT_PATHS.includes(path);
  });
  const productLinks = productPages.map((page) => link(page)).join('\n');
  const llms = `# attnd.io\n\n> ${PRODUCT_LLMS_SUMMARY}\n\nPublic pages describe services, queues and dated events. Independent event articles link to external sources and do not create an attnd.io booking. Availability, dates and registration fees can change: consult the canonical page before acting. Private tickets and account data are not part of this catalog.\n\nThe Markdown documents below contain only facts published on their canonical pages. Registration fees describe the ticket or registration, not the price of an underlying service. The sitemap contains the full exported catalog; the machine-readable publication manifest lists page URLs, languages and public facts.\n\n## Product\n\n${productLinks || '- Product pages are not exported in this build.'}\n\n## Start here\n\n${overview.map((page) => link(page)).join('\n')}\n\n${sections.join('\n')}\n## Catalog\n\n- [Sitemap](${origin}/sitemap.xml): Full list of exported public pages by language.\n- [Publication manifest](${origin}/.well-known/attndio-discovery.json): Exported URLs and public entity facts.\n\n## Languages\n\nExported public languages: ${manifest.locales.join(', ')}. Each language has a home page at \`/<code>/\`; category and entity pages are listed in the sitemap.\n`;
  if (!llms.includes('Free plan')) {
    throw new Error('[seo] llms.txt must state what the Free plan covers');
  }
  writeFileSync(join(dist, 'llms.txt'), llms);
  if (options.indexNowKey) {
    if (!/^[a-zA-Z0-9-]{8,128}$/.test(options.indexNowKey)) throw new Error('Invalid INDEXNOW_KEY');
    writeFileSync(join(dist, `${options.indexNowKey}.txt`), options.indexNowKey);
  }
  return manifest;
}
