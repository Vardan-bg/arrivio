#!/usr/bin/env node
/**
 * Localize internal-testing release notes for the current app release.
 *
 * Usage:
 *   node scripts/play-store-release-notes.mjs --dry-run
 *   node scripts/play-store-release-notes.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { createSign } from 'node:crypto';
import { join } from 'node:path';

const PACKAGE = 'com.tanches.attndio';
const ROOT = process.cwd();
const KEY_PATH = process.env.PLAY_SERVICE_ACCOUNT_JSON || join(ROOT, '.tmp', 'play-service-account.json');
const TRANSLATIONS = join(ROOT, '.tmp', 'play-store', 'store-listing-translations.json');
const BASE = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}`;
const SOURCE =
  'First internal build. Queues, appointment booking, event check-in, staff tools and multilingual UI.';

function b64url(value) {
  return Buffer.from(value).toString('base64url');
}

function envFile(path) {
  const values = {};
  try {
    for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      values[line.slice(0, eq).trim()] = line
        .slice(eq + 1)
        .trim()
        .replace(/^"(.*)"$/, '$1');
    }
  } catch {
    /* optional */
  }
  return values;
}

function googleKey() {
  if (process.env.GOOGLE_TRANSLATE_API_KEY) return process.env.GOOGLE_TRANSLATE_API_KEY;
  const local = envFile(join(ROOT, 'backend', '.env.local'));
  const base = envFile(join(ROOT, 'backend', '.env'));
  return local.GOOGLE_TRANSLATE_API_KEY ?? base.GOOGLE_TRANSLATE_API_KEY ?? '';
}

async function accessToken() {
  const sa = JSON.parse(readFileSync(KEY_PATH, 'utf8'));
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/androidpublisher',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  );
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const assertion = `${header}.${claim}.${signer.sign(sa.private_key).toString('base64url')}`;
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(`token ${response.status}: ${JSON.stringify(body)}`);
  return body.access_token;
}

async function api(token, method, path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) throw new Error(`${method} ${path} -> ${response.status} ${text.slice(0, 700)}`);
  return data;
}

async function translate(key, target, text) {
  const response = await fetch(
    `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: [text], target, format: 'text', source: 'en' }),
    },
  );
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`translate ${target} ${response.status}: ${JSON.stringify(body).slice(0, 300)}`);
  return body.data.translations[0].translatedText
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const rows = JSON.parse(readFileSync(TRANSLATIONS, 'utf8'));
  const key = googleKey();
  if (!key) throw new Error('GOOGLE_TRANSLATE_API_KEY is required');
  const token = await accessToken();
  const edit = await api(token, 'POST', '/edits');
  const editId = edit.id;
  const track = await api(token, 'GET', `/edits/${editId}/tracks/internal`);
  console.log(JSON.stringify(track, null, 2));
  if (dryRun) {
    await api(token, 'DELETE', `/edits/${editId}`);
    return;
  }
  const notes = [{ language: 'en-US', text: SOURCE }];
  for (const row of rows) {
    if (row.locale === 'en-US') continue;
    const text = await translate(key, row.locale, SOURCE);
    notes.push({ language: row.locale, text });
    process.stdout.write(`${row.locale} `);
  }
  process.stdout.write('\n');
  const releases = (track.releases ?? []).map((release) => ({
    ...release,
    releaseNotes: notes,
  }));
  await api(token, 'PUT', `/edits/${editId}/tracks/internal`, { track: 'internal', releases });
  await api(token, 'POST', `/edits/${editId}:commit`);
  console.log('release notes localized');
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
