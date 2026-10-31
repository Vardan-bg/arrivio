import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  DEEP_LINK_PATHS,
  isSha256Fingerprint,
  validateAasa,
  validateAssetlinks,
  validateHeaders,
} from '../lib/deep-links.mjs';

const root = process.cwd();
const app = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')).expo;
const bundleId = app.ios.bundleIdentifier;
const packageName = app.android.package;
const fingerprint =
  'D8:F7:7E:DE:0D:55:E8:2E:D2:9B:2E:F4:02:6A:33:A8:D2:1E:33:01:3F:11:44:21:89:D0:06:57:96:80:1E:6C';

test('accepts a complete AASA document', () => {
  const result = validateAasa(
    {
      applinks: {
        details: [{ appIDs: [`A1B2C3D4E5.${bundleId}`], components: [{ '/': '*' }] }],
      },
    },
    { bundleId },
  );
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.blockers, []);
});

test('reports the Apple Team ID placeholder without inventing an error', () => {
  const result = validateAasa(
    {
      applinks: {
        details: [
          {
            appIDs: [`REPLACE_WITH_APPLE_TEAM_ID.${bundleId}`],
            components: [{ '/': '*' }],
          },
        ],
      },
    },
    { bundleId },
  );
  assert.deepEqual(result.errors, []);
  assert.equal(result.blockers.length, 1);
  assert.match(result.blockers[0], /Apple Team ID/);
});

test('rejects a malformed or mismatched Apple app ID', () => {
  for (const appId of ['SHORT.com.example.other', `A1B2C3D4E5.com.example.other`]) {
    const result = validateAasa(
      { applinks: { details: [{ appIDs: [appId], components: [{ '/': '*' }] }] } },
      { bundleId },
    );
    assert.ok(result.errors.length > 0, appId);
  }
});

test('requires a catch-all component', () => {
  const result = validateAasa(
    {
      applinks: {
        details: [{ appIDs: [`A1B2C3D4E5.${bundleId}`], components: [{ '/': '/queues/*' }] }],
      },
    },
    { bundleId },
  );
  assert.ok(result.errors.some((message) => message.includes('catch-all')));
});

test('accepts a valid assetlinks entry and warns about the single certificate', () => {
  const result = validateAssetlinks(
    [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: packageName,
          sha256_cert_fingerprints: [fingerprint],
        },
      },
    ],
    { packageName },
  );
  assert.deepEqual(result.errors, []);
  assert.equal(result.warnings.length, 1);
});

test('rejects invalid fingerprints and package mismatches', () => {
  const result = validateAssetlinks(
    [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'com.example.other',
          sha256_cert_fingerprints: ['D8:F7'],
        },
      },
    ],
    { packageName },
  );
  assert.ok(result.errors.some((message) => message.includes('package_name')));
  assert.ok(result.errors.some((message) => message.includes('SHA-256')));
  assert.equal(isSha256Fingerprint(fingerprint), true);
});

test('reports a Play signing placeholder as a blocker', () => {
  const result = validateAssetlinks(
    [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: packageName,
          sha256_cert_fingerprints: ['REPLACE_WITH_PLAY_APP_SIGNING_SHA256'],
        },
      },
    ],
    { packageName },
  );
  assert.equal(result.errors.length, 0);
  assert.equal(result.blockers.length, 1);
});

test('_headers must serve both verification files as JSON', () => {
  const headers = `/${DEEP_LINK_PATHS.aasa.slice(1)}
  Content-Type: application/json
/${DEEP_LINK_PATHS.assetlinks.slice(1)}
  Content-Type: application/json
`;
  assert.deepEqual(validateHeaders(headers).errors, []);
  assert.ok(
    validateHeaders(headers.replace(/application\/json/g, 'application/octet-stream')).errors
      .length >= 2,
  );
});

test('the committed verification files are structurally valid', () => {
  const headers = readFileSync(join(root, 'public', '_headers'), 'utf8');
  const aasa = JSON.parse(
    readFileSync(join(root, 'public', '.well-known/apple-app-site-association'), 'utf8'),
  );
  const assetlinks = JSON.parse(
    readFileSync(join(root, 'public', '.well-known/assetlinks.json'), 'utf8'),
  );

  assert.deepEqual(validateHeaders(headers).errors, []);
  const aasaResult = validateAasa(aasa, { bundleId });
  assert.deepEqual(aasaResult.errors, []);
  const assetlinksResult = validateAssetlinks(assetlinks, { packageName });
  assert.deepEqual(assetlinksResult.errors, []);
});
