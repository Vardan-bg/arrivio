import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';

import { sql } from '../db';
import { isAdmin } from '../lib/orgs';
import {
  normalizeDiscountCode,
  loadSubscriptionPricingConfig,
} from '../lib/subscription-price-config';
import { normalizeBillingCountry, type SubscriptionDiscount } from '../shared/subscription-pricing';

/**
 * Admin pricing console: regional bands/country assignments, fixed price
 * overrides and discount codes. Every mutation bumps the policy version through
 * database triggers, so an open checkout is forced to re-quote before capture.
 */

async function denyNonAdmin(request: FastifyRequest, reply: FastifyReply) {
  if (!(await isAdmin(request.userId))) {
    reply.code(403).send({ error: 'forbidden' });
    return true;
  }
  return false;
}

function text(value: unknown, max = 120): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  if (trimmed.length > max) throw new Error('invalid_text');
  return trimmed;
}

function dateValue(value: unknown): string | null {
  if (value == null || value === '') return null;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new Error('invalid_date');
  return date.toISOString();
}

function money(value: unknown): number {
  const amount = Number(value);
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    Math.abs(Math.round(amount * 100) - amount * 100) > 1e-6
  ) {
    throw new Error('invalid_amount');
  }
  return Math.round(amount * 100) / 100;
}

function integer(value: unknown, fallback: number | null): number | null {
  if (value === undefined) return fallback;
  if (value === null || value === '') return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) throw new Error('invalid_integer');
  return number;
}

function priorityValue(value: unknown, fallback = 0): number {
  if (value === undefined) return fallback;
  if (value === null || value === '') return 0;
  const number = Number(value);
  if (!Number.isInteger(number) || Math.abs(number) > 10000) throw new Error('invalid_priority');
  return number;
}

/** Internal stable key for a policy; customers never see or enter it. */
function policyCode(): string {
  return `POLICY-${randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`;
}

function countries(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error('invalid_countries');
  const codes = value
    .map((entry) => normalizeBillingCountry(entry))
    .filter((entry): entry is string => Boolean(entry));
  if (codes.length !== value.length) throw new Error('invalid_countries');
  return Array.from(new Set(codes));
}

type BandBody = {
  id?: unknown;
  label?: unknown;
  coefficient?: unknown;
  isDefault?: unknown;
  sortOrder?: unknown;
};

type CountryBandBody = Record<string, unknown>;

function validateBands(body: { bands?: unknown; countryBands?: unknown }) {
  if (!Array.isArray(body.bands) || body.bands.length === 0) throw new Error('bands_required');
  const bands = (body.bands as BandBody[]).map((row) => {
    const id = text(row.id, 40)?.toLowerCase() ?? '';
    if (!/^[a-z][a-z0-9_]{1,40}$/.test(id)) throw new Error('invalid_band');
    const coefficient = Number(row.coefficient);
    if (!Number.isFinite(coefficient) || coefficient <= 0 || coefficient > 1) {
      throw new Error('invalid_coefficient');
    }
    return {
      id,
      label: text(row.label, 80) ?? id,
      coefficient: Math.round(coefficient * 10000) / 10000,
      isDefault: row.isDefault === true,
      sortOrder: Number.isInteger(Number(row.sortOrder)) ? Number(row.sortOrder) : 0,
    };
  });
  if (new Set(bands.map((row) => row.id)).size !== bands.length) {
    throw new Error('duplicate_band');
  }
  if (bands.filter((row) => row.isDefault).length !== 1) throw new Error('one_default_band');
  const map = body.countryBands;
  if (map == null) return { bands, countryBands: [] as { code: string; bandId: string }[] };
  if (typeof map !== 'object' || Array.isArray(map)) throw new Error('invalid_country_bands');
  const ids = new Set(bands.map((row) => row.id));
  const countryBands = Object.entries(map as CountryBandBody).map(([code, bandId]) => {
    const normalized = normalizeBillingCountry(code);
    if (!normalized || typeof bandId !== 'string' || !ids.has(bandId)) {
      throw new Error('invalid_country_bands');
    }
    return { code: normalized, bandId };
  });
  if (new Set(countryBands.map((row) => row.code)).size !== countryBands.length) {
    throw new Error('duplicate_country');
  }
  return { bands, countryBands };
}

