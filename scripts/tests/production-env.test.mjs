import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import {
  findPrivateUrl,
  isPrivateHost,
  isPublicHttpsUrl,
  loadProductionEnv,
  parseEnv,
  validateProductionEnv,
} from '../production-env.mjs';

const validEnv = {
  EXPO_PUBLIC_SITE_URL: 'https://attnd.io',
  EXPO_PUBLIC_API_URL: 'https://api.attnd.io',
  EXPO_PUBLIC_SUPABASE_URL: 'https://supabase.attnd.io',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
  EXPO_PUBLIC_PAYMENT_PROVIDER: 'vpos-live',
};

describe('parseEnv', () => {
  it('parses comments, quotes and inline equals signs', () => {
    assert.deepEqual(parseEnv(['# comment', 'A=1', 'B="two words"', 'C=x=y', ''].join('\n')), {
      A: '1',
      B: 'two words',
      C: 'x=y',
    });
  });
});

describe('isPublicHttpsUrl', () => {
  for (const url of [
    'https://attnd.io',
    'https://api.attnd.io',
    'https://example.supabase.co',
  ]) {
    it(`accepts ${url}`, () => assert.equal(isPublicHttpsUrl(url), true));
  }
  for (const url of [
    'http://attnd.io',
    'https://localhost:3000',
    'https://127.0.0.1',
    'https://127.0.0.2',
    'https://10.0.0.4',
    'https://192.168.0.10',
    'https://172.20.1.2',
    'https://169.254.10.1',
    'https://100.100.100.100',
    'https://100.64.1.1',
    'https://[fc00::1]',
    'https://[fd12:3456::1]',
    'https://[fe80::1]',
    'https://[::ffff:10.0.0.4]',
    'https://pc.tail45dfdb.ts.net',
    'https://box.tailscale.net',
    'https://x.local',
    'https://svc.internal',
    'https://intranet',
    '',
  ]) {
    it(`rejects ${url || '(empty)'}`, () => assert.equal(isPublicHttpsUrl(url), false));
  }
  it('accepts a public IPv6 origin', () => {
    assert.equal(isPublicHttpsUrl('https://[2606:4700:4700::1111]'), true);
  });
});

describe('private host detection', () => {
  it('flags CGNAT, loopback and IPv6 private ranges', () => {
    for (const host of [
      '100.64.0.1',
      '100.127.255.254',
      '127.5.5.5',
      '[fc00::1]',
      '[fe80::1]',
      'api.internal',
      'api.tailscale.net',
    ]) {
      assert.equal(isPrivateHost(host), true, host);
    }
    assert.equal(isPrivateHost('api.attnd.io'), false);
  });

  it('finds a private URL in rendered data', () => {
    assert.equal(
      findPrivateUrl('<a href="https://100.100.100.100/health">x</a>'),
      'https://100.100.100.100/health',
    );
    assert.equal(findPrivateUrl('https://api.attnd.io/ok'), null);
  });
});

describe('validateProductionEnv', () => {
  it('accepts a complete production env', () => {
    assert.deepEqual(validateProductionEnv(validEnv), []);
  });

  it('rejects the sandbox client provider', () => {
    assert.match(
      validateProductionEnv({ ...validEnv, EXPO_PUBLIC_PAYMENT_PROVIDER: 'vpos-test' }).join('\n'),
      /not deployable/,
    );
  });

  it('accepts disabled for a free-only launch', () => {
    assert.deepEqual(
      validateProductionEnv({ ...validEnv, EXPO_PUBLIC_PAYMENT_PROVIDER: 'disabled' }),
      [],
    );
  });

  it('rejects missing/HTTP/private origins and missing keys', () => {
    const errors = validateProductionEnv({
      EXPO_PUBLIC_SITE_URL: 'http://localhost:8081',
      EXPO_PUBLIC_API_URL: 'https://pc.tail45dfdb.ts.net:3000',
      EXPO_PUBLIC_SUPABASE_URL: '',
      EXPO_PUBLIC_PAYMENT_PROVIDER: 'vpos-live',
    }).join('\n');
    assert.match(errors, /EXPO_PUBLIC_SITE_URL must be a public HTTPS origin/);
    assert.match(errors, /EXPO_PUBLIC_API_URL must be a public HTTPS origin/);
    assert.match(errors, /EXPO_PUBLIC_SUPABASE_URL is required/);
    assert.match(errors, /EXPO_PUBLIC_SUPABASE_ANON_KEY is required/);
  });

  it('rejects the mock provider unless the local rehearsal opt-out is explicit', () => {
    assert.match(
      validateProductionEnv({ ...validEnv, EXPO_PUBLIC_PAYMENT_PROVIDER: 'mock' }).join('\n'),
      /not deployable/,
    );
    assert.deepEqual(
      validateProductionEnv({
        ...validEnv,
        EXPO_PUBLIC_PAYMENT_PROVIDER: 'mock',
        PRODUCTION_ALLOW_MOCK_PAYMENTS: '1',
      }),
      [],
    );
  });

  it('rejects path prefixes and a shared API/site host', () => {
    const errors = validateProductionEnv({
      ...validEnv,
      EXPO_PUBLIC_SUPABASE_URL: 'https://supabase.attnd.io/rest/v1',
      EXPO_PUBLIC_API_URL: 'https://attnd.io',
    }).join('\n');
    assert.match(errors, /must not contain a path/);
    assert.match(errors, /points at the site origin/);
  });
});

describe('loadProductionEnv', () => {
  it('reads only production files and lets process env win', () => {
    const root = mkdtempSync(join(tmpdir(), 'attndio-prod-env-'));
    writeFileSync(
      join(root, '.env.production'),
      'EXPO_PUBLIC_SITE_URL=https://attnd.io\nEXPO_PUBLIC_API_URL=https://api.attnd.io\n',
    );
    writeFileSync(join(root, '.env.production.local'), 'EXPO_PUBLIC_API_URL=https://api2.attnd.io\n');
    writeFileSync(join(root, '.env.local'), 'EXPO_PUBLIC_API_URL=http://pc.tail45dfdb.ts.net:3000\n');
    writeFileSync(join(root, '.env'), 'EXPO_PUBLIC_API_URL=http://localhost:3000\n');

    const { env, files } = loadProductionEnv({
      root,
      base: { EXPO_PUBLIC_SITE_URL: 'https://override.attnd.io' },
    });
    assert.deepEqual(
      files.map((file) => file.split(/[\\/]/).pop()),
      ['.env.production', '.env.production.local'],
    );
    assert.equal(env.EXPO_PUBLIC_API_URL, 'https://api2.attnd.io');
    assert.equal(env.EXPO_PUBLIC_SITE_URL, 'https://override.attnd.io');
    assert.ok(!JSON.stringify(env).includes('tail45dfdb'));
    assert.ok(!JSON.stringify(env).includes('localhost'));
  });
});
