#!/usr/bin/env node
/**
 * Local production-like edge: HTTPS + static site + API/Supabase reverse proxy.
 *
 * Reproduces the production URL shape locally without modifying application
 * code:
 *
 *   https://attnd.io          -> dist/ (static-first, app-shell fallback)
 *   https://api.attnd.io      -> Fastify (HTTP + WebSocket /ws)
 *   https://supabase.attnd.io -> local Supabase Kong (HTTP + WebSocket)
 *   http://<same hosts>       -> 301 HTTPS
 *
 * Hostnames come from the production env file (EXPO_PUBLIC_SITE_URL,
 * EXPO_PUBLIC_API_URL, EXPO_PUBLIC_SUPABASE_URL), so the served names always
 * match the origins baked into the export. Upstreams default to local ports
 * and can be overridden:
 *
 *   PRODLIKE_API_UPSTREAM=http://127.0.0.1:3001
 *   PRODLIKE_SUPABASE_UPSTREAM=http://127.0.0.1:54321
 *   PRODLIKE_DIST=<dir>            (default: dist)
 *   PRODLIKE_HTTPS_PORT=443
 *   PRODLIKE_HTTP_PORT=80
 *   PRODLIKE_PFX=.tmp/production-like/tls/attndio.pfx
 *   PRODLIKE_PFX_PASSPHRASE_FILE=.tmp/production-like/tls/passphrase.txt
 *
 * This is a verification harness, not a production server: no HTTP/2, no
 * compression, no rate limiting, no certificate automation.
 */
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { connect as netConnect } from 'node:net';
import { extname, join, normalize, resolve, sep } from 'node:path';

import { ROOT, loadProductionEnv } from '../production-env.mjs';

const env = loadProductionEnv().env;

function requiredOrigin(name) {
  const raw = env[name]?.trim();
  if (!raw) {
    console.error(`[prodlike] ${name} is missing; set it in .env.production.local`);
    process.exit(1);
  }
  try {
    return new URL(raw);
  } catch {
    console.error(`[prodlike] ${name} is not a URL: ${raw}`);
    process.exit(1);
  }
}

const SITE = requiredOrigin('EXPO_PUBLIC_SITE_URL');
const API = requiredOrigin('EXPO_PUBLIC_API_URL');
const SUPABASE = requiredOrigin('EXPO_PUBLIC_SUPABASE_URL');

const siteBaseHost = SITE.hostname.toLowerCase().replace(/^www\./, '');
const siteHosts = new Set([siteBaseHost, `www.${siteBaseHost}`]);
const apiHost = API.hostname.toLowerCase();
const supabaseHost = SUPABASE.hostname.toLowerCase();

const DIST = resolve(env.PRODLIKE_DIST ?? join(ROOT, 'dist'));
const API_UPSTREAM = new URL(env.PRODLIKE_API_UPSTREAM ?? 'http://127.0.0.1:3001');
const SUPABASE_UPSTREAM = new URL(env.PRODLIKE_SUPABASE_UPSTREAM ?? 'http://127.0.0.1:54321');
const HTTPS_PORT = Number(env.PRODLIKE_HTTPS_PORT ?? 443);
const HTTP_PORT = Number(env.PRODLIKE_HTTP_PORT ?? 80);
const PFX = resolve(env.PRODLIKE_PFX ?? join(ROOT, '.tmp/production-like/tls/attndio.pfx'));
const PASSPHRASE_FILE = resolve(
  env.PRODLIKE_PFX_PASSPHRASE_FILE ?? join(ROOT, '.tmp/production-like/tls/passphrase.txt'),
);

if (!existsSync(DIST) || !statSync(DIST).isDirectory()) {
  console.error(`[prodlike] ${DIST} is missing; run npm run build:web:prod first`);
  process.exit(1);
}
if (!existsSync(PFX)) {
  console.error(`[prodlike] TLS bundle ${PFX} is missing; run npm run prodlike:certs (PowerShell)`);
  process.exit(1);
}
const passphrase = env.PRODLIKE_PFX_PASSPHRASE
  ? env.PRODLIKE_PFX_PASSPHRASE
  : existsSync(PASSPHRASE_FILE)
    ? readFileSync(PASSPHRASE_FILE, 'utf8').trim()
    : undefined;

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
};

