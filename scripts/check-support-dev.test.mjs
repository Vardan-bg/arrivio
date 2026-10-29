import { test } from 'node:test';
import assert from 'node:assert/strict';
import { supportDevWarnings } from './check-support-dev.mjs';

test('identifies missing workspace and disabled bot without requiring ngrok', () => {
  const warnings = supportDevWarnings({});
  assert.ok(warnings.some((message) => message.includes('CRISP_WEBSITE_ID')));
  assert.ok(!warnings.some((message) => message.includes('ngrok')));
});
test('reports missing bot keys by name without printing credential values', () => {
  const warnings = supportDevWarnings({
    CRISP_WEBSITE_ID: 'workspace',
    CRISP_BOT_MODE: 'live',
    CRISP_WEBHOOK_KEY: 'secret',
  }).join(' ');
  assert.ok(warnings.includes('CRISP_TOKEN_KEY'));
  assert.ok(warnings.includes('CRISP_WEBHOOK_KEY'));
  assert.ok(!warnings.includes('secret'));
});
test('complete bot settings only need a webhook reachability reminder', () => {
  const warnings = supportDevWarnings({
    CRISP_WEBSITE_ID: 'workspace',
    CRISP_BOT_MODE: 'pilot',
    CRISP_TOKEN_IDENTIFIER: 'id',
    CRISP_TOKEN_KEY: 'key',
    CRISP_WEBHOOK_KEY: 'x'.repeat(32),
    CRISP_BOT_ENCRYPTION_KEY: 'y'.repeat(32),
  });
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].includes('webhook-only relay'));
});
