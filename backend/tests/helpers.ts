import { mapConfirmationTokens } from '../src/lib/translation-terms';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';

import { buildApp } from '../src/app';
import { config } from '../src/config';
import { sql } from '../src/db';
import { TEST_PASSWORD, TEST_PASSWORD_HASH } from './fixtures/credentials';
import { POLICY_VERSIONS } from '../src/shared/legal';

export interface TestIds {
  orgIds: string[];
  queueIds: string[];
  userIds: string[];
}

let app: FastifyInstance | null = null;
type TestUser = { id: string; email: string; token: string };
const fixtureUsers = new Map<string, TestUser>();

export async function getApp(): Promise<FastifyInstance> {
  if (!app) {
    app = await buildApp({ logger: false });
  }
  return app;
}

export async function closeApp(): Promise<void> {
  if (app) {
    await app.close();
    app = null;
  }
  fixtureUsers.clear();
}

export function auth(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

/** Paid checkout fixtures explicitly choose the same usage region as the UI. */
export async function selectRegion(token: string, countryCode = 'US'): Promise<void> {
  const response = await (
    await getApp()
  ).inject({
    method: 'PUT',
    url: '/api/account/region',
    headers: auth(token),
    payload: { countryCode, city: null, source: 'manual', confirmed: true },
  });
  if (response.statusCode !== 200) throw new Error(`selectRegion failed: ${response.body}`);
}

/** Fresh database fixture. Registration and login are covered by auth.test.ts. */
export async function createUser(
  email: string,
  opts: { isOwner?: boolean; isOperator?: boolean } = {},
): Promise<TestUser> {
  const app = await getApp();
  await app.ready();
  const id = randomUUID();
  const normalizedEmail = email.trim().toLowerCase();
  await sql.begin(async (tx) => {
    await tx`
      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password,
        email_confirmed_at, confirmation_token, recovery_token, email_change,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        is_sso_user, is_anonymous
      ) values (
        '00000000-0000-0000-0000-000000000000', ${id}, 'authenticated', 'authenticated',
        ${normalizedEmail}, ${TEST_PASSWORD_HASH}, now(), '', '', '',
        '{"provider":"email","providers":["email"]}', '{}', now(), now(), false, false
      )`;
    if (opts.isOwner || opts.isOperator) {
      // Keep the real profile/org/subscription triggers active in integration tests.
      await tx`
        update profiles set is_queue_owner = ${opts.isOwner ?? false},
          is_operator = ${opts.isOperator ?? false} where id = ${id}`;
    }
  });
  const token = app.jwt.sign(
    { sub: id, aud: 'authenticated', role: 'authenticated' },
    { key: config.authJwtSecret || config.supabaseJwtSecret, expiresIn: 7 * 24 * 3600 },
  );
  const user = { id, email: normalizedEmail, token };
  fixtureUsers.set(normalizedEmail, user);
  return user;
}

/** Reuse fixture credentials instead of sending a login request during setup. */
export function fixtureToken(email: string): string {
  const user = fixtureUsers.get(email.trim().toLowerCase());
  if (!user) throw new Error(`No fixture created for ${email}`);
  return user.token;
}

/** Real signup endpoint, reserved for registration/authentication coverage. */
export async function registerUser(
  email: string,
  opts: { isOwner?: boolean; isOperator?: boolean } = {},
): Promise<{ id: string; email: string; token: string }> {
  const app = await getApp();
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/signup',
    payload: {
      email,
      password: TEST_PASSWORD,
      isOwner: opts.isOwner ?? false,
      isOperator: opts.isOperator ?? false,
      acceptedTerms: true,
      termsVersion: POLICY_VERSIONS.terms,
      privacyVersion: POLICY_VERSIONS.privacy,
    },
  });
  if (res.statusCode !== 201 && res.statusCode !== 200) {
    throw new Error(`signup failed (${res.statusCode}): ${res.body}`);
  }
  const body = res.json() as { user: { id: string; email: string }; token: string };
  return { ...body.user, token: body.token };
}

