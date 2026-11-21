#!/usr/bin/env node
/**
 * Upload an AAB to the internal testing track as a draft release.
 *
 * Usage:
 *   node scripts/play-store-upload-bundle.mjs path/to/app.aab "1.0.0 (4) – internal testing"
 */
import { readFileSync } from 'node:fs';
import { createSign } from 'node:crypto';
import { join } from 'node:path';

const PACKAGE = 'com.tanches.attndio';
const ROOT = process.cwd();
const KEY_PATH = process.env.PLAY_SERVICE_ACCOUNT_JSON || join(ROOT, '.tmp', 'play-service-account.json');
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

async function uploadBundle(token, editId, path) {
  const response = await fetch(`${UPLOAD}/edits/${editId}/bundles?uploadType=media`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/octet-stream',
    },
    body: readFileSync(path),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`bundle upload -> ${response.status} ${text.slice(0, 700)}`);
  return JSON.parse(text);
}

async function main() {
  const aab = process.argv[2];
  const name = process.argv[3] || '1.0.0 – internal testing';
  if (!aab) throw new Error('usage: upload-bundle.mjs <aab> [release name]');
  const token = await accessToken();
  const edit = await api(token, 'POST', '/edits');
  const editId = edit.id;
  const bundle = await uploadBundle(token, editId, aab);
  const versionCode = String(bundle.versionCode);
  const oldTrack = await api(token, 'GET', `/edits/${editId}/tracks/internal`);
  const notes = oldTrack?.releases?.[0]?.releaseNotes ?? [
    {
      language: 'en-US',
      text: 'First internal build. Queues, appointment booking, event check-in, staff tools and multilingual UI.',
    },
  ];
  await api(token, 'PUT', `/edits/${editId}/tracks/internal`, {
    track: 'internal',
    releases: [
      {
        name,
        versionCodes: [versionCode],
        releaseNotes: notes,
        status: 'draft',
      },
    ],
  });
  await api(token, 'POST', `/edits/${editId}:commit`);
  console.log(`uploaded versionCode ${versionCode} as draft`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
