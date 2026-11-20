import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discoveryRobots, writeDiscoveryArtifacts } from '../../scripts/discovery-artifacts.mjs';
import registry from '../../backend/src/shared/discovery-crawlers.json';

it('retains private exclusions in every specific search/fetch group independently from training', () => {
  const robots = discoveryRobots(registry, 'Disallow: /en/owner\nDisallow: /en/verify');
  for (const group of robots.trim().split(/\n\n/)) expect(group).toContain('Disallow: /en/owner');
  expect(robots).toContain('User-agent: OAI-SearchBot');
  expect(robots).toContain('User-agent: Claude-User');
  expect(robots).not.toContain('GPTBot');
  expect(discoveryRobots(registry, 'Disallow: /en/owner', 'deny')).toContain(
    'User-agent: Google-Extended',
  );
});

it('publishes concise labeled navigation and Markdown facts without inventing unexported links', () => {
  const root = mkdtempSync(join(tmpdir(), 'attndio-llms-'));
  mkdirSync(join(root, 'en/org'), { recursive: true });
  mkdirSync(join(root, 'en/legal'), { recursive: true });
  const origin = 'https://example.test';
  const document = {
    schemaVersion: 1,
    eligible: true,
    url: `${origin}/en/org/one`,
    locale: 'en',
    sourceLocale: 'en',
    title: 'Clinic [One]',
    kind: 'organization',
    facts: [
      { key: 'description', value: 'Public healthcare information.' },
      { key: 'location', value: 'Berlin' },
    ],
  };
  writeFileSync(
    join(root, 'en/org/one.html'),
    `<html><head><title>Clinic</title></head><script id="__seo_data__:discovery:organization:one">${JSON.stringify(document)}</script></html>`,
  );
  writeFileSync(
    join(root, 'en/index.html'),
    '<html><title>Explore &amp; book</title><meta content="Public services" name="description"></html>',
  );
  writeFileSync(join(root, 'en/legal/privacy.html'), '<html><title>Privacy policy</title></html>');
  const entries = new Map([
    [
      'en',
      [
        { loc: `${origin}/en/org/one` },
        { loc: `${origin}/en` },
        { loc: `${origin}/en/legal/privacy` },
      ],
    ],
  ]);
  const first = writeDiscoveryArtifacts(root, entries, origin);
  const llms = readFileSync(join(root, 'llms.txt'), 'utf8');
  expect(llms).toContain('[Explore & book](https://example.test/en): Public services');
  expect(llms).toContain('[Privacy policy](https://example.test/en/legal/privacy)');
  expect(llms).toContain('https://example.test/en/org/one.md');
  expect(llms).toContain('## Languages');
  expect(llms).toContain('Exported public languages: en');
  expect(llms).toContain('free-to-start queue management');
  expect(llms).not.toContain('/features');
  expect(llms).not.toContain('/account');
  const markdown = readFileSync(join(root, 'en/org/one.md'), 'utf8');
  expect(markdown).toContain('Canonical page: https://example.test/en/org/one');
  expect(markdown).toContain('Public healthcare information.');
  expect(markdown).toContain('**Location:** Berlin');
  expect(markdown).not.toContain('[One]');
  const second = writeDiscoveryArtifacts(root, entries, origin);
  expect(second.pages.map((page) => page.hash)).toEqual(first.pages.map((page) => page.hash));
  expect(readFileSync(join(root, 'en/org/one.html'), 'utf8')).not.toContain('rel="alternate"');
});

it('puts product landing pages before the catalog for AI discovery', () => {
  const root = mkdtempSync(join(tmpdir(), 'attndio-llms-product-'));
  mkdirSync(join(root, 'en'), { recursive: true });
  writeFileSync(
    join(root, 'en/index.html'),
    '<html><title>Home</title><meta name="description" content="Book services"></html>',
  );
  writeFileSync(
    join(root, 'en/queue-management.html'),
    '<html><title>Free queue management app</title><meta name="description" content="Live queue"></html>',
  );
  writeFileSync(
    join(root, 'en/pricing.html'),
    '<html><title>Pricing</title><meta name="description" content="Free plan"></html>',
  );
  writeDiscoveryArtifacts(
    root,
    new Map([
      [
        'en',
        [
          { loc: 'https://example.test/en/' },
          { loc: 'https://example.test/en/queue-management' },
          { loc: 'https://example.test/en/pricing' },
        ],
      ],
    ]),
    'https://example.test',
  );
  const llms = readFileSync(join(root, 'llms.txt'), 'utf8');
  expect(llms).toContain('## Product');
  expect(llms).toContain(
    '[Free queue management app](https://example.test/en/queue-management): Live queue',
  );
  expect(llms.indexOf('## Product')).toBeLessThan(llms.indexOf('## Start here'));
  expect(llms).toContain('The Free plan includes 1 active queue');
});

it('derives the manifest and llms index from published targets only', () => {
  const root = mkdtempSync(join(tmpdir(), 'attndio-discovery-'));
  mkdirSync(join(root, 'en/org'), { recursive: true });
  writeFileSync(join(root, 'en/org/one.html'), '<html>Public organization</html>');
  writeFileSync(join(root, 'en/index.html'), '<html>Home</html>');
  const manifest = writeDiscoveryArtifacts(
    root,
    new Map([
      ['en', [{ loc: 'https://example.test/en/org/one' }, { loc: 'https://example.test/en' }]],
    ]),
    'https://example.test',
    { publicationId: 'build-one' },
  );
  expect(manifest.pages).toHaveLength(2);
  expect(manifest.pages[0].hash).toHaveLength(64);
  expect(readFileSync(join(root, 'llms.txt'), 'utf8')).not.toContain('/browse');
  expect(readFileSync(join(root, 'llms.txt'), 'utf8')).toContain(
    'Exported public languages: en',
  );
  expect(
    JSON.parse(readFileSync(join(root, '.well-known/attndio-discovery.json'), 'utf8'))
      .publicationId,
  ).toBe('build-one');
});

