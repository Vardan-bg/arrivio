#!/usr/bin/env node
/**
 * Verify Android App Links / iOS Universal Links verification files.
 *
 * Local (default): serves public/.well-known from a throwaway HTTP server that
 * mirrors public/_headers, then fetches and validates both files. This proves
 * structure and Content-Type before a host exists.
 *
 * Live: `node scripts/verify-deep-links.mjs --url https://attnd.io` fetches the
 * deployed files. A live run fails on placeholders.
 *
 * Use `--require-final` locally to fail on placeholders too (once real values
 * are filled, this becomes the strict gate).
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  DEEP_LINK_PATHS,
  validateAasa,
  validateAssetlinks,
  validateHeaders,
} from './lib/deep-links.mjs';

const root = process.cwd();
const app = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')).expo;
const bundleId = app.ios?.bundleIdentifier ?? app.android?.package;
const packageName = app.android?.package;

const args = process.argv.slice(2);
const urlFlag = args.indexOf('--url');
const liveOrigin = urlFlag === -1 ? null : args[urlFlag + 1];
const requireFinal = liveOrigin != null || args.includes('--require-final');

if (urlFlag !== -1 && !liveOrigin) {
  console.error('--url requires an origin, e.g. --url https://attnd.io');
  process.exit(2);
}

function read(name) {
  return readFileSync(join(root, 'public', name), 'utf8');
}

const local = {
  aasa: read('.well-known/apple-app-site-association'),
  assetlinks: read('.well-known/assetlinks.json'),
  headers: read('_headers'),
};

const files = [DEEP_LINK_PATHS.aasa, DEEP_LINK_PATHS.assetlinks];

function contentTypeIsJson(response) {
  return (
    response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === 'application/json'
  );
}

function collect(label, validation) {
  for (const message of validation.errors) errors.push(`${label}: ${message}`);
  for (const message of validation.blockers) blockers.push(`${label}: ${message}`);
  for (const message of validation.warnings) warnings.push(`${label}: ${message}`);
}

const errors = [];
const blockers = [];
const warnings = [];

const headers = validateHeaders(local.headers);
collect('_headers', headers);

let server;
let base;
if (liveOrigin) {
  base = liveOrigin.replace(/\/+$/, '');
} else {
  const bodies = new Map([
    [DEEP_LINK_PATHS.aasa, local.aasa],
    [DEEP_LINK_PATHS.assetlinks, local.assetlinks],
  ]);
  server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    const body = bodies.get(pathname);
    if (body == null) {
      response.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
      return;
    }
    response
      .writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      })
      .end(body);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
}

try {
  for (const path of files) {
    let response;
    try {
      response = await fetch(`${base}${path}`, {
        redirect: 'manual',
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      const reason = error?.cause?.message ?? error.message;
      errors.push(`${path}: fetch failed (${reason})`);
      continue;
    }
    if (response.status !== 200) {
      errors.push(
        `${path}: expected HTTP 200, got ${response.status}${
          response.status >= 300 && response.status < 400 ? ' (redirects are not allowed)' : ''
        }`,
      );
      continue;
    }
    if (!contentTypeIsJson(response)) {
      errors.push(
        `${path}: expected Content-Type application/json, got ${
          response.headers.get('content-type') ?? 'none'
        }`,
      );
      continue;
    }
    const text = await response.text();
    let document;
    try {
      document = JSON.parse(text);
    } catch {
      errors.push(`${path}: response is not valid JSON`);
      continue;
    }
    if (path === DEEP_LINK_PATHS.aasa) {
      collect('apple-app-site-association', validateAasa(document, { bundleId }));
    } else {
      collect('assetlinks.json', validateAssetlinks(document, { packageName }));
    }
  }
} finally {
  server?.close();
}

const mode = liveOrigin ? `live ${base}` : `local ${base}`;
console.log(`Deep-link verification (${mode})`);
console.log(`  bundle: ${bundleId}`);
console.log(`  package: ${packageName}`);
for (const warning of warnings) console.log(`  warning: ${warning}`);
for (const blocker of blockers) console.log(`  BLOCKED: ${blocker}`);
for (const error of errors) console.log(`  ERROR: ${error}`);
if (errors.length === 0 && (!requireFinal || blockers.length === 0)) {
  console.log(
    `  OK: both files are JSON, structurally valid${
      blockers.length ? ' (placeholders remain; local run only)' : ''
    }`,
  );
}

if (errors.length > 0 || (requireFinal && blockers.length > 0)) {
  process.exitCode = 1;
}
