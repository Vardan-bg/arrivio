#!/usr/bin/env node
/**
 * Verify the committed Play Store listing: localized titles/descriptions and
 * image counts per locale.
 *
 * Usage:
 *   node scripts/play-store-verify-listing.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createSign } from 'node:crypto';
import { join } from 'node:path';

const PACKAGE = 'com.tanches.attndio';
const ROOT = process.cwd();
const KEY_PATH = process.env.PLAY_SERVICE_ACCOUNT_JSON || join(ROOT, '.tmp', 'play-service-account.json');
const OUT = join(ROOT, '.tmp', 'play-store', 'verification.json');
const BASE = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}`;

function b64url(value) {
  return Buffer.from(value).toString('base64url');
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

async function api(token, method, path) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status === 204) return null;
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) throw new Error(`${method} ${path} -> ${response.status} ${text.slice(0, 500)}`);
  return data;
}

async function main() {
  const token = await accessToken();
  const edit = await api(token, 'POST', '/edits');
  const editId = edit.id;
  const listings = (await api(token, 'GET', `/edits/${editId}/listings`))?.listings ?? [];
  const rows = [];
  for (const listing of listings) {
    const language = listing.language;
    const phone = (await api(token, 'GET', `/edits/${editId}/listings/${encodeURIComponent(language)}/phoneScreenshots`))
      ?.images ?? [];
    const feature = (await api(token, 'GET', `/edits/${editId}/listings/${encodeURIComponent(language)}/featureGraphic`))
      ?.images ?? [];
    rows.push({
      language,
      title: listing.title,
      titleLength: listing.title?.length ?? 0,
      shortLength: listing.shortDescription?.length ?? 0,
      fullLength: listing.fullDescription?.length ?? 0,
      phoneScreenshots: phone.length,
      featureGraphics: feature.length,
    });
  }
  writeFileSync(OUT, `${JSON.stringify(rows, null, 2)}\n`);
  for (const row of rows) {
    console.log(
      `${row.language}\t${row.title}\t${row.titleLength}/30\t${row.shortLength}/80\t${row.fullLength}/4000\tphones=${row.phoneScreenshots}\tfeature=${row.featureGraphics}`,
    );
  }
  console.log(`Saved ${OUT}`);
  await api(token, 'DELETE', `/edits/${editId}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
