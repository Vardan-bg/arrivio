#!/usr/bin/env node
/**
 * Dev HTTPS edge for `npm run dev:host:tls`.
 *
 * Two listeners, one routing table:
 *   127.0.0.1:443  attnd.io / www.attnd.io / api.attnd.io / supabase.attnd.io
 *   <tailnet IP>:443  pc.tail…ts.net
 *
 * The browser opens https://attnd.io; the phone opens https://pc.tail…. Both
 * reach the SAME Metro server, dev backend and local Supabase. The app resolves
 * API and Supabase from the page origin on dev web, so requests stay on the
 * current host:
 *
 *   /api/*, /ws, /health           -> Fastify :3000
 *   /rest/v1, /storage/v1, …       -> local Supabase Kong :54321
 *   everything else                -> Metro dev server :8092
 *
 * Attnd uses the rehearsal pfx (browser trust); Tailscale uses the trusted
 * tailnet certificate when available, otherwise the local dev leaf.
 */
import { readFileSync } from 'node:fs';
import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { connect as netConnect } from 'node:net';

const ATTND_HOST = process.env.DEV_ATTND_HOST ?? 'attnd.io';
const TAIL_HOST = process.env.DEV_HOST ?? 'localhost';
const ATTND_BIND = process.env.DEV_ATTND_BIND ?? '127.0.0.1';
const TAIL_BIND = process.env.DEV_TAIL_BIND ?? '0.0.0.0';
// `localhost` follows the family Metro actually bound (Expo can bind ::1 on
// Windows with --localhost, while 127.0.0.1 stays closed).
const METRO = {
  host: process.env.DEV_METRO_HOST ?? 'localhost',
  port: Number(process.env.DEV_METRO_PORT ?? 8092),
  label: 'Metro',
};
const API = { host: '127.0.0.1', port: Number(process.env.DEV_API_PORT ?? 3000), label: 'Fastify' };
const SUPABASE = {
  host: '127.0.0.1',
  port: Number(process.env.DEV_SUPABASE_PORT ?? 54321),
  label: 'Supabase',
};

function readPfx(path, passFile) {
  return {
    pfx: readFileSync(path),
    passphrase: passFile ? readFileSync(passFile, 'utf8').trim() : undefined,
  };
}

function tailTls() {
  const cert = process.env.DEV_TAIL_CERT?.trim();
  const key = process.env.DEV_TAIL_KEY?.trim();
  if (cert && key) return { cert: readFileSync(cert), key: readFileSync(key) };
  const pfx = process.env.DEV_TAIL_PFX?.trim();
  if (!pfx) throw new Error('DEV_TAIL_CERT/KEY or DEV_TAIL_PFX is required');
  return readPfx(pfx, process.env.DEV_TAIL_PFX_PASSPHRASE_FILE?.trim());
}

function attndTls() {
  const pfx = process.env.DEV_ATTND_PFX?.trim();
  if (!pfx) throw new Error('DEV_ATTND_PFX is required');
  return readPfx(pfx, process.env.DEV_ATTND_PFX_PASSPHRASE_FILE?.trim());
}

function upstreamFor(requestUrl) {
  const path = (requestUrl ?? '/').split('?')[0];
  if (path === '/ws' || path === '/health' || path.startsWith('/api/')) return API;
  if (/^\/(rest|storage|auth|realtime|functions|graphql)\/v1(\/|$)/.test(path)) return SUPABASE;
  return METRO;
}

function forwardedHeaders(request, upstream) {
  const headers = { ...request.headers };
  headers.host = `${upstream.host}:${upstream.port}`;
  headers['x-forwarded-host'] = request.headers.host ?? '';
  headers['x-forwarded-proto'] = 'https';
  const remote = request.socket.remoteAddress ?? '';
  headers['x-forwarded-for'] = headers['x-forwarded-for']
    ? `${headers['x-forwarded-for']}, ${remote}`
    : remote;
  return headers;
}

function proxyHttp(request, response) {
  const upstream = upstreamFor(request.url);
  const target = httpRequest(
    {
      hostname: upstream.host,
      port: upstream.port,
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
    console.error(`[dev-proxy] ${upstream.label} error: ${error.message}`);
    if (!response.headersSent) response.writeHead(502, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: 'dev_upstream_unavailable' }));
  });
  request.pipe(target);
}

function rawUpgradeRequest(request, upstream) {
  const pairs = [];
  for (let i = 0; i < request.rawHeaders.length; i += 2) {
    const name = request.rawHeaders[i];
    const value = request.rawHeaders[i + 1];
    const lower = name.toLowerCase();
    if (lower === 'host') pairs.push(['Host', `${upstream.host}:${upstream.port}`]);
    else if (lower === 'x-forwarded-host') pairs.push([name, request.headers.host ?? '']);
    else if (lower === 'x-forwarded-proto') pairs.push([name, 'https']);
    else pairs.push([name, value]);
  }
  pairs.push(['X-Forwarded-Host', request.headers.host ?? '']);
  pairs.push(['X-Forwarded-Proto', 'https']);
  return pairs.map(([name, value]) => `${name}: ${value}`).join('\r\n');
}

function proxyUpgrade(request, socket, head) {
  const upstream = upstreamFor(request.url);
  const target = netConnect({ host: upstream.host, port: upstream.port }, () => {
    target.write(`${request.method} ${request.url} HTTP/1.1\r\n${rawUpgradeRequest(request, upstream)}\r\n\r\n`);
    if (head?.length) target.write(head);
    target.pipe(socket);
    socket.pipe(target);
  });
  target.on('error', (error) => {
    console.error(`[dev-proxy] ${upstream.label} WS error: ${error.message}`);
    socket.destroy();
  });
  socket.on('error', () => target.destroy());
}

function startTls(bind, host, tls, label) {
  const server = createHttpsServer(tls, proxyHttp);
  server.on('upgrade', proxyUpgrade);
  server.on('error', (error) => {
    console.error(`[dev-proxy] ${label} ${bind}:443 failed: ${error.message}`);
    process.exitCode = 1;
  });
  server.listen(443, bind, () => {
    console.log(`[dev-proxy] https://${host} -> Metro / Fastify / Supabase (${bind}:443)`);
  });
  return server;
}

function startRedirect(bind, host, label) {
  const server = createHttpServer((request, response) => {
    response
      .writeHead(301, { Location: `https://${request.headers.host ?? host}${request.url ?? '/'}` })
      .end();
  });
  server.on('error', (error) => {
    console.error(`[dev-proxy] ${label} ${bind}:80 redirect failed: ${error.message}`);
  });
  server.listen(80, bind);
  return server;
}

startTls(ATTND_BIND, ATTND_HOST, attndTls(), 'attnd');
startTls(TAIL_BIND, TAIL_HOST, tailTls(), 'tailscale');
startRedirect(ATTND_BIND, ATTND_HOST, 'attnd');
startRedirect(TAIL_BIND, TAIL_HOST, 'tailscale');
