import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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
  expect(llms).toContain('## Optional');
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
  expect(readFileSync(join(root, 'llms.txt'), 'utf8')).toContain('[/en](https://example.test/en)');
  expect(
    JSON.parse(readFileSync(join(root, '.well-known/attndio-discovery.json'), 'utf8'))
      .publicationId,
  ).toBe('build-one');
});
