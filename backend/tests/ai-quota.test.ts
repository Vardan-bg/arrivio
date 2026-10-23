// The weekly quota is only enforced in production by default, so this file
// turns enforcement on BEFORE the config module is imported (helpers are
// loaded dynamically for that reason).
process.env.AI_ENFORCE_LIMITS = 'true';
process.env.AI_ENTITY_TRANSLATE_WEEKLY_LIMIT = '1';

import { afterAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/ai')>();
  return { ...actual, aiChat: vi.fn(), aiConfigured: vi.fn(() => true) };
});

const {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createUser,
  fakeTranslateEntries,
  getApp,
  fixtureToken,
  restoreLanguageResources,
  snapshotLanguageResources,
} = await import('./helpers');
const { sql } = await import('../src/db');
const { aiChat } = await import('../src/lib/ai');
const { runAiJobPass } = await import('../src/lib/aiJobs');

const mockedChat = vi.mocked(aiChat);

const AI_CONTENT = {
  name: 'AI Name',
  description: '',
  address: '',
  city: '',
  state_region: '',
  postcode: '',
  country: '',
  country_code: '',
};

describe('entity AI translation quota', () => {
  afterAll(async () => {
    await closeApp();
  });

  it('allows one weekly job per account and rejects the next', async () => {
    const app = await getApp();
    const owner = await createUser(`quota-${Date.now()}@attndio.test`, { isOwner: true });
    const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [owner.id] };
    try {
      const token = fixtureToken(owner.email);
      const orgId = await createOrg(token, 'Quota Org');
      ids.orgIds.push(orgId);

      mockedChat.mockResolvedValue({
        json: AI_CONTENT,
        text: '{}',
        provider: 'gemini',
        model: 'test-model',
        usage: null,
      });

      const first = await app.inject({
        method: 'POST',
        url: `/api/orgs/${orgId}/translations/ai`,
        headers: auth(token),
        payload: { locales: ['hy'] },
      });
      expect(first.statusCode).toBe(200);

      const second = await app.inject({
        method: 'POST',
        url: `/api/orgs/${orgId}/translations/ai`,
        headers: auth(token),
        payload: { locales: ['fr'] },
      });
      expect(second.statusCode).toBe(429);
      const body = second.json() as { error: string; retryAt: string };
      expect(body.error).toBe('translate_limit');
      expect(Number.isNaN(Date.parse(body.retryAt))).toBe(false);

      // Process the first job: a finished job still counts against the quota.
      await runAiJobPass();
      const third = await app.inject({
        method: 'POST',
        url: `/api/orgs/${orgId}/translations/ai`,
        headers: auth(token),
        payload: { locales: ['fr'] },
      });
      expect(third.statusCode).toBe(429);

      // A failed job does not consume quota: only the first (done) job counts.
      const [usage] = await sql<{ used: number }[]>`
        select count(*)::int as used from ai_jobs
        where user_id = ${owner.id} and purpose = 'translate.entity' and status <> 'failed'`;
      expect(usage.used).toBe(1);
    } finally {
      await sql`delete from ai_jobs where user_id = ${owner.id}`;
      await cleanupFixture(ids);
    }
  });

  it('does not meter the admin locale-file purpose', async () => {
    const app = await getApp();
    const admin = await createUser(`quota-admin-${Date.now()}@attndio.test`);
    // The worker saves locale drafts when it processes these jobs; restore the
    // pre-test state afterwards (never clobber a dev database's real drafts).
    const draftsBefore = await snapshotLanguageResources(['hy', 'fr']);
    try {
      await sql`update profiles set is_admin = true where id = ${admin.id}`;
      const token = fixtureToken(admin.email);
      mockedChat.mockImplementation(async ({ input }) => {
        const { entries, locale } = input as { entries: Record<string, string>; locale: string };
        return {
          json: fakeTranslateEntries(locale, entries),
          text: '{}',
          provider: 'gemini',
          model: 'test-model',
          usage: null,
        };
      });
      const first = await app.inject({
        method: 'POST',
        url: '/api/admin/translate-locales',
        headers: auth(token),
        payload: { locales: ['hy'] },
      });
      expect(first.statusCode).toBe(200);
      // Locale jobs are global and intentionally serialized; finish the first
      // job before requesting a different locale set.
      await runAiJobPass();
      const second = await app.inject({
        method: 'POST',
        url: '/api/admin/translate-locales',
        headers: auth(token),
        payload: { locales: ['fr'] },
      });
      expect(second.statusCode).toBe(200);
      await runAiJobPass();
    } finally {
      await sql`delete from ai_jobs where user_id = ${admin.id}`;
      await restoreLanguageResources(['hy', 'fr'], draftsBefore);
      await cleanupFixture({ orgIds: [], queueIds: [], userIds: [admin.id] });
    }
  });
});
