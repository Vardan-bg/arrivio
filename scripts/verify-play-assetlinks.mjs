#!/usr/bin/env node
/**
 * Verify the deployed Android App Links statement.
 *
 * Usage:
 *   npm run verify:play-assetlinks
 *   npm run verify:play-assetlinks -- --sha256=AA:BB:...
 *
 * The expected Play App Signing fingerprint is read from `--sha256` or
 * `PLAY_APP_SIGNING_SHA256`. Without it the script still checks the package,
 * JSON content type and that at least one fingerprint is published.
 */
import { readFileSync } from 'node:fs';

const app = JSON.parse(readFileSync('app.json', 'utf8'));
const packageName = app.expo?.android?.package;
const url =
  process.argv.find((value) => value.startsWith('--url='))?.slice('--url='.length) ??
  'https://attnd.io/.well-known/assetlinks.json';
const expected = (
  process.argv.find((value) => value.startsWith('--sha256='))?.slice('--sha256='.length) ??
  process.env.PLAY_APP_SIGNING_SHA256 ??
  ''
)
  .trim()
  .toUpperCase();

if (!packageName) {
  console.error('app.json is missing expo.android.package');
  process.exit(1);
}

const response = await fetch(url, { headers: { accept: 'application/json' } });
const contentType = response.headers.get('content-type') ?? '';
const text = await response.text();
if (!response.ok) {
  console.error(`${url} -> ${response.status}`);
  process.exit(1);
}
if (!contentType.includes('application/json')) {
  console.error(`${url} -> unexpected content-type: ${contentType}`);
  process.exit(1);
}

let entries;
try {
  entries = JSON.parse(text);
} catch {
  console.error(`${url} -> invalid JSON`);
  process.exit(1);
}
if (!Array.isArray(entries)) {
  console.error('assetlinks payload is not an array');
  process.exit(1);
}
const target = entries.find(
  (entry) => entry?.target?.namespace === 'android_app' && entry?.target?.package_name === packageName,
);
if (!target) {
  console.error(`No android_app target for ${packageName}`);
  process.exit(1);
}
const fingerprints = (target.target.sha256_cert_fingerprints ?? []).map((value) =>
  String(value).toUpperCase(),
);
if (fingerprints.length === 0) {
  console.error('No sha256_cert_fingerprints published');
  process.exit(1);
}
if (expected && !fingerprints.includes(expected)) {
  console.error(`Play App Signing fingerprint not published.\nExpected: ${expected}\nFound:\n${fingerprints.join('\n')}`);
  process.exit(1);
}
console.log(`OK ${packageName}`);
for (const fingerprint of fingerprints) console.log(`  ${fingerprint}`);
if (!expected) {
  console.log('Set PLAY_APP_SIGNING_SHA256 or pass --sha256=... after the first Play upload.');
}