it('exports editorial Markdown through the common publisher while preserving the entity manifest contract', () => {
  const root = mkdtempSync(join(tmpdir(), 'attndio-editorial-markdown-'));
  mkdirSync(join(root, 'en/news'), { recursive: true });
  const url = 'https://example.test/en/news/article';
  const article = {
    schemaVersion: 1,
    kind: 'editorial',
    url,
    locale: 'en',
    sourceLocale: 'en',
    title: 'An independent review',
    eligible: true,
    facts: [
      { key: 'description', value: 'The same published narrative.' },
      { key: 'author', value: 'The visible author' },
      { key: 'sourceUrl', value: 'https://source.example/event' },
    ],
  };
  writeFileSync(
    join(root, 'en/news/article.html'),
    `<html><title>Review</title><script id="__seo_data__:markdown:editorial:article">${JSON.stringify(article)}</script><script id="__seo_data__:editorial:article">{"internalNote":"not part of public facts"}</script></html>`,
  );
  writeFileSync(join(root, 'en/news/hidden.html'), '<html>Not exported</html>');
  const manifest = writeDiscoveryArtifacts(
    root,
    new Map([['en', [{ loc: url }]]]),
    'https://example.test',
  );
  expect(manifest.pages[0]).not.toHaveProperty('document');
  const markdown = readFileSync(join(root, 'en/news/article.md'), 'utf8');
  expect(markdown).toContain('The same published narrative.');
  expect(markdown).toContain('**Author:** The visible author');
  expect(markdown).toContain('https://source.example/event');
  expect(markdown).toContain('does not create an attnd.io registration');
  expect(markdown).not.toContain('internalNote');
  const llms = readFileSync(join(root, 'llms.txt'), 'utf8');
  expect(llms).toContain('## Independent event articles');
  expect(llms).toContain(`[An independent review](${url}.md)`);
  expect(llms).not.toContain('hidden');
  expect(existsSync(join(root, 'en/news/hidden.md'))).toBe(false);
});

it.each(['canonical', 'locale', 'eligibility', 'private_fact'])(
  'fails closed on an invalid editorial export: %s',
  (field) => {
    const root = mkdtempSync(join(tmpdir(), 'attndio-invalid-markdown-'));
    mkdirSync(join(root, 'en/news'), { recursive: true });
    const url = 'https://example.test/en/news/article';
    const article = {
      schemaVersion: 1,
      kind: 'editorial',
      url,
      locale: 'en',
      sourceLocale: 'en',
      title: 'Article',
      eligible: true,
      facts: [{ key: 'description', value: 'Narrative' }],
    };
    if (field === 'canonical') article.url = 'https://other.example/article';
    if (field === 'locale') article.locale = 'es';
    if (field === 'eligibility') article.eligible = false;
    if (field === 'private_fact') article.facts[0].key = 'private_note';
    writeFileSync(
      join(root, 'en/news/article.html'),
      `<script id="__seo_data__:markdown:editorial:article">${JSON.stringify(article)}</script>`,
    );
    expect(() =>
      writeDiscoveryArtifacts(root, new Map([['en', [{ loc: url }]]]), 'https://example.test'),
    ).toThrow('Discovery facts disagree');
    expect(existsSync(join(root, 'en/news/article.md'))).toBe(false);
  },
);

it('keeps useful organizations without prose, but omits name-only profiles from AI examples and empty Markdown', () => {
  const root = mkdtempSync(join(tmpdir(), 'attndio-org-readiness-'));
  mkdirSync(join(root, 'en/org'), { recursive: true });
  const origin = 'https://example.test';
  for (const id of ['bare', 'contact']) {
    const document = {
      schemaVersion: 1,
      kind: 'organization',
      url: `${origin}/en/org/${id}`,
      locale: 'en',
      sourceLocale: 'en',
      title: id,
      eligible: true,
      facts: id === 'bare' ? [] : [{ key: 'phone', value: '+49123456' }],
    };
    writeFileSync(
      join(root, `en/org/${id}.html`),
      `<title>${id}</title><script id="__seo_data__:discovery:organization:${id}">${JSON.stringify(document)}</script>`,
    );
  }
  const manifest = writeDiscoveryArtifacts(
    root,
    new Map([['en', ['bare', 'contact'].map((id) => ({ loc: `${origin}/en/org/${id}` }))]]),
    origin,
  );
  expect(manifest.pages).toHaveLength(2);
  expect(existsSync(join(root, 'en/org/bare.md'))).toBe(false);
  const markdown = readFileSync(join(root, 'en/org/contact.md'), 'utf8');
  expect(markdown).toContain('**Phone:** +49123456');
  expect(markdown).not.toContain('**Description:**');
  const llms = readFileSync(join(root, 'llms.txt'), 'utf8');
  expect(llms).not.toContain('/en/org/bare');
  expect(llms).toContain('/en/org/contact.md');
});
