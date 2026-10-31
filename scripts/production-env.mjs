#!/usr/bin/env node
/**
 * Production environment contract for the static web build.
 *
 * Expo loads `.env.production.local`, `.env.local`, `.env.production`, `.env`
 * for `NODE_ENV=production` — so a stale developer `.env.local` silently wins
 * over the production file. `scripts/build-web-production.mjs` therefore runs
 * the export with `EXPO_NO_DOTENV=1` and loads exactly the files below itself:
 *
 *   .env.production        committed template / non-secret defaults
 *   .env.production.local  per-machine or CI overrides (gitignored)
 *   process.env            wins over both (CI/host secret store)
 *
 * The dev files (`.env`, `.env.local`, `backend/.env*`) are never read.
 *
 * Usage:
 *   node scripts/production-env.mjs check   # validate resolved production env
 *   node scripts/production-env.mjs show    # print resolved public values
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Highest priority last; process.env is merged on top of these. */
export const PRODUCTION_ENV_FILES = ['.env.production', '.env.production.local'];

/** Parse a dotenv file without pulling in dotenv (keeps this script tiny). */
export function parseEnv(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

/**
 * Resolve the production env. Only the production files are read; the merge
 * order is file precedence then the current process env (host/CI wins).
 */
export function loadProductionEnv({ root = ROOT, base = process.env } = {}) {
  const files = PRODUCTION_ENV_FILES.map((name) => join(root, name)).filter((file) =>
    existsSync(file),
  );
  const fromFiles = files.reduce((acc, file) => ({ ...acc, ...parseEnv(readFileSync(file, 'utf8')) }), {});
  return { env: { ...fromFiles, ...base }, files };
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]', '::1']);
const PRIVATE_IPV4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/;
const PRIVATE_SUFFIXES = ['.local', '.localhost', '.internal', '.ts.net', '.tailscale.net'];

/** True when `raw` is an HTTPS URL a public deployment may bake into the app. */
export function isPublicHttpsUrl(raw) {
  if (!raw) return false;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  if (LOOPBACK_HOSTS.has(host) || PRIVATE_IPV4.test(host)) return false;
  if (PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix))) return false;
  if (host === 'host.docker.internal') return false;
  return true;
}

function urlPath(raw) {
  try {
    return new URL(raw).pathname.replace(/\/$/, '');
  } catch {
    return null;
  }
}

/**
 * Validate the production build env. Returns human-readable problems; an empty
 * array means the static export may be produced.
 */
export function validateProductionEnv(env) {
  const errors = [];
  const required = (key) => {
    if (!env[key]?.trim()) errors.push(`${key} is required for a production build`);
    return env[key]?.trim() ?? '';
  };

  const site = required('EXPO_PUBLIC_SITE_URL');
  const api = required('EXPO_PUBLIC_API_URL');
  const supabase = required('EXPO_PUBLIC_SUPABASE_URL');
  required('EXPO_PUBLIC_SUPABASE_ANON_KEY');

  for (const [key, value, label] of [
    ['EXPO_PUBLIC_SITE_URL', site, 'public site origin'],
    ['EXPO_PUBLIC_API_URL', api, 'backend API origin'],
    ['EXPO_PUBLIC_SUPABASE_URL', supabase, 'Supabase origin'],
  ]) {
    if (!value) continue;
    if (!isPublicHttpsUrl(value)) {
      errors.push(
        `${key} must be a public HTTPS origin (${label}); got "${value}". ` +
          'localhost, private IPs, Tailscale hosts and plain HTTP are rejected.',
      );
      continue;
    }
    if (urlPath(value)) {
      errors.push(`${key} must not contain a path; got "${value}".`);
    }
  }

  const provider = required('EXPO_PUBLIC_PAYMENT_PROVIDER');
  if (provider && provider !== 'vpos-live') {
    if (provider === 'mock' && env.PRODUCTION_ALLOW_MOCK_PAYMENTS === '1') {
      // Explicit local-preview opt-out only (scripts/production-like/README).
    } else {
      errors.push(
        `EXPO_PUBLIC_PAYMENT_PROVIDER="${provider}" is not deployable. ` +
          'Use vpos-live for a production artifact (the backend may run disabled for free-only). ' +
          'Set PRODUCTION_ALLOW_MOCK_PAYMENTS=1 only for a local production rehearsal.',
      );
    }
  }

  if (site && api) {
    try {
      const siteHost = new URL(site).hostname.replace(/^www\./, '');
      const apiHost = new URL(api).hostname;
      if (siteHost === apiHost) {
        errors.push(
          `EXPO_PUBLIC_API_URL points at the site origin (${apiHost}); ` +
            'the API needs its own origin/host in production.',
        );
      }
    } catch {
      /* already reported by isPublicHttpsUrl */
    }
  }

  return errors;
}

export function assertProductionEnv(env = loadProductionEnv().env) {
  const errors = validateProductionEnv(env);
  if (errors.length) {
    throw new Error(
      ['Production environment is not deployable:', ...errors.map((e) => `  - ${e}`)].join('\n') +
        '\nSee .env.production.example and docs/PRODUCTION_REHEARSAL.md.',
    );
  }
  return env;
}

/** Non-secret summary for logs and the `show` command. */
export function describeProductionEnv(env) {
  return {
    site: env.EXPO_PUBLIC_SITE_URL,
    api: env.EXPO_PUBLIC_API_URL,
    supabase: env.EXPO_PUBLIC_SUPABASE_URL,
    paymentProvider: env.EXPO_PUBLIC_PAYMENT_PROVIDER,
    siteUrlGuard: env.SEO_ALLOW_DEV_SITE_URL === '1' ? 'dev-opt-out' : 'enforced',
  };
}

const isMain =
  process.argv[1] && fileURLToPath(import.meta.url) === join(process.cwd(), process.argv[1]);
if (isMain || process.argv[1]?.endsWith('production-env.mjs')) {
  const command = process.argv[2] ?? 'check';
  const { env, files } = loadProductionEnv();
  if (command === 'show') {
    console.log(`files: ${files.length ? files.join(' ') : '(none)'}`);
    console.log(JSON.stringify(describeProductionEnv(env), null, 2));
  } else if (command === 'check') {
    try {
      assertProductionEnv(env);
      console.log(`production env ok (${files.length ? files.join(', ') : 'process env only'})`);
      console.log(JSON.stringify(describeProductionEnv(env), null, 2));
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    }
  } else {
    console.error('Usage: node scripts/production-env.mjs <check|show>');
    process.exit(1);
  }
}