/** Parse the generated `dist/_headers` (Cloudflare Pages / Netlify format). */
function parseHeaderRules(file) {
  if (!existsSync(file)) return [];
  const rules = [];
  let current = null;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      current = { pattern: line, headers: {} };
      rules.push(current);
      continue;
    }
    const colon = line.indexOf(':');
    if (!current || colon <= 0) continue;
    current.headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  return rules;
}

const GLOBAL_STATIC_HEADERS = parseHeaderRules(join(DIST, '_headers'))
  .filter((rule) => rule.pattern === '/*')
  .reduce((headers, rule) => ({ ...headers, ...rule.headers }), {});

function hostnameOf(request) {
  return (request.headers.host ?? '').split(':')[0].toLowerCase();
}

function isInside(root, path) {
  const relative = path.slice(root.length);
  return path === root || (relative.startsWith(sep) && !relative.includes(`..${sep}`));
}

function staticCandidate(pathname) {
  const clean = decodeURIComponent(pathname);
  const withoutQuery = clean.split('?')[0];
  const rel = withoutQuery === '/' ? '/index.html' : withoutQuery;
  const direct = resolve(join(DIST, normalize(`.${rel}`)));
  for (const candidate of [direct, `${direct}.html`, join(direct, 'index.html')]) {
    if (!isInside(DIST, candidate)) continue;
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      /* try the next convention */
    }
  }
  return null;
}

function sendFile(request, response, file, { fallback = false } = {}) {
  const ext = extname(file).toLowerCase();
  const headers = {
    ...GLOBAL_STATIC_HEADERS,
    'Content-Type': file.endsWith('apple-app-site-association')
      ? 'application/json'
      : (CONTENT_TYPES[ext] ?? 'application/octet-stream'),
    'Cache-Control': fallback
      ? 'no-cache'
      : file.includes(`${sep}_expo${sep}static${sep}`)
        ? 'public, max-age=31536000, immutable'
        : ext === '.html' || ext === '.md'
          ? 'no-cache'
          : 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  };
  if (fallback) headers['X-Robots-Tag'] = 'noindex, follow';
  if (ext === '.md') headers['X-Robots-Tag'] = 'noindex';
  response.writeHead(200, headers);
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  createReadStream(file).pipe(response);
}

function serveStatic(request, response) {
  const url = new URL(request.url ?? '/', `https://${request.headers.host ?? SITE.hostname}`);
  // Mirrors public/_redirects on the real static hosts.
  if (url.pathname === '/') {
    response.writeHead(301, { ...GLOBAL_STATIC_HEADERS, Location: `/en/${url.search}` }).end();
    return;
  }
  const legacyOrganization = /^\/([^/]+)\/browse\/org\/([^/]+)\/?$/.exec(url.pathname);
  if (legacyOrganization) {
    response
      .writeHead(301, {
        ...GLOBAL_STATIC_HEADERS,
        Location: `/${encodeURIComponent(legacyOrganization[1])}/org/${encodeURIComponent(
          legacyOrganization[2],
        )}${url.search}`,
      })
      .end();
    return;
  }

  const file = staticCandidate(url.pathname);
  if (file) {
    sendFile(request, response, file);
    return;
  }

  // Production static-host contract: only a request with no matching static
  // file receives the non-hydrating app shell, with HTTP 200.
  const shell = join(DIST, 'app-shell.html');
  if (!existsSync(shell)) {
    response.writeHead(500, { 'Content-Type': 'text/plain' }).end('app-shell.html missing');
    return;
  }
  sendFile(request, response, shell, { fallback: true });
}

function forwardedHeaders(request, upstream) {
  const headers = { ...request.headers };
  const originalHost = request.headers.host;
  delete headers.host;
  headers.host = upstream.host;
  headers['x-forwarded-host'] = originalHost ?? '';
  headers['x-forwarded-proto'] = 'https';
  const remote = request.socket.remoteAddress ?? '';
  headers['x-forwarded-for'] = headers['x-forwarded-for']
    ? `${headers['x-forwarded-for']}, ${remote}`
    : remote;
  return headers;
}

function proxyHttp(request, response, upstream) {
  const target = httpRequest(
    {
      protocol: upstream.protocol,
      hostname: upstream.hostname,
      port: upstream.port || 80,
      method: request.method,
      path: request.url,
      headers: forwardedHeaders(request, upstream),
    },
    (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers);
      upstreamResponse.pipe(response);
    },
  );
  target.on('error', (error) => {
    console.error(`[prodlike] ${upstream.origin} proxy error: ${error.message}`);
    if (!response.headersSent) {
      response.writeHead(502, { 'Content-Type': 'application/json' });
    }
    response.end(JSON.stringify({ error: 'upstream_unavailable' }));
  });
  request.pipe(target);
}

