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
