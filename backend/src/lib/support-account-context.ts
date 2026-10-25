import { createHmac, timingSafeEqual } from 'node:crypto';
import { sql } from '../db';
import type { SupportAccountContext } from '../shared/support-bot';
import { getEntitlements } from './entitlements';

export const SUPPORT_CONTEXT_TTL = 5 * 60_000;
export const SUPPORT_CONTEXT_KEY = 'attndio-context';
const ROLE_NAMES = ['user', 'owner', 'operator', 'admin', 'reviewer', 'monitor'] as const;
const PLAN_STATES = ['free', 'active', 'expired'] as const;

/** No account identifier, contact details, features or payment data leave the app. */
export async function readSupportAccountContext(
  userId: string,
): Promise<SupportAccountContext | null> {
  const [profile] = await sql`select p.is_queue_owner, p.is_operator, p.is_admin, p.is_reviewer,
    exists(select 1 from queue_monitors qm where qm.email = p.email) as is_monitor
    from profiles p where p.id = ${userId}`;
  if (!profile) return null;
  const roles: SupportAccountContext['roles'] = ['user'];
  if (profile.is_queue_owner) roles.push('owner');
  if (profile.is_operator) roles.push('operator');
  if (profile.is_admin) roles.push('admin');
  if (profile.is_reviewer) roles.push('reviewer');
  if (profile.is_monitor) roles.push('monitor');
  const plans = await Promise.all(
    ['owner', 'consumer'].map(async (kind) => {
      const plan = await getEntitlements(userId, kind as 'owner' | 'consumer');
      return [
        kind,
        {
          planId: plan.planId,
          status:
            plan.expiresAt && Date.parse(plan.expiresAt) <= Date.now()
              ? 'expired'
              : plan.planId === `${kind}_free`
                ? 'free'
                : 'active',
          expiresAt: plan.expiresAt,
        },
      ];
    }),
  );
  const verifiedAt = Date.now();
  return {
    roles,
    subscriptions: Object.fromEntries(plans),
    verifiedAt,
    validUntil: verifiedAt + SUPPORT_CONTEXT_TTL,
  };
}

const mac = (body: string, website: string, session: string, key: string) =>
  createHmac('sha256', key)
    .update(`attndio.support-context.v1\n${website}\n${session}\n${body}`)
    .digest();

export function signSupportAccountContext(
  context: SupportAccountContext,
  website: string,
  session: string,
  key: string,
) {
  if (key.length < 32) throw new Error('support_context_unavailable');
  // Crisp rejects long custom-data strings. Keep the wire representation compact;
  // expand it back to the named application contract only after verification.
  const roles = ROLE_NAMES.reduce(
    (bits, role, index) => bits | (context.roles.includes(role) ? 1 << index : 0),
    0,
  );
  const plans = (['owner', 'consumer'] as const).map((kind) => {
    const plan = context.subscriptions[kind];
    return [
      plan.planId,
      PLAN_STATES.indexOf(plan.status),
      plan.expiresAt ? Date.parse(plan.expiresAt) : null,
    ];
  });
  const body = Buffer.from(JSON.stringify([context.verifiedAt, roles, ...plans])).toString(
    'base64url',
  );
  const token = `${body}.${mac(body, website, session, key).toString('base64url')}`;
  if (token.length > 200) throw new Error('support_context_too_large');
  return token;
}

/** Ignore unsigned/stale data, including self-described chat roles and client-written plan fields. */
export function verifySupportAccountContext(
  token: unknown,
  website: string,
  session: string,
  key: string,
  now = Date.now(),
): SupportAccountContext | undefined {
  if (typeof token !== 'string' || token.length > 3000 || key.length < 32) return;
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra !== undefined) return;
  const expected = mac(body, website, session, key);
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return;
  try {
    const wire: unknown = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (
      !Array.isArray(wire) ||
      wire.length !== 4 ||
      !Number.isSafeInteger(wire[1]) ||
      wire[1] < 1 ||
      wire[1] > 63
    )
      return;
    const [verifiedAt, roles, ...plans] = wire;
    const parsePlan = (plan: unknown): SupportAccountContext['subscriptions']['owner'] => {
      if (
        !Array.isArray(plan) ||
        plan.length !== 3 ||
        typeof plan[0] !== 'string' ||
        !Number.isSafeInteger(plan[1]) ||
        plan[1] < 0 ||
        plan[1] >= PLAN_STATES.length ||
        (plan[2] !== null && !Number.isSafeInteger(plan[2]))
      )
        throw new Error('invalid_plan');
      return {
        planId: plan[0],
        status: PLAN_STATES[plan[1]],
        expiresAt: plan[2] === null ? null : new Date(plan[2]).toISOString(),
      };
    };
    const subscriptions = { owner: parsePlan(plans[0]), consumer: parsePlan(plans[1]) };
    const value: SupportAccountContext = {
      verifiedAt,
      validUntil: verifiedAt + SUPPORT_CONTEXT_TTL,
      roles: ROLE_NAMES.filter((_, index) => roles & (1 << index)),
      subscriptions,
    };
    if (
      !Number.isSafeInteger(value.verifiedAt) ||
      !Number.isSafeInteger(value.validUntil) ||
      value.verifiedAt > now ||
      value.validUntil <= now ||
      value.validUntil - value.verifiedAt !== SUPPORT_CONTEXT_TTL ||
      !Array.isArray(value.roles) ||
      !value.roles.includes('user') ||
      value.roles.some((role) => !ROLE_NAMES.includes(role))
    )
      return;
    for (const kind of ['owner', 'consumer'] as const) {
      const plan = value.subscriptions[kind];
      if (
        typeof plan.planId !== 'string' ||
        !['free', 'active', 'expired'].includes(plan.status) ||
        (plan.expiresAt !== null && typeof plan.expiresAt !== 'string')
      )
        return;
    }
    return value;
  } catch {
    return;
  }
}