function rawHeadersForUpgrade(request, upstream) {
  const pairs = [];
  let hasForwardedProto = false;
  for (let i = 0; i < request.rawHeaders.length; i += 2) {
    const name = request.rawHeaders[i];
    const value = request.rawHeaders[i + 1];
    const lower = name.toLowerCase();
    if (lower === 'host') {
      pairs.push(['Host', upstream.host]);
    } else if (lower === 'x-forwarded-proto') {
      pairs.push(['X-Forwarded-Proto', 'https']);
      hasForwardedProto = true;
    } else if (lower === 'x-forwarded-host') {
      pairs.push(['X-Forwarded-Host', request.headers.host ?? '']);
    } else {
      pairs.push([name, value]);
    }
  }
  if (!hasForwardedProto) pairs.push(['X-Forwarded-Proto', 'https']);
  if (!pairs.some(([name]) => name.toLowerCase() === 'x-forwarded-host')) {
    pairs.push(['X-Forwarded-Host', request.headers.host ?? '']);
  }
  return pairs.map(([name, value]) => `${name}: ${value}`).join('\r\n');
}

function proxyUpgrade(request, socket, head, upstream) {
  const target = netConnect({ host: upstream.hostname, port: Number(upstream.port || 80) }, () => {
    target.write(
      `${request.method} ${request.url} HTTP/1.1\r\n${rawHeadersForUpgrade(request, upstream)}\r\n\r\n`,
    );
    if (head?.length) target.write(head);
    target.pipe(socket);
    socket.pipe(target);
  });
  target.on('error', (error) => {
    console.error(`[prodlike] ${upstream.origin} WS error: ${error.message}`);
    socket.destroy();
  });
  socket.on('error', () => target.destroy());
}

function route(request, response) {
  const host = hostnameOf(request);
  if (siteHosts.has(host)) return serveStatic(request, response);
  if (host === apiHost) return proxyHttp(request, response, API_UPSTREAM);
  if (host === supabaseHost) return proxyHttp(request, response, SUPABASE_UPSTREAM);
  response.writeHead(421, { 'Content-Type': 'text/plain' }).end(`unknown host: ${host}`);
}

const server = createHttpsServer({ pfx: readFileSync(PFX), passphrase }, route);
server.on('upgrade', (request, socket, head) => {
  const host = hostnameOf(request);
  if (host === apiHost) return proxyUpgrade(request, socket, head, API_UPSTREAM);
  if (host === supabaseHost) return proxyUpgrade(request, socket, head, SUPABASE_UPSTREAM);
  socket.destroy();
});

// Plain HTTP only redirects; never serves application content.
const redirectServer = createHttpServer((request, response) => {
  const host = (request.headers.host ?? SITE.hostname).split(':')[0];
  const port = HTTPS_PORT === 443 ? '' : `:${HTTPS_PORT}`;
  response
    .writeHead(301, {
      ...GLOBAL_STATIC_HEADERS,
      Location: `https://${host}${port}${request.url ?? '/'}`,
    })
    .end();
});

for (const [label, srv, port] of [
  ['https', server, HTTPS_PORT],
  ['http', redirectServer, HTTP_PORT],
]) {
  srv.on('error', (error) => {
    console.error(`[prodlike] ${label} :${port} failed: ${error.message}`);
    if (error.code === 'EACCES') {
      console.error('[prodlike] Windows may require an elevated shell or a port > 1024.');
    }
    process.exitCode = 1;
  });
}

server.listen(HTTPS_PORT, '127.0.0.1', () => {
  console.log(`[prodlike] https://${SITE.hostname}          -> ${DIST}`);
  console.log(`[prodlike] https://${apiHost}      -> ${API_UPSTREAM.origin}`);
  console.log(`[prodlike] https://${supabaseHost} -> ${SUPABASE_UPSTREAM.origin}`);
  console.log(`[prodlike] listening on 127.0.0.1:${HTTPS_PORT} (HTTP :${HTTP_PORT} redirects)`);
  console.log('[prodlike] hosts entries must point these names at 127.0.0.1');
});
redirectServer.listen(HTTP_PORT, '127.0.0.1');