export async function login(email: string): Promise<string> {
  const app = await getApp();
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password: TEST_PASSWORD },
  });
  if (res.statusCode !== 200) {
    throw new Error(`login failed (${res.statusCode}): ${res.body}`);
  }
  return (res.json() as { token: string }).token;
}

/**
 * One account = one organization, created automatically at signup. This
 * returns that organization, renaming it for readability in test data.
 */
export async function createOrg(token: string, name: string): Promise<string> {
  const app = await getApp();
  const meRes = await app.inject({ method: 'GET', url: '/api/orgs', headers: auth(token) });
  if (meRes.statusCode !== 200) {
    throw new Error(`getOrg failed (${meRes.statusCode}): ${meRes.body}`);
  }
  const org = (meRes.json() as { org: { id: string } | null }).org;
  if (!org) {
    throw new Error('no organization auto-created for account');
  }
  const patch = await app.inject({
    method: 'PATCH',
    url: `/api/orgs/${org.id}`,
    payload: { name },
    headers: auth(token),
  });
  if (patch.statusCode !== 200) {
    throw new Error(`renameOrg failed (${patch.statusCode}): ${patch.body}`);
  }
  return org.id;
}

export async function createQueue(
  orgId: string | null,
  ownerId: string,
  opts: {
    mode?: string;
    name: string;
    status?: string;
    isPaid?: boolean;
    price?: number;
    currency?: string;
    capacity?: number;
    visibility?: 'listed' | 'unlisted';
    /** Override the organization explicitly (null creates a direct-link queue). */
    organizationId?: string | null;
  } = { name: 'q' },
): Promise<{ id: string }> {
  const mode = opts.mode ?? 'queue';
  const status = opts.status ?? 'active';
  const organizationId = opts.organizationId === undefined ? orgId : opts.organizationId;
  // A booking queue can only be active with a staffed service (DB trigger), so
  // create it paused, add a service + operator, then activate it. Text is the
  // source-locale translation row (translation rows are the only authored store).
  const queue = await sql.begin(async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      insert into queues (organization_id, owner_id, mode, status, visibility, is_paid, ticket_price, currency, capacity)
      values (
        ${organizationId},
        ${ownerId},
        ${mode},
        ${mode === 'booking' && status === 'active' ? 'paused' : status},
        ${opts.visibility ?? (organizationId ? 'listed' : 'unlisted')},
        ${opts.isPaid ?? false},
        ${opts.price ?? null},
        ${opts.currency ?? 'USD'},
        ${opts.capacity ?? null}
      )
      returning id`;
    await tx`
      insert into queue_translations (queue_id, locale, name, updated_by)
      values (${row.id}, 'en', ${opts.name}, ${ownerId})`;
    return row;
  });
  if (mode === 'booking' && status === 'active') {
    const asgn = await sql`
      insert into queue_assignments (queue_id, name, scope, sort_order)
      values (${queue.id}, 'Default', 'queue', 0) returning id`;
    await sql`
      insert into operator_assignments (operator_id, assignment_id, queue_id)
      values (${ownerId}, ${asgn[0].id}, ${queue.id})`;
    await sql`update queues set status = 'active' where id = ${queue.id}`;
  }
  return queue;
}

export async function cleanupFixture(ids: TestIds): Promise<void> {
  if (ids.queueIds.length) {
    await sql`delete from operator_availability where shift_id in (select id from operator_shifts where queue_id in ${sql(ids.queueIds)})`;
    await sql`delete from operator_shifts where queue_id in ${sql(ids.queueIds)}`;
    await sql`delete from operations_service_sessions where queue_id in ${sql(ids.queueIds)}`;
    await sql`delete from payment_intents where queue_id in ${sql(ids.queueIds)}`;
    await sql`delete from tickets where queue_id in ${sql(ids.queueIds)}`;
    await sql`delete from queue_assignments where queue_id in ${sql(ids.queueIds)}`;
    await sql`delete from queues where id in ${sql(ids.queueIds)}`;
  }
  if (ids.orgIds.length) {
    await sql`delete from organizations where id in ${sql(ids.orgIds)}`;
  }
  if (ids.userIds.length) {
    // Account-subscription intents are user-scoped (queue_id is null), so they
    // are not caught by the queue-scoped delete above.
    await sql`delete from payment_intents where user_id in ${sql(ids.userIds)}`;
    await sql`delete from auth.users where id in ${sql(ids.userIds)}`;
  }
  // Production history deliberately survives deletion. Remove only this test's
  // org-scoped ledgers after current-row cleanup has fired its history triggers.
  if (ids.orgIds.length) {
    await sql`delete from operator_availability where shift_id in (select id from operator_shifts where org_id in ${sql(ids.orgIds)})`;
    await sql`delete from operator_shifts where org_id in ${sql(ids.orgIds)}`;
    await sql`delete from operations_service_sessions where org_id in ${sql(ids.orgIds)}`;
    await sql`delete from operations_ticket_events where org_id in ${sql(ids.orgIds)}`;
    await sql`delete from operations_eligibility where org_id in ${sql(ids.orgIds)}`;
    await sql`delete from operations_config where org_id in ${sql(ids.orgIds)}`;
  }
}

export type LanguageResourceSnapshot = {
  code: string;
  data: unknown;
  version: string;
  translated_count: number;
  updated_by: string | null;
  updated_at: Date;
  published_version: string | null;
  published_at: Date | null;
};

/** Capture stored locale drafts so a test that rewrites them can restore. */
export async function snapshotLanguageResources(
  codes: string[],
): Promise<LanguageResourceSnapshot[]> {
  return sql<LanguageResourceSnapshot[]>`
    select code, data, version, translated_count, updated_by, updated_at,
           published_version, published_at
    from language_resources where code in ${sql(codes)}`;
}

/** Delete the codes a test may have rewritten, then re-insert the snapshot. */
export async function restoreLanguageResources(
  codes: string[],
  snapshot: LanguageResourceSnapshot[],
): Promise<void> {
  await sql`delete from language_resources where code in ${sql(codes)}`;
  for (const row of snapshot) {
    await sql`
      insert into language_resources
        (code, data, version, translated_count, updated_by, updated_at,
         published_version, published_at)
      values (${row.code}, ${sql.json(row.data as never)}, ${row.version},
              ${row.translated_count},
              (select id from profiles where id = ${row.updated_by}),
              ${row.updated_at}, ${row.published_version}, ${row.published_at})`;
  }
}

/** Replace Latin letters outside placeholders with `letter` (a letter of the
 *  target locale's script), keeping placeholders verbatim. */
export function scriptifyValue(value: string, letter: string): string {
  const literals: string[] = [];
  const protectedValue = mapConfirmationTokens(value, (token) => {
    literals.push(token);
    return `\u0000${literals.length - 1}\u0000`;
  });
  return protectedValue
    .replace(/\{\{[^{}]*\}\}|[A-Za-z]/g, (match) => (match.startsWith('{{') ? match : letter))
    .replace(/\u0000(\d+)\u0000/g, (_match, index: string) => literals[Number(index)]);
}

/** One letter of the script a fake AI translator substitutes per locale. */
const FAKE_TRANSLATION_LETTERS: Record<string, string> = {
  hy: 'ա',
  hi: 'क',
  mr: 'क',
  ar: 'ا',
  fa: 'ا',
  ur: 'ا',
  bn: 'ব',
  ru: 'д',
  uk: 'д',
  'zh-CN': '汉',
  ja: 'あ',
  ko: '한',
  th: 'ก',
  he: 'א',
  ta: 'த',
  te: 'త',
  am: 'አ',
  el: 'α',
};

/**
 * A fake AI translation for tests: every Latin letter becomes a letter of the
 * locale's script, so mocked output passes the script guard exactly like a
 * real translation of a non-Latin locale would. Latin locales get a suffix so
 * the fake is distinguishable from the untranslated English source.
 */
export function fakeTranslateEntries(
  locale: string,
  entries: Record<string, string>,
): Record<string, string> {
  const letter = FAKE_TRANSLATION_LETTERS[locale];
  return Object.fromEntries(
    Object.entries(entries).map(([key, value]) => [
      key,
      letter ? scriptifyValue(value, letter) : value ? `${value}·` : value,
    ]),
  );
}
