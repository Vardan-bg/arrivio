import { describe, expect, it } from 'vitest';

import {
  isPublicHttpsUrl,
  productionConfigIssues,
  type ProductionConfigInput,
} from '../src/lib/production-config';

const valid: ProductionConfigInput = {
  nodeEnv: 'production',
  publicApiUrl: 'https://api.attnd.io',
  appWebUrl: 'https://attnd.io',
  corsOrigin: 'https://attnd.io,https://www.attnd.io',
  paymentMode: 'disabled',
  emailProvider: 'none',
  emailSandboxFallback: false,
  ameriaTestOverride: false,
  attendanceEncryptionKey: 'stable-key',
  attendanceEncryptionKeyDedicated: true,
  databaseUrl: 'postgresql://postgres:secret@db.attnd.io:5432/postgres',
  supabaseUrl: 'https://supabase.attnd.io',
  discoveryEnabled: false,
  trustProxyConfigured: true,
  trustProxy: 1,
  bodyLimitBytes: 1024 * 1024,
  sentryDsn: 'https://public@o1.ingest.sentry.io/1',
  envFiles: ['.env.production.local'],
};

describe('isPublicHttpsUrl', () => {
  it.each([
    'https://attnd.io',
    'https://api.attnd.io',
    'https://rovtsngskplyehdcfarr.supabase.co',
  ])('accepts %s', (url) => {
    expect(isPublicHttpsUrl(url)).toBe(true);
  });

  it.each([
    'http://attnd.io',
    'https://localhost:3000',
    'https://127.0.0.1',
    'https://127.0.0.2',
    'https://10.0.0.5',
    'https://192.168.1.20',
    'https://172.20.0.1',
    'https://169.254.1.1',
    'https://100.100.100.100',
    'https://100.64.0.1',
    'https://[fc00::1]',
    'https://[fd12:3456::1]',
    'https://[fe80::1]',
    'https://[::ffff:10.0.0.5]',
    'https://pc.tail45dfdb.ts.net',
    'https://box.tailscale.net',
    'https://app.local',
    'https://svc.internal',
    'https://intranet',
    'not-a-url',
  ])('rejects %s', (url) => {
    expect(isPublicHttpsUrl(url)).toBe(false);
  });

  it('still accepts a public IPv6 origin', () => {
    expect(isPublicHttpsUrl('https://[2606:4700:4700::1111]')).toBe(true);
  });
});

describe('productionConfigIssues', () => {
  it('accepts a complete production configuration', () => {
    expect(productionConfigIssues(valid)).toEqual([]);
  });

  it('skips validation outside production', () => {
    expect(productionConfigIssues({ ...valid, nodeEnv: 'development' })).toEqual([]);
  });

  it('rejects dev origins', () => {
    const issues = productionConfigIssues({
      ...valid,
      publicApiUrl: 'http://localhost:3000',
      appWebUrl: 'http://pc.tail45dfdb.ts.net:8081',
    });
    expect(issues.join('\n')).toMatch(/PUBLIC_API_URL must be a public HTTPS/);
    expect(issues.join('\n')).toMatch(/APP_WEB_URL must be a public HTTPS/);
  });

  it('rejects wildcard CORS', () => {
    expect(productionConfigIssues({ ...valid, corsOrigin: '*' }).join('\n')).toMatch(
      /CORS_ORIGIN=\*/,
    );
  });

  it('rejects a non-HTTPS CORS entry', () => {
    expect(
      productionConfigIssues({ ...valid, corsOrigin: 'https://attnd.io,http://localhost:8081' }).join(
        '\n',
      ),
    ).toMatch(/CORS_ORIGIN entry "http:\/\/localhost:8081"/);
  });

  it('rejects the mock payment provider and sandbox amount override', () => {
    const issues = productionConfigIssues({
      ...valid,
      paymentMode: 'mock',
      ameriaTestOverride: true,
    }).join('\n');
    expect(issues).toMatch(/PAYMENT_PROVIDER=mock/);
    expect(issues).toMatch(/AMERIA_TEST_OVERRIDE=true/);
  });

  it('rejects the Resend sandbox redirect', () => {
    expect(
      productionConfigIssues({
        ...valid,
        emailProvider: 'resend',
        emailSandboxFallback: true,
      }).join('\n'),
    ).toMatch(/EMAIL_SANDBOX_FALLBACK=true/);
  });

  it('rejects a missing encryption key and a non-HTTPS Supabase URL', () => {
    const issues = productionConfigIssues({
      ...valid,
      attendanceEncryptionKey: '',
      supabaseUrl: 'http://127.0.0.1:54321',
    }).join('\n');
    expect(issues).toMatch(/ATTENDANCE_ENCRYPTION_KEY is empty/);
    expect(issues).toMatch(/SUPABASE_URL must be an HTTPS origin/);
  });

  it('rejects developer env overlays', () => {
    expect(
      productionConfigIssues({ ...valid, envFiles: ['.env', '.env.local'] }).join('\n'),
    ).toMatch(/developer env files must never participate/);
  });

  it('rejects a local database and the auth-key fallback', () => {
    const issues = productionConfigIssues({
      ...valid,
      databaseUrl: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
      attendanceEncryptionKeyDedicated: false,
    }).join('\n');
    expect(issues).toMatch(/DATABASE_URL points at a local\/private Postgres host/);
    expect(issues).toMatch(/ATTENDANCE_ENCRYPTION_KEY must be set explicitly/);
  });

  it('requires a public origin when discovery is enabled', () => {
    expect(
      productionConfigIssues({
        ...valid,
        discoveryEnabled: true,
        discoverySiteUrl: 'http://localhost:8081',
      }).join('\n'),
    ).toMatch(/DISCOVERY_SITE_URL/);
  });

  it('rejects an API host equal to the web host', () => {
    expect(
      productionConfigIssues({ ...valid, publicApiUrl: 'https://attnd.io/api' }).join('\n'),
    ).toMatch(/same host/);
  });

  it('requires an explicit trusted-proxy decision', () => {
    expect(
      productionConfigIssues({ ...valid, trustProxyConfigured: false }).join('\n'),
    ).toMatch(/TRUST_PROXY is not set/);
  });

  it('rejects blindly trusting every proxy hop', () => {
    expect(productionConfigIssues({ ...valid, trustProxy: true }).join('\n')).toMatch(
      /TRUST_PROXY=true trusts every X-Forwarded-For hop/,
    );
  });

  it('rejects a nonsensical body limit', () => {
    expect(productionConfigIssues({ ...valid, bodyLimitBytes: 0 }).join('\n')).toMatch(
      /BODY_LIMIT_BYTES/,
    );
  });

  it('requires error reporting in production', () => {
    expect(productionConfigIssues({ ...valid, sentryDsn: '' }).join('\n')).toMatch(
      /SENTRY_DSN is empty/,
    );
  });
});
