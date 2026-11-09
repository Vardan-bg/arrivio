import { createServer } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';

// Test-only file server: deliberately no SPA fallback, so missing public HTML fails.
const root = resolve(process.env.QUEUE_CONTENT_EXPORT_DIR ?? 'dist');
const types = {
  '.html': 'text/html',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};
createServer((request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    // Mirror the committed _redirects rule before looking up static files.
    const redirectsFile = readFileSync(resolve(root, '_redirects'), 'utf8');
    if (pathname === '/' && redirectsFile.includes('/ /en/ 301')) {
      response.writeHead(301, { Location: '/en/' }).end();
      return;
    }
    const legacyOrganization = /^\/([^/]+)\/browse\/org\/([^/]+)\/?$/.exec(pathname);
    if (
      legacyOrganization &&
      redirectsFile.includes('/:locale/browse/org/:id /:locale/org/:id 301')
    ) {
      response
        .writeHead(301, {
          Location: `/${encodeURIComponent(legacyOrganization[1])}/org/${encodeURIComponent(legacyOrganization[2])}`,
        })
        .end();
      return;
    }
    const path = resolve(root, `.${pathname}`);
    if (path !== root && !path.startsWith(root + sep)) {
      response.writeHead(403).end();
      return;
    }
    for (const candidate of [path, `${path}.html`, resolve(path, 'index.html')]) {
      try {
        if (!statSync(candidate).isFile()) continue;
        response.setHeader(
          'Content-Type',
          candidate.endsWith('apple-app-site-association')
            ? 'application/json'
            : (types[extname(candidate)] ?? 'application/octet-stream'),
        );
        if (candidate.endsWith('.md')) response.setHeader('X-Robots-Tag', 'noindex');
        // Hashed Expo output is immutable; HTML must revalidate so a local
        // rebuild is visible instead of the previous page from browser cache.
        response.setHeader(
          'Cache-Control',
          candidate.includes(`${sep}_expo${sep}static${sep}`) ||
            candidate.includes(`${sep}assets${sep}`)
            ? 'public, max-age=31536000, immutable'
            : /\.(html|md)$/.test(candidate)
              ? 'no-cache'
              : 'public, max-age=3600',
        );
        response.end(readFileSync(candidate));
        return;
      } catch {
        /* Try the next static-file convention. */
      }
    }
    response.writeHead(404).end();
  } catch {
    response.writeHead(400).end();
  }
}).listen(Number(process.env.EXPORT_PORT ?? 8092), '127.0.0.1');
