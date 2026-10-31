#!/usr/bin/env node
/**
 * Deployable web export.
 *
 * `npm run build:web` is the developer preview build and follows Expo's normal
 * dotenv precedence (`.env.local` wins over `.env`). That is wrong for a
 * deployable artifact: a developer machine switched to the local Docker plane
 * would bake `http://pc...:3000` into the bundle and point canonicals at the
 * dev site.
 *
 * This command:
 *   1. loads only `.env.production` + `.env.production.local` + process env,
 *   2. refuses a localhost/private/HTTP origin or the mock payment provider,
 *   3. runs `expo export` with EXPO_NO_DOTENV=1 (so `.env`/`.env.local` cannot
 *      participate at all),
 *   4. runs the normal SEO postbuild with the same env,
 *   5. scans the artifact for developer-only hosts coming from the dev env.
 *
 * Usage:
 *   npm run build:web:prod
 *   node scripts/build-web-production.mjs --check   # validate env only
 */
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { extname, join, relative } from 'node:path';

import {
  ROOT,
  assertProductionEnv,
  describeProductionEnv,
  loadProductionEnv,
  parseEnv,
} from './production-env.mjs';

const DIST = join(ROOT, 'dist');
const EXPO_CLI = join(ROOT, 'node_modules', 'expo', 'bin', 'cli');
const LOCAL_CA = join(ROOT, '.tmp', 'production-like', 'tls', 'ca.pem');

function log(message) {
  console.log(`[build:prod] ${message}`);
}

function fail(message) {
  console.error(`[build:prod] ${message}`);
  process.exit(1);
}

function run(command, args, env) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    env,
    stdio: 'inherit',
    shell: false,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} exited ${result.status}`);
}

/** Values in the dev env files that must never reach a deployable artifact. */
function devOnlyOrigins() {
  const values = new Set();
  for (const file of ['.env', '.env.local', 'backend/.env', 'backend/.env.local']) {
    const path = join(ROOT, file);
    if (!existsSync(path)) continue;
    const env = parseEnv(readFileSync(path, 'utf8'));
    for (const key of [
      'EXPO_PUBLIC_API_URL',
      'EXPO_PUBLIC_SUPABASE_URL',
      'EXPO_PUBLIC_SITE_URL',
      'PUBLIC_API_URL',
      'APP_WEB_URL',
      'SUPABASE_URL',
    ]) {
      const value = env[key];
      if (!value) continue;
      let url;
      try {
        url = new URL(value);
      } catch {
        continue;
      }
      const host = url.hostname.toLowerCase();
      const isLocal =
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '[::1]' ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
        host.endsWith('.ts.net') ||
        host.endsWith('.local');
      if (isLocal) {
        values.add(value.replace(/\/$/, ''));
        values.add(`${url.protocol}//${url.host}`);
      }
    }
  }
  return [...values].filter((value) => value.length > 8);
}

const TEXT_EXTENSIONS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.json',
  '.css',
  '.txt',
  '.xml',
  '.map',
  '.webmanifest',
]);

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(path, out);
    else out.push(path);
  }
  return out;
}

function scanArtifact() {
  if (!existsSync(DIST)) fail('dist/ does not exist after the export');
  const forbidden = devOnlyOrigins();
  const privateUrl =
    /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(?:\/|$)|https?:\/\/(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+\.\d+|https?:\/\/[a-z0-9.-]+\.ts\.net(?::\d+)?/i;
  const findings = [];
  for (const file of walkFiles(DIST)) {
    const ext = extname(file).toLowerCase();
    if (!TEXT_EXTENSIONS.has(ext)) continue;
    const text = readFileSync(file, 'utf8');
    // Real dev origins from the developer env are never legitimate anywhere,
    // including compiled code.
    for (const value of forbidden) {
      if (text.includes(value)) findings.push(`${relative(ROOT, file)} contains "${value}"`);
    }
    // Private URLs embedded in rendered data (HTML/JSON/XML) are a deployment
    // bug. JavaScript bundles legitimately contain library defaults such as
    // GoTrue's `http://localhost:9999`; scanning only the configured dev
    // origins there avoids false positives.
    if (!['.js', '.mjs', '.map'].includes(ext)) {
      const match = privateUrl.exec(text);
      if (match) findings.push(`${relative(ROOT, file)} contains "${match[0]}"`);
    }
    if (findings.length > 25) break;
  }
  if (findings.length) {
    fail(
      'deployable artifact contains developer-only addresses:\n  ' +
        [...new Set(findings)].join('\n  '),
    );
  }
  for (const required of ['index.html', 'app-shell.html', 'robots.txt', 'sitemap.xml']) {
    if (!existsSync(join(DIST, required))) fail(`dist/${required} is missing`);
  }
  log('artifact scan: no developer-only hosts; shell + robots + sitemap present');
}

function main() {
  const { env: loaded, files } = loadProductionEnv();
  const env = {
    ...loaded,
    NODE_ENV: 'production',
    EXPO_NO_DOTENV: '1',
  };
  if (!env.NODE_EXTRA_CA_CERTS && existsSync(LOCAL_CA)) {
    env.NODE_EXTRA_CA_CERTS = LOCAL_CA;
    log(`using local rehearsal CA: ${relative(ROOT, LOCAL_CA)}`);
  }

  assertProductionEnv(env);
  log(`env files: ${files.length ? files.map((f) => relative(ROOT, f)).join(', ') : '(process env only)'}`);
  log(`resolved: ${JSON.stringify(describeProductionEnv(env))}`);
  if (existsSync(join(ROOT, '.env.local'))) {
    log('.env.local exists but is IGNORED (EXPO_NO_DOTENV=1)');
  }

  if (process.argv.includes('--check')) {
    log('env check passed');
    return;
  }

  if (!existsSync(EXPO_CLI)) fail(`Expo CLI not found at ${EXPO_CLI} (run npm install)`);

  log('cleaning dist/');
  rmSync(DIST, { recursive: true, force: true });

  log('expo export --platform web');
  run(process.execPath, [EXPO_CLI, 'export', '--platform', 'web'], env);

  log('SEO postbuild');
  run(process.execPath, [join(ROOT, 'scripts', 'generate-web-seo.mjs')], env);

  scanArtifact();
  const filesCount = walkFiles(DIST).length;
  log(`done: ${filesCount} files in dist/`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
