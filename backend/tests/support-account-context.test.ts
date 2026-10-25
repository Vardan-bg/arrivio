import { expect, it, vi } from 'vitest';
import { getEntitlements } from '../src/lib/entitlements';
import {
  readSupportAccountContext,
  signSupportAccountContext,
  verifySupportAccountContext,
  SUPPORT_CONTEXT_TTL,
} from '../src/lib/support-account-context';
import type { SupportAccountContext } from '../src/shared/support-bot';
const { mockSql } = vi.hoisted(() => ({ mockSql: vi.fn() }));
vi.mock('../src/db', () => ({ sql: mockSql }));
vi.mock('../src/lib/entitlements', () => ({ getEntitlements: vi.fn() }));
const key = 'k'.repeat(32);
const now = Date.now();
const snapshot: SupportAccountContext = {
  roles: ['user', 'owner', 'operator', 'admin', 'reviewer', 'monitor'],
  subscriptions: {
    owner: { planId: 'owner_pro', status: 'active', expiresAt: null },
    consumer: { planId: 'consumer_free', status: 'free', expiresAt: null },
  },
  verifiedAt: now,
  validUntil: now + SUPPORT_CONTEXT_TTL,
};
it('binds assertions to the website and conversation, rejects tampering and expires them', () => {
  const token = signSupportAccountContext(snapshot, 'website', 'session_one', key);
  expect(token.length).toBeLessThanOrEqual(200);
  expect(verifySupportAccountContext(token, 'website', 'session_one', key, now)).toEqual(snapshot);
  for (const [website, session, secret] of [
    ['other', 'session_one', key],
    ['website', 'session_two', key],
    ['website', 'session_one', 'x'.repeat(32)],
  ])
    expect(verifySupportAccountContext(token, website, session, secret, now)).toBeUndefined();
  expect(
    verifySupportAccountContext(token, 'website', 'session_one', key, snapshot.validUntil),
  ).toBeUndefined();
  expect(
    verifySupportAccountContext(token, 'website', 'session_one', key, now - 1),
  ).toBeUndefined();
  const body = Buffer.from(JSON.stringify({ ...snapshot, roles: ['admin'] })).toString('base64url');
  expect(
    verifySupportAccountContext(
      `${body}.${token.split('.')[1]}`,
      'website',
      'session_one',
      key,
      now,
    ),
  ).toBeUndefined();
  expect(
    verifySupportAccountContext({ roles: ['admin'] }, 'website', 'session_one', key, now),
  ).toBeUndefined();
});
it('resolves all available roles and both effective plans from backend data without identifiers', async () => {
  mockSql.mockResolvedValueOnce([
    {
      is_queue_owner: true,
      is_operator: true,
      is_admin: true,
      is_reviewer: true,
      is_monitor: true,
    },
  ]);
  vi.mocked(getEntitlements).mockImplementation(async (_id, kind) => ({
    kind,
    planId: `${kind}_free`,
    features: {},
    expiresAt: kind === 'owner' ? new Date(now - 1000).toISOString() : null,
  }));
  const result = await readSupportAccountContext('verified-user-id');
  expect(result?.roles).toEqual(snapshot.roles);
  expect(result?.subscriptions).toMatchObject({
    owner: { planId: 'owner_free', status: 'expired' },
    consumer: { status: 'free' },
  });
  expect(getEntitlements).toHaveBeenCalledWith('verified-user-id', 'owner');
  expect(getEntitlements).toHaveBeenCalledWith('verified-user-id', 'consumer');
  expect(JSON.stringify(result)).not.toMatch(/verified-user-id|features|email/);
});
it('does not identify a deleted or missing profile', async () => {
  mockSql.mockResolvedValueOnce([]);
  expect(await readSupportAccountContext('missing')).toBeNull();
});
it('round-trips paid plan expiry for both product kinds within Crisp string limits', () => {
  const paid: SupportAccountContext = {
    ...snapshot,
    subscriptions: {
      owner: {
        planId: 'owner_pro',
        status: 'active',
        expiresAt: new Date(now + 86400000).toISOString(),
      },
      consumer: {
        planId: 'consumer_pro',
        status: 'active',
        expiresAt: new Date(now + 86400000).toISOString(),
      },
    },
  };
  const token = signSupportAccountContext(paid, 'website', 'session_one', key);
  expect(token.length).toBeLessThanOrEqual(200);
  expect(verifySupportAccountContext(token, 'website', 'session_one', key, now)).toEqual(paid);
});
