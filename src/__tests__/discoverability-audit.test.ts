import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { auditExport, inspectHtml } from '../../scripts/audit-discoverability.mjs';

function html(robots = 'index,follow', extra = '') {
  return `<html lang="es"><head><title>Evento</title><meta name="description" content="Descripción"/><meta name="robots" content="${robots}"/><link href="https://example.test/es/events/1" rel="canonical"/><script type="application/ld+json">{"@type":"Event","url":"https://example.test/es/events/1","startDate":"2026-11-01","endDate":"2026-11-02"${extra}}</script></head><body>Evento</body></html>`;
}

it('audits the delivered document with attribute order independent of React output', () => {
  expect(inspectHtml(html(), '/es/events/1')).toMatchObject({
    locale: 'es',
    indexable: true,
    issues: [],
  });
  expect(inspectHtml(html('noindex,follow'), '/es/events/1').indexable).toBe(false);
});

it('detects volatile claims and malformed structured data', () => {
  expect(
    inspectHtml(html('index', ',"remainingAttendeeCapacity":5'), '/es/events/1').issues,
  ).toContain('static_availability');
  expect(
    inspectHtml(html().replace('"@type":"Event"', 'bad JSON'), '/es/events/1').issues,
  ).toContain('invalid_jsonld');
});

it('detects sitemap entries without indexable HTML and produces a repeatable artifact hash', () => {
  const root = mkdtempSync(join(tmpdir(), 'arrivio-geo-'));
  mkdirSync(join(root, 'es/events'), { recursive: true });
  mkdirSync(join(root, 'sitemaps'));
  writeFileSync(join(root, 'es/events/1.html'), html('noindex'));
  writeFileSync(
    join(root, 'sitemaps/es.xml'),
    '<urlset><url><loc>https://example.test/es/events/1</loc></url></urlset>',
  );
  const result = auditExport(root);
  expect(result.issues.map((issue: { code: string }) => issue.code)).toEqual(
    expect.arrayContaining(['noindex_in_sitemap', 'sitemap_without_indexable_html']),
  );
  expect(auditExport(root).artifactHash).toBe(result.artifactHash);
  expect(result.hostingVerified).toBe(false);
});
