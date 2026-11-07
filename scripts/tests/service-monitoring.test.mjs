import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendResourceHistory, collectServices } from '../service-monitoring.mjs';
test('missing access never claims a connected service', async () => {
  const report = await collectServices({}, () => {
    throw Error('must not call');
  });
  assert.equal(report.services.length, 12);
  assert.ok(report.services.every((s) => s.status === 'unconfigured'));
  assert.ok(
    report.services.every((service) => !['expo', 'crisp', 'cloudflare-dns'].includes(service.id)),
  );
});

test('access-only integrations are not queried or included in the health report', async () => {
  const report = await collectServices(
    {
      EXPO_MONITORING_TOKEN: 'configured',
      CRISP_TOKEN_IDENTIFIER: 'configured',
      CRISP_TOKEN_KEY: 'configured',
    },
    () => {
      throw Error('access-only provider must not be queried');
    },
  );
  assert.ok(
    report.services.every((service) => !['expo', 'crisp', 'cloudflare-dns'].includes(service.id)),
  );
  for (const id of ['servitro', 'r2']) {
    assert.equal(report.services.find((service) => service.id === id)?.status, 'unconfigured');
  }
});
test('authentication failures and network errors do not expose secrets', async () => {
  const report = await collectServices(
    { HEALTHCHECKS_READONLY_API_KEY: 'PRIVATE_KEY', SENTRY_MONITORING_AUTH_TOKEN: 'OTHER_SECRET' },
    async (url) => {
      if (url.includes('healthchecks')) return { ok: false, status: 401 };
      throw Error('OTHER_SECRET');
    },
  );
  const text = JSON.stringify(report);
  assert.ok(!text.includes('PRIVATE_KEY'));
  assert.ok(!text.includes('OTHER_SECRET'));
  assert.equal(report.services.find((s) => s.id === 'healthchecks').code, 'http_401');
  assert.equal(report.services.find((s) => s.id === 'sentry').code, 'request_failed');
});
test('worker failures remain visible independently of successful API access', async () => {
  const report = await collectServices({ HEALTHCHECKS_READONLY_API_KEY: 'test' }, async () => ({
    ok: true,
    json: async () => ({ checks: [{ name: 'reminders', status: 'down', ping_url: 'SECRET_URL' }] }),
  }));
  const service = report.services.find((s) => s.id === 'healthchecks');
  assert.equal(service.status, 'attention');
  assert.equal(service.checks[0].status, 'down');
  assert.ok(!JSON.stringify(report).includes('SECRET_URL'));
});

test('empty endpoint-check lists are not reported as healthy', async () => {
  const report = await collectServices({ HEALTHCHECKS_READONLY_API_KEY: 'test' }, async () => ({
    ok: true,
    json: async () => ({ checks: [] }),
  }));
  assert.equal(report.services.find((s) => s.id === 'healthchecks').status, 'attention');
});

test('separate Resend monitoring key leaves the sending credential untouched', async () => {
  let used;
  const report = await collectServices(
    { RESEND_API_KEY: 'sender', RESEND_MONITORING_API_KEY: 'monitor' },
    async (_url, options) => {
      used = options.headers.Authorization;
      return { ok: true, json: async () => ({ data: [{ name: 'attnd.io', status: 'verified' }] }) };
    },
  );
  assert.equal(used, 'Bearer monitor');
  assert.equal(report.services.find((s) => s.id === 'resend').status, 'connected');
});

test('collects timestamps for external checks and production deployments', async () => {
  const now = new Date('2026-11-07T12:00:00.000Z');
  const report = await collectServices(
    {
      HEALTHCHECKS_READONLY_API_KEY: 'hc',
      UPTIMEROBOT_READONLY_API_KEY: 'ur',
      CLOUDFLARE_MONITORING_API_TOKEN: 'cf',
    },
    async (url) => {
      if (url.includes('healthchecks.io'))
        return {
          ok: true,
          json: async () => ({
            checks: [{ name: 'reminders', status: 'up', last_ping: '2026-11-07T11:58:00Z' }],
          }),
        };
      if (url.includes('getMonitors'))
        return {
          ok: true,
          json: async () => ({
            stat: 'ok',
            monitors: [{ friendly_name: 'API', status: 2, last_check_time: now.getTime() / 1000 }],
          }),
        };
      if (url.includes('/pages/projects/'))
        return {
          ok: true,
          json: async () => ({
            success: true,
            result: {
              canonical_deployment: {
                created_on: '2026-11-07T11:30:00Z',
                latest_stage: { status: 'success', ended_on: '2026-11-07T11:31:00Z' },
              },
            },
          }),
        };
      throw new Error('unexpected provider URL');
    },
    now,
  );
  const services = Object.fromEntries(report.services.map((service) => [service.id, service]));
  assert.equal(services.healthchecks.checks[0].lastPing, '2026-11-07T11:58:00Z');
  assert.equal(services.uptimerobot.checks[0].lastCheckAt, now.toISOString());
  assert.equal(services.healthchecks.usageCheckedAt, now.toISOString());
  assert.equal(services.uptimerobot.usageCheckedAt, now.toISOString());
  assert.equal(services['cloudflare-pages'].latestDeploymentStatus, 'success');
  assert.equal(services['cloudflare-pages'].latestDeploymentAt, '2026-11-07T11:31:00Z');
});

