#!/usr/bin/env node
/**
 * Upload localized Play Store listings (text, feature graphic, phone
 * screenshots) with the Google Play Developer API.
 *
 * Prerequisites:
 * - Google Cloud service account with the Android Publisher API enabled.
 * - The service account email invited in Play Console → Users and permissions
 *   with "Manage store presence" for the app.
 * - JSON key at PLAY_SERVICE_ACCOUNT_JSON or .tmp/play-service-account.json.
 *
 * Usage:
 *   node scripts/play-store-api-upload.mjs --probe
 *   node scripts/play-store-api-upload.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { createSign } from 'node:crypto';
import { join } from 'node:path';

const PACKAGE = 'com.tanches.attndio';
const ROOT = process.cwd();
const KEY_PATH = process.env.PLAY_SERVICE_ACCOUNT_JSON || join(ROOT, '.tmp', 'play-service-account.json');
const TRANSLATIONS = join(ROOT, '.tmp', 'play-store', 'store-listing-translations.json');
const FEATURE_DIR = join(ROOT, '.tmp', 'play-store', 'feature');
const SCREENSHOT_DIR = join(ROOT, '.tmp', 'play-store', 'native-dark');
const BASE = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}`;
const UPLOAD = `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PACKAGE}`;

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
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(`token ${response.status}: ${JSON.stringify(body).slice(0, 500)}`);
  }
  return body.access_token;
}

async function api(token, method, path, body) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const response = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (response.status === 204) return null;
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (response.ok) return data;
    if ([429, 500, 502, 503, 504].includes(response.status) && attempt < 5) {
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
      continue;
    }
    throw new Error(`${method} ${path} -> ${response.status} ${text.slice(0, 700)}`);
  }
  throw new Error(`${method} ${path} -> retries exhausted`);
}

async function uploadImage(token, editId, language, imageType, path) {
  const payload = readFileSync(path);
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const response = await fetch(
      `${UPLOAD}/edits/${encodeURIComponent(editId)}/listings/${encodeURIComponent(language)}/${imageType}?uploadType=media`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'image/png',
        },
        body: payload,
      },
    );
    const text = await response.text();
    if (response.ok) return;
    if ([429, 500, 502, 503, 504].includes(response.status) && attempt < 5) {
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
      continue;
    }
    throw new Error(`upload ${language}/${imageType} -> ${response.status} ${text.slice(0, 500)}`);
  }
  throw new Error(`upload ${language}/${imageType} -> retries exhausted`);
}

async function main() {
  const probe = process.argv.includes('--probe');
  if (!existsSync(KEY_PATH)) throw new Error(`missing service account key: ${KEY_PATH}`);
  const token = await accessToken();
  const edit = await api(token, 'POST', '/edits', {});
  const editId = edit.id;
  console.log(`edit ${editId}`);

  if (probe) {
    const listings = await api(token, 'GET', `/edits/${editId}/listings`);
    console.log(`listings ${Array.isArray(listings?.listings) ? listings.listings.length : 0}`);
    await api(token, 'DELETE', `/edits/${editId}`);
    console.log('probe ok');
    return;
  }

  const rows = JSON.parse(readFileSync(TRANSLATIONS, 'utf8'));
  for (const row of rows) {
    const { locale, appName, short, full } = row;
    await api(token, 'PUT', `/edits/${editId}/listings/${encodeURIComponent(locale)}`, {
      language: locale,
      title: appName,
      shortDescription: short,
      fullDescription: full,
    });
    await api(token, 'DELETE', `/edits/${editId}/listings/${encodeURIComponent(locale)}/phoneScreenshots`);
    for (const file of ['owner.png', 'event.png', 'queue.png', 'ticket.png']) {
      await uploadImage(token, editId, locale, 'phoneScreenshots', join(SCREENSHOT_DIR, locale, file));
    }
    await api(token, 'DELETE', `/edits/${editId}/listings/${encodeURIComponent(locale)}/featureGraphic`);
    await uploadImage(token, editId, locale, 'featureGraphic', join(FEATURE_DIR, `${locale}.png`));
    process.stdout.write(`${locale} `);
  }
  process.stdout.write('\n');
  await api(token, 'POST', `/edits/${editId}:commit`);
  console.log('committed');
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
