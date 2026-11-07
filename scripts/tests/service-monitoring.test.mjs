import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectServices } from '../service-monitoring.mjs';
test('missing access never claims a connected service', async () => {
  const report = await collectServices({}, () => {
    throw Error('must not call');
  });
  assert.equal(report.services.length, 12);
  assert.ok(report.services.every((s) => s.status === 'unconfigured'));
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