test('resource history is bounded to the last day and newest 720 samples', () => {
  const now = Date.parse('2026-11-07T12:00:00Z');
  const previous = Array.from({ length: 800 }, (_, index) => ({
    at: new Date(now - (800 - index) * 60_000).toISOString(),
    cpuLoad1: index,
  }));
  const history = appendResourceHistory(
    previous,
    { at: new Date(now).toISOString(), cpuLoad1: 1 },
    now,
  );
  assert.equal(history.length, 720);
  assert.equal(history.at(-1).at, new Date(now).toISOString());
  assert.ok(history.every((point) => Date.parse(point.at) >= now - 24 * 60 * 60_000));
});

test('resource history keeps allowlisted service usage and drops malformed cached samples', () => {
  const now = Date.parse('2026-11-07T12:00:00Z');
  const previous = [
    { at: new Date(now - 120_000).toISOString(), usage: { r2Storage: 100, pagesBuilds: 2 } },
    { at: new Date(now - 60_000).toISOString(), usage: { privateMetric: 999 } },
  ];
  const history = appendResourceHistory(
    previous,
    { at: new Date(now).toISOString(), usage: { r2Storage: 200 } },
    now,
  );
  assert.equal(history.length, 2);
  assert.deepEqual(history[0].usage, { r2Storage: 100, pagesBuilds: 2 });
  assert.deepEqual(history[1].usage, { r2Storage: 200 });
});

test('collects quota usage and provisioned VPS capacity without returning provider payloads', async () => {
  const now = new Date('2026-11-07T12:00:00.000Z');
  const env = {
    CLOUDFLARE_MONITORING_API_TOKEN: 'cf-secret',
    RESEND_MONITORING_API_KEY: 'resend-secret',
    SENTRY_MONITORING_AUTH_TOKEN: 'sentry-secret',
    SERVITRO_API_TOKEN: 'servitro-secret',
  };
  const report = await collectServices(
    env,
    async (url) => {
      if (url.includes('/pages/projects/attndio/deployments'))
        return {
          ok: true,
          json: async () => ({
            success: true,
            result: [
              { created_on: '2026-11-07T11:00:00Z' },
              { created_on: '2026-10-31T23:59:00Z' },
            ],
            result_info: { total_pages: 1 },
          }),
        };
      if (url.includes('/pages/projects/attndio'))
        return {
          ok: true,
          json: async () => ({
            success: true,
            result: {
              canonical_deployment: {
                created_on: '2026-11-07T11:00:00Z',
                latest_stage: { status: 'success' },
              },
            },
          }),
        };
      if (url.includes('sentry.io') && url.includes('/issues/'))
        return { ok: true, json: async () => [] };
      if (url.includes('sentry.io'))
        return {
          ok: true,
          json: async () => ({
            groups: [
              { by: { category: 'error' }, totals: { 'sum(quantity)': 8 } },
              { by: { category: 'span' }, totals: { 'sum(quantity)': 80 } },
              { by: { category: 'log_byte' }, totals: { 'sum(quantity)': 2000 } },
            ],
          }),
        };
      if (url.includes('api.resend.com/domains'))
        return {
          ok: true,
          json: async () => ({ data: [{ name: 'attnd.io', status: 'verified' }] }),
        };
      if (url.includes('api.resend.com/emails'))
        return {
          ok: true,
          json: async () => ({
            data: [
              { id: 'email-1', created_at: '2026-11-07T11:00:00Z' },
              { id: 'email-2', created_at: '2026-10-31T23:00:00Z' },
            ],
            has_more: false,
          }),
        };
      if (url.includes('api.cloudflare.com/client/v4/graphql'))
        return {
          ok: true,
          json: async () => ({
            data: {
              viewer: {
                accounts: [
                  {
                    r2StorageAdaptiveGroups: [
                      {
                        max: { payloadSize: 900, metadataSize: 100, objectCount: 3 },
                      },
                    ],
                    r2OperationsAdaptiveGroups: [
                      { dimensions: { actionType: 'PutObject' }, sum: { requests: 4 } },
                      { dimensions: { actionType: 'GetObject' }, sum: { requests: 6 } },
                      {
                        dimensions: { actionType: 'DeleteObject' },
                        sum: { requests: 2 },
                      },
                    ],
                  },
                ],
              },
            },
          }),
        };
      if (url.includes('platform.servitro.com/api/server'))
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                cpu: '1 Core',
                memory: '4096 MB',
                storage: [{ capacity: '25 GB', enabled: true }],
                network: { primary: { limit: '1000 GB' } },
              },
            ],
          }),
        };
      throw new Error('unexpected provider URL');
    },
    now,
  );
  const services = Object.fromEntries(report.services.map((service) => [service.id, service]));
  assert.equal(services.r2.usage.find((metric) => metric.metric === 'r2ClassA').used, 4);
  assert.equal(services.r2.usage.find((metric) => metric.metric === 'r2ClassB').used, 6);
  assert.ok(services.r2.usage.every((metric) => metric.estimated));
  assert.equal(
    services.r2.details.find((detail) => detail.metric === 'r2UnclassifiedRequests').value,
    2,
  );
  assert.equal(services['cloudflare-pages-usage'].usage[0].used, 1);
  assert.equal(
    services['resend-usage'].usage.find((metric) => metric.metric === 'resendMonthlyEmails').used,
    1,
  );
  assert.equal(
    services['resend-usage'].usage.find((metric) => metric.metric === 'resendDailyEmails').used,
    1,
  );
  assert.equal(services['sentry-usage'].usage[0].used, 2000);
  assert.equal(
    services.servitro.details.find((detail) => detail.metric === 'servitroNetworkLimit').value,
    1000,
  );
  assert.equal(report.r2StorageBytes, 1000);
  assert.ok(!JSON.stringify(report).includes('secret'));
});