type OverrideRow = {
  id: string;
  plan_id: string;
  country_code: string | null;
  amount: number | string;
  label: string | null;
  starts_at: string | null;
  ends_at: string | null;
  enabled: boolean;
};

type DiscountAdminRow = {
  id: string;
  code: string;
  label: string | null;
  kind: 'percent' | 'amount';
  value: number | string;
  plan_id: string | null;
  subscription_kind: 'owner' | 'consumer' | null;
  country_codes: string[] | null;
  starts_at: string | null;
  ends_at: string | null;
  max_redemptions: number | null;
  priority: number;
  enabled: boolean;
  created_at: string;
};

function overridePayload(body: Record<string, unknown>, current?: OverrideRow) {
  const planId = body.planId !== undefined ? String(body.planId) : (current?.plan_id ?? '');
  if (!planId) throw new Error('plan_required');
  const countryCode =
    body.countryCode !== undefined
      ? body.countryCode == null || body.countryCode === ''
        ? null
        : normalizeBillingCountry(body.countryCode)
      : (current?.country_code ?? null);
  if (
    body.countryCode !== undefined &&
    body.countryCode !== null &&
    body.countryCode !== '' &&
    !countryCode
  ) {
    throw new Error('invalid_country');
  }
  return {
    planId,
    countryCode,
    amount: body.amount !== undefined ? money(body.amount) : Number(current?.amount ?? 0),
    label: body.label !== undefined ? text(body.label) : (current?.label ?? null),
    startsAt: body.startsAt !== undefined ? dateValue(body.startsAt) : (current?.starts_at ?? null),
    endsAt: body.endsAt !== undefined ? dateValue(body.endsAt) : (current?.ends_at ?? null),
    enabled: body.enabled !== undefined ? body.enabled === true : (current?.enabled ?? true),
  };
}

function discountPayload(body: Record<string, unknown>, current?: DiscountAdminRow) {
  // Customers never enter a code; the backend keeps a stable internal key.
  const code =
    body.code !== undefined
      ? normalizeDiscountCode(body.code)
      : current?.code
        ? normalizeDiscountCode(current.code)
        : policyCode();
  if (!code) throw new Error('invalid_code');
  const kind =
    body.kind !== undefined
      ? body.kind === 'amount'
        ? 'amount'
        : body.kind === 'percent'
          ? 'percent'
          : null
      : (current?.kind ?? 'percent');
  if (!kind) throw new Error('invalid_kind');
  const value = body.value !== undefined ? Number(body.value) : Number(current?.value ?? 0);
  if (!Number.isFinite(value) || value <= 0 || (kind === 'percent' && value >= 100)) {
    throw new Error('invalid_value');
  }
  const subscriptionKind =
    body.subscriptionKind !== undefined
      ? body.subscriptionKind === 'owner' || body.subscriptionKind === 'consumer'
        ? body.subscriptionKind
        : null
      : (current?.subscription_kind ?? null);
  if (body.subscriptionKind !== undefined && body.subscriptionKind != null && !subscriptionKind) {
    throw new Error('invalid_kind');
  }
  return {
    code,
    label: body.label !== undefined ? text(body.label) : (current?.label ?? null),
    kind,
    value: Math.round(value * 100) / 100,
    planId: body.planId !== undefined ? text(body.planId, 80) : (current?.plan_id ?? null),
    subscriptionKind,
    countryCodes:
      body.countryCodes !== undefined
        ? countries(body.countryCodes)
        : (current?.country_codes ?? []),
    startsAt: body.startsAt !== undefined ? dateValue(body.startsAt) : (current?.starts_at ?? null),
    endsAt: body.endsAt !== undefined ? dateValue(body.endsAt) : (current?.ends_at ?? null),
    maxRedemptions:
      body.maxRedemptions !== undefined
        ? integer(body.maxRedemptions, null)
        : (current?.max_redemptions ?? null),
    priority: body.priority !== undefined ? priorityValue(body.priority) : (current?.priority ?? 0),
    enabled: body.enabled !== undefined ? body.enabled === true : (current?.enabled ?? true),
  };
}

