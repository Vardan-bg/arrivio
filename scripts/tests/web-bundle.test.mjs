import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkWebBundle } from '../check-web-bundle.mjs';

test('entry budget fails closed and ignores lazy chunks and source maps', () => {
  mkdirSync('.tmp', { recursive: true });
  const root = mkdtempSync(resolve('.tmp/bundle-budget-'));
  const directory = resolve(root, '_expo/static/js/web');
  mkdirSync(directory, { recursive: true });
  try {
    assert.throws(() => checkWebBundle(root), /Missing web entry/);
    writeFileSync(resolve(directory, 'entry-abc.js'), 'small');
    writeFileSync(resolve(directory, 'entry-abc.js.map'), 'x'.repeat(100));
    writeFileSync(resolve(directory, 'lazy-abc.js'), 'x'.repeat(100));
    assert.equal(checkWebBundle(root, 5)[0].bytes, 5);
    assert.throws(() => checkWebBundle(root, 4), /exceeds entry budget/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