export async function pricingAdminRoutes(app: FastifyInstance) {
  app.get('/api/admin/pricing', { preHandler: app.requireAuth }, async (request, reply) => {
    if (await denyNonAdmin(request, reply)) return;
    const [config, overrides, discounts, plans] = await Promise.all([
      loadSubscriptionPricingConfig(sql),
      sql<OverrideRow[]>`select id, plan_id, country_code, amount, label,
        starts_at::text as starts_at, ends_at::text as ends_at, enabled
        from subscription_price_overrides order by enabled desc, created_at desc`,
      sql<(DiscountAdminRow & { redemptions: number })[]>`select d.id, d.code, d.label,
        d.kind, d.value, d.plan_id, d.subscription_kind, d.country_codes,
        d.starts_at::text as starts_at, d.ends_at::text as ends_at,
        d.max_redemptions, d.priority, d.enabled,
        d.created_at::text as created_at,
        (select count(*)::int from subscription_discount_redemptions r
          where r.discount_id = d.id and r.status in ('reserved', 'completed')) as redemptions
        from subscription_discounts d order by d.enabled desc, d.created_at desc`,
      sql<{ id: string; name: string; kind: string; price_monthly: number | string }[]>`
        select id, name, kind, price_monthly from subscription_plans order by kind, sort_order`,
    ]);
    return {
      version: config.version,
      discountsEnabled: config.discountsEnabled,
      bands: config.bands,
      countryBands: config.countryBands,
      overrides: overrides.map((row) => ({
        id: row.id,
        planId: row.plan_id,
        countryCode: row.country_code,
        amount: Number(row.amount),
        label: row.label,
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        enabled: row.enabled,
      })),
      discounts: discounts.map((row) => ({
        id: row.id,
        code: row.code,
        label: row.label,
        kind: row.kind,
        value: Number(row.value),
        planId: row.plan_id,
        subscriptionKind: row.subscription_kind,
        countryCodes: row.country_codes ?? [],
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        maxRedemptions: row.max_redemptions,
        priority: row.priority,
        enabled: row.enabled,
        redemptions: Number(row.redemptions),
        createdAt: row.created_at,
      })),
      plans,
    };
  });

  /** Master switch: disabling it stops every discount policy from applying. */
  app.patch<{ Body: { discountsEnabled?: unknown } }>(
    '/api/admin/pricing/config',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (await denyNonAdmin(request, reply)) return;
      if (typeof request.body?.discountsEnabled !== 'boolean') {
        return reply.code(400).send({ error: 'invalid_config' });
      }
      await sql`update subscription_pricing_config
        set discounts_enabled = ${request.body.discountsEnabled} where id`;
      return { ok: true, version: (await loadSubscriptionPricingConfig(sql)).version };
    },
  );

  app.put<{ Body: { plans?: unknown } }>(
    '/api/admin/pricing/plans',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (await denyNonAdmin(request, reply)) return;
      if (!Array.isArray(request.body?.plans) || request.body.plans.length === 0) {
        return reply.code(400).send({ error: 'plans_required' });
      }
      let rows: { id: string; amount: number }[];
      try {
        rows = request.body.plans.map((entry) => {
          const row = entry as { id?: unknown; priceMonthly?: unknown };
          const id = typeof row.id === 'string' ? row.id : '';
          const amount = Number(row.priceMonthly);
          if (
            !id ||
            !Number.isFinite(amount) ||
            amount < 0 ||
            Math.abs(Math.round(amount * 100) - amount * 100) > 1e-6
          ) {
            throw new Error('invalid_plan_price');
          }
          return { id, amount: Math.round(amount * 100) / 100 };
        });
      } catch {
        return reply.code(400).send({ error: 'invalid_plan_price' });
      }
      const existing = await sql<{ id: string }[]>`select id from subscription_plans`;
      const known = new Set(existing.map((row) => row.id));
      if (rows.some((row) => !known.has(row.id))) {
        return reply.code(400).send({ error: 'invalid_plan' });
      }
      await sql.begin(async (tx) => {
        for (const row of rows) {
          await tx`update subscription_plans set price_monthly = ${row.amount} where id = ${row.id}`;
        }
      });
      return { ok: true, version: (await loadSubscriptionPricingConfig(sql)).version };
    },
  );

  app.put<{ Body: { bands?: unknown; countryBands?: unknown } }>(
    '/api/admin/pricing/bands',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (await denyNonAdmin(request, reply)) return;
      let parsed;
      try {
        parsed = validateBands(request.body ?? {});
      } catch (error) {
        return reply.code(400).send({ error: (error as Error).message });
      }
      await sql.begin(async (tx) => {
        await tx`delete from subscription_price_band_countries`;
        // Clear the default flag first: a swap would otherwise violate the
        // one-default partial unique index depending on row order.
        await tx`update subscription_price_bands set is_default = false`;
        for (const band of parsed.bands) {
          await tx`insert into subscription_price_bands
            (id, label, coefficient, is_default, sort_order)
            values (${band.id}, ${band.label}, ${band.coefficient}, ${band.isDefault},
              ${band.sortOrder})
            on conflict (id) do update set label = excluded.label,
              coefficient = excluded.coefficient, is_default = excluded.is_default,
              sort_order = excluded.sort_order, updated_at = now()`;
        }
        const ids = parsed.bands.map((band) => band.id);
        await tx`delete from subscription_price_bands where id not in ${tx(ids)}`;
        for (const row of parsed.countryBands) {
          await tx`insert into subscription_price_band_countries (country_code, band_id)
            values (${row.code}, ${row.bandId})`;
        }
      });
      return { ok: true, version: (await loadSubscriptionPricingConfig(sql)).version };
    },
  );

  app.post<{ Body: Record<string, unknown> }>(
    '/api/admin/pricing/overrides',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (await denyNonAdmin(request, reply)) return;
      let payload;
      try {
        payload = overridePayload(request.body ?? {});
      } catch (error) {
        return reply.code(400).send({ error: (error as Error).message });
      }
      const [plan] = await sql`select id from subscription_plans where id = ${payload.planId}`;
      if (!plan) return reply.code(400).send({ error: 'invalid_plan' });
      const [row] = await sql<{ id: string }[]>`
        insert into subscription_price_overrides
          (plan_id, country_code, amount, label, starts_at, ends_at, enabled)
        values (${payload.planId}, ${payload.countryCode}, ${payload.amount}, ${payload.label},
          ${payload.startsAt}, ${payload.endsAt}, ${payload.enabled})
        returning id`;
      return { id: row.id };
    },
  );

  app.patch<{ Params: { id: string }; Body: Record<string, unknown> }>(
    '/api/admin/pricing/overrides/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (await denyNonAdmin(request, reply)) return;
      const [current] = await sql<OverrideRow[]>`
        select id, plan_id, country_code, amount, label, starts_at::text as starts_at,
          ends_at::text as ends_at, enabled
        from subscription_price_overrides where id = ${request.params.id}`;
      if (!current) return reply.code(404).send({ error: 'not_found' });
      let payload;
      try {
        payload = overridePayload(request.body ?? {}, current);
      } catch (error) {
        return reply.code(400).send({ error: (error as Error).message });
      }
      await sql`update subscription_price_overrides set
        plan_id = ${payload.planId}, country_code = ${payload.countryCode},
        amount = ${payload.amount}, label = ${payload.label},
        starts_at = ${payload.startsAt}, ends_at = ${payload.endsAt},
        enabled = ${payload.enabled}, updated_at = now()
        where id = ${request.params.id}`;
      return { ok: true };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/admin/pricing/overrides/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (await denyNonAdmin(request, reply)) return;
      const rows =
        await sql`delete from subscription_price_overrides where id = ${request.params.id} returning id`;
      if (!rows[0]) return reply.code(404).send({ error: 'not_found' });
      return { ok: true };
    },
  );

  app.post<{ Body: Record<string, unknown> }>(
    '/api/admin/pricing/discounts',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (await denyNonAdmin(request, reply)) return;
      let payload;
      try {
        payload = discountPayload(request.body ?? {});
      } catch (error) {
        return reply.code(400).send({ error: (error as Error).message });
      }
      if (payload.planId) {
        const [plan] = await sql`select id from subscription_plans where id = ${payload.planId}`;
        if (!plan) return reply.code(400).send({ error: 'invalid_plan' });
      }
      try {
        const [row] = await sql<{ id: string }[]>`
          insert into subscription_discounts
            (code, label, kind, value, plan_id, subscription_kind, country_codes,
             starts_at, ends_at, max_redemptions, priority, enabled)
          values (${payload.code}, ${payload.label}, ${payload.kind}, ${payload.value},
            ${payload.planId}, ${payload.subscriptionKind}, ${payload.countryCodes},
            ${payload.startsAt}, ${payload.endsAt}, ${payload.maxRedemptions},
            ${payload.priority}, ${payload.enabled})
          returning id`;
        return { id: row.id };
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          return reply.code(409).send({ error: 'discount_code_exists' });
        }
        throw error;
      }
    },
  );

  app.patch<{ Params: { id: string }; Body: Record<string, unknown> }>(
    '/api/admin/pricing/discounts/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (await denyNonAdmin(request, reply)) return;
      const [current] = await sql<DiscountAdminRow[]>`
        select id, code, label, kind, value, plan_id, subscription_kind, country_codes,
          starts_at::text as starts_at, ends_at::text as ends_at, max_redemptions,
          priority, enabled, created_at::text as created_at
        from subscription_discounts where id = ${request.params.id}`;
      if (!current) return reply.code(404).send({ error: 'not_found' });
      let payload;
      try {
        payload = discountPayload(request.body ?? {}, current);
      } catch (error) {
        return reply.code(400).send({ error: (error as Error).message });
      }
      if (payload.planId) {
        const [plan] = await sql`select id from subscription_plans where id = ${payload.planId}`;
        if (!plan) return reply.code(400).send({ error: 'invalid_plan' });
      }
      try {
        await sql`update subscription_discounts set
          code = ${payload.code}, label = ${payload.label}, kind = ${payload.kind},
          value = ${payload.value}, plan_id = ${payload.planId},
          subscription_kind = ${payload.subscriptionKind}, country_codes = ${payload.countryCodes},
          starts_at = ${payload.startsAt}, ends_at = ${payload.endsAt},
          max_redemptions = ${payload.maxRedemptions}, priority = ${payload.priority},
          enabled = ${payload.enabled}, updated_at = now()
          where id = ${request.params.id}`;
        return { ok: true };
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          return reply.code(409).send({ error: 'discount_code_exists' });
        }
        throw error;
      }
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/admin/pricing/discounts/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (await denyNonAdmin(request, reply)) return;
      const used = await sql`
        select 1 from subscription_discount_redemptions
        where discount_id = ${request.params.id} limit 1`;
      if (used[0]) {
        return reply.code(409).send({ error: 'discount_has_redemptions' });
      }
      const rows =
        await sql`delete from subscription_discounts where id = ${request.params.id} returning id`;
      if (!rows[0]) return reply.code(404).send({ error: 'not_found' });
      return { ok: true };
    },
  );
}

export type { SubscriptionDiscount };
