/**
 * Subscription pricing policy types + pure quote math.
 *
 * The live policy lives in Postgres (`subscription_price_bands`,
 * `subscription_price_band_countries`, `subscription_price_overrides`,
 * `subscription_discounts`) and is loaded by
 * `backend/src/lib/subscription-price-config.ts`. This module stays free of
 * database imports so the client can share the types and the backend/tests can
 * unit-test the arithmetic without a database.
 *
 * Income groups: World Bank FY27, reviewed 2026-10-29:
 * https://datahelpdesk.worldbank.org/knowledgebase/articles/906519-world-bank-country-and-lending-groups
 * Bump the fallback policy version whenever the seeded coefficients or country
 * assignments change; live quotes use the database version instead.
 */
export const SUBSCRIPTION_PRICING_VERSION = 'regional-2026-10-v2';

// ISO 3166-1 alpha-2, plus XK. Unclassified countries use the standard price.
export const BILLING_COUNTRY_CODES = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ ' +
  'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
  'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP ' +
  'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ ' +
  'NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ ' +
  'TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'
).split(' ');

const LOW_INCOME = new Set(
  'AF BF BI CF TD CD ER ET GM GW KP LR MG MW ML MZ NE RW SL SO SS SD SY UG YE'.split(' '),
);
const LOWER_MIDDLE_INCOME = new Set(
  'AO BD BJ BT BO KH CM KM CG CI DJ EG SZ GH GN HT HN IN KE KI KG LA LB LS MR MA MM NA NP NI NG PK PG ST SN SB TJ TZ TL TG TN UZ VU VE PS ZM ZW'.split(
    ' ',
  ),
);
const UPPER_MIDDLE_INCOME = new Set(
  'AL DZ AR AM AZ BY BZ BA BW BR CV CN CO CU DM DO EC SV GQ FJ GA GE GD GT ID IR IQ JM JO KZ XK LY MY MV MH MU MX FM MD MN ME MK PY PE PH WS RS ZA LK LC VC SR TH TO TR TM TV UA VN'.split(
    ' ',
  ),
);

export type PricingBand = {
  id: string;
  label: string;
  coefficient: number;
  isDefault: boolean;
  sortOrder: number;
};

export type SubscriptionPriceOverride = {
  id: string;
  planId: string;
  countryCode: string | null;
  amount: number;
  label: string | null;
  startsAt: string | null;
  endsAt: string | null;
  enabled: boolean;
  /** Last admin edit; resolves equally specific overlapping overrides. */
  updatedAt?: string;
};

/**
 * A discount is a policy, not a coupon: the customer never types a code. The
 * backend applies the best matching enabled policy to a quote automatically.
 * `code` is an internal key kept for payment snapshots and audit.
 */
export type SubscriptionDiscount = {
  id: string;
  code: string;
  label: string | null;
  kind: 'percent' | 'amount';
  value: number;
  planId: string | null;
  subscriptionKind: 'owner' | 'consumer' | null;
  countryCodes: string[];
  startsAt: string | null;
  endsAt: string | null;
  /** Optional global cap for this policy. Never a per-account limit. */
  maxRedemptions: number | null;
  /** Redemptions already reserved or completed; loaded with the policy. */
  redemptions?: number;
  /** Higher wins when several policies match the same quote. */
  priority: number;
  enabled: boolean;
};

export type SubscriptionPricingConfig = {
  version: string;
  /** Master switch: when false, no discount policy applies anywhere. */
  discountsEnabled: boolean;
  bands: PricingBand[];
  countryBands: Record<string, string>;
  overrides: SubscriptionPriceOverride[];
};

export type SubscriptionPriceQuote = {
  countryCode: string | null;
  coefficient: number;
  version: string;
  /** Canonical catalog price before regional adjustment and discounts. */
  baseAmount: number;
  /** Regional price before the discount. */
  listAmount: number;
  /** Final collection amount (list minus discount). */
  amount: number;
  currency: 'USD';
  /** Maximum authorized hold; regional prices may exceed the canonical base. */
  holdAmount: number;
  priceSource: 'standard' | 'band' | 'override';
  priceSourceLabel: string | null;
  discountAmount: number;
  discountCode: string | null;
  discountLabel: string | null;
};

export type AccountRegion = {
  countryCode: string | null;
  city: string | null;
  source: 'gps' | 'manual' | 'ip' | null;
};

export type RegionChangeNotice = {
  kind: 'owner' | 'consumer';
  planName: string;
  accessUntil: string;
  nextPrice: number;
  currency: 'USD';
};

export function normalizeBillingCountry(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  return BILLING_COUNTRY_CODES.includes(code) ? code : null;
}

function cents(value: number | string | null): number {
  const amount = Math.round(Number(value ?? 0) * 100);
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new Error('Invalid subscription base price');
  }
  return amount;
}

/** Regional quotes round half up to $0.50; standard catalog prices stay exact. */
function regionalCents(baseCents: number, coefficient: number): number {
  if (baseCents === 0 || coefficient === 1) return baseCents;
  return Math.min(baseCents, Math.max(50, Math.round((baseCents * coefficient) / 50) * 50));
}

function activeOverride(
  overrides: SubscriptionPriceOverride[],
  planId: string,
  countryCode: string | null,
  now: Date,
): SubscriptionPriceOverride | null {
  const active = overrides
    .filter(
      (row) =>
        row.enabled &&
        row.planId === planId &&
        (row.countryCode === null || row.countryCode === countryCode) &&
        (row.startsAt === null || new Date(row.startsAt) <= now) &&
        (row.endsAt === null || new Date(row.endsAt) > now),
    )
    .sort((a, b) => {
      // A country-specific override beats a global one; the newest edit wins
      // among equally specific rows so an admin can correct a mistake.
      if ((a.countryCode === null) !== (b.countryCode === null)) {
        return a.countryCode === null ? 1 : -1;
      }
      const startA = a.startsAt ? new Date(a.startsAt).getTime() : 0;
      const startB = b.startsAt ? new Date(b.startsAt).getTime() : 0;
      if (startA !== startB) return startB - startA;
      // Use the edit time, not the random UUID: the newest correction wins.
      const updatedA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      const updatedB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      if (updatedA !== updatedB) return updatedB - updatedA;
      return b.id.localeCompare(a.id);
    });
  return active[0] ?? null;
}

function discountAmountCents(discount: SubscriptionDiscount | null, listCents: number): number {
  if (!discount) return 0;
  const raw =
    discount.kind === 'percent'
      ? Math.round((listCents * Math.round(discount.value * 100)) / 10000)
      : Math.round(discount.value * 100);
  return Math.min(listCents, Math.max(0, raw));
}

export type DiscountContext = {
  planId: string;
  kind: 'owner' | 'consumer';
  country: string | null;
  now?: Date;
};

function discountSpecificity(discount: SubscriptionDiscount): number {
  return (
    (discount.planId ? 4 : 0) +
    (discount.subscriptionKind ? 2 : 0) +
    (discount.countryCodes.length > 0 ? 1 : 0)
  );
}

/**
 * Every policy that could apply to this quote, best first. Pure: callers pass
 * the loaded policy rows (with their current redemption counts). A policy with
 * a global cap that is already consumed is excluded.
 */
export function rankSubscriptionDiscounts(
  discounts: SubscriptionDiscount[],
  context: DiscountContext,
  options: { discountsEnabled?: boolean } = {},
): SubscriptionDiscount[] {
  if (options.discountsEnabled === false) return [];
  const now = context.now ?? new Date();
  const country = normalizeBillingCountry(context.country);
  return discounts
    .filter((discount) => {
      if (!discount.enabled) return false;
      if (discount.startsAt && new Date(discount.startsAt) > now) return false;
      if (discount.endsAt && new Date(discount.endsAt) <= now) return false;
      if (discount.subscriptionKind && discount.subscriptionKind !== context.kind) return false;
      if (discount.planId && discount.planId !== context.planId) return false;
      if (
        discount.countryCodes.length > 0 &&
        (!country || !discount.countryCodes.includes(country))
      ) {
        return false;
      }
      if (
        discount.maxRedemptions != null &&
        (discount.redemptions ?? 0) >= discount.maxRedemptions
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.priority !== b.priority) return b.priority - a.priority;
      const specificity = discountSpecificity(b) - discountSpecificity(a);
      if (specificity !== 0) return specificity;
      const startA = a.startsAt ? new Date(a.startsAt).getTime() : 0;
      const startB = b.startsAt ? new Date(b.startsAt).getTime() : 0;
      if (startA !== startB) return startB - startA;
      return b.id.localeCompare(a.id);
    });
}

/** A fixed discount at or above the price is not applicable, not a 1-cent charge. */
export function discountAppliesToAmount(
  discount: SubscriptionDiscount,
  listAmount: number,
): boolean {
  const listCents = Math.round(Number(listAmount) * 100);
  return !(discount.kind === 'amount' && Math.round(discount.value * 100) >= listCents);
}

/**
 * The policy a quote should use: the best ranked one whose discount actually
 * lowers the given list price. Returns null when none applies.
 */
export function selectSubscriptionDiscount(
  discounts: SubscriptionDiscount[],
  context: DiscountContext,
  listAmount: number,
  options: { discountsEnabled?: boolean } = {},
): SubscriptionDiscount | null {
  return (
    rankSubscriptionDiscounts(discounts, context, options).find((discount) =>
      discountAppliesToAmount(discount, listAmount),
    ) ?? null
  );
}

/**
 * Compute one plan's quote from a loaded policy. `discount` must already be
 * validated for this account/plan/country; this function only does arithmetic.
 */
export function quoteSubscriptionPriceWithConfig(input: {
  planId: string;
  basePrice: number | string | null;
  country: string | null;
  config: SubscriptionPricingConfig;
  discount?: SubscriptionDiscount | null;
  now?: Date;
}): SubscriptionPriceQuote {
  const baseCents = cents(input.basePrice);
  const countryCode = normalizeBillingCountry(input.country);
  const now = input.now ?? new Date();
  if (baseCents === 0) {
    return {
      countryCode,
      coefficient: 1,
      version: input.config.version,
      baseAmount: 0,
      listAmount: 0,
      amount: 0,
      currency: 'USD',
      holdAmount: 0,
      priceSource: 'standard',
      priceSourceLabel: null,
      discountAmount: 0,
      discountCode: null,
      discountLabel: null,
    };
  }
  const override = activeOverride(input.config.overrides, input.planId, countryCode, now);
  const bandId = countryCode ? input.config.countryBands[countryCode] : undefined;
  const band = input.config.bands.find((row) => row.id === bandId);
  const defaultBand = input.config.bands.find((row) => row.isDefault);
  const coefficient = band?.coefficient ?? defaultBand?.coefficient ?? 1;

  let listCents: number;
  let source: SubscriptionPriceQuote['priceSource'];
  if (override) {
    listCents = Math.round(override.amount * 100);
    source = 'override';
  } else if (band) {
    listCents = regionalCents(baseCents, coefficient);
    source = 'band';
  } else {
    listCents = baseCents;
    source = 'standard';
  }

  // A fixed discount larger than the price is never silently turned into a
  // one-cent charge; it simply does not apply to this plan.
  const applicableDiscount =
    input.discount &&
    !(input.discount.kind === 'amount' && Math.round(input.discount.value * 100) >= listCents)
      ? input.discount
      : null;
  const discountCents = discountAmountCents(applicableDiscount, listCents);
  const finalCents = Math.max(1, listCents - discountCents);
  const effectiveCoefficient =
    baseCents > 0 ? Math.round((listCents / baseCents) * 10000) / 10000 : coefficient;

  return {
    countryCode,
    coefficient: source === 'band' ? coefficient : effectiveCoefficient,
    version: input.config.version,
    baseAmount: baseCents / 100,
    listAmount: listCents / 100,
    amount: finalCents / 100,
    currency: 'USD',
    holdAmount: Math.max(baseCents, listCents) / 100,
    priceSource: source,
    // The label is display-only and is not snapshotted on the payment intent;
    // keeping it null makes the quote and the finalized snapshot comparable.
    priceSourceLabel: null,
    discountAmount: discountCents / 100,
    discountCode: applicableDiscount?.code ?? null,
    // Display labels are not part of the immutable intent snapshot.
    discountLabel: null,
  };
}

/**
 * Legacy static quote retained for offline/unit use. Production quotes come
 * from the database-backed configuration.
 */
export function quoteSubscriptionPrice(
  basePrice: number | string | null,
  country: string | null,
): SubscriptionPriceQuote {
  return quoteSubscriptionPriceWithConfig({
    planId: 'legacy',
    basePrice,
    country,
    config: STATIC_CONFIG,
  });
}

/** Seed policy mirrored from the database migration; used only by the legacy quote. */
export const STATIC_CONFIG: SubscriptionPricingConfig = {
  version: SUBSCRIPTION_PRICING_VERSION,
  discountsEnabled: true,
  bands: [
    { id: 'standard', label: 'Standard', coefficient: 1, isDefault: true, sortOrder: 0 },
    {
      id: 'upper_middle',
      label: 'Upper-middle income',
      coefficient: 0.7,
      isDefault: false,
      sortOrder: 1,
    },
    {
      id: 'lower_middle',
      label: 'Lower-middle income',
      coefficient: 0.5,
      isDefault: false,
      sortOrder: 2,
    },
    { id: 'low', label: 'Low income', coefficient: 0.35, isDefault: false, sortOrder: 3 },
  ],
  countryBands: Object.fromEntries([
    ...Array.from(LOW_INCOME, (code) => [code, 'low'] as const),
    ...Array.from(LOWER_MIDDLE_INCOME, (code) => [code, 'lower_middle'] as const),
    ...Array.from(UPPER_MIDDLE_INCOME, (code) => [code, 'upper_middle'] as const),
  ]),
  overrides: [],
};

/**
 * Older clients may omit a quote or only send the fields they know. Every
 * provided field must match; extra/unknown fields are rejected. The server
 * always recomputes from the database, so omission cannot lower a price.
 */
export function matchesSubscriptionQuote(
  expected: unknown,
  actual: SubscriptionPriceQuote,
): boolean {
  if (expected === undefined) return true;
  if (!expected || typeof expected !== 'object' || Array.isArray(expected)) return false;
  const value = expected as Record<string, unknown>;
  const allowed = new Set(Object.keys(actual));
  for (const [key, provided] of Object.entries(value)) {
    if (!allowed.has(key)) return false;
    if (!Object.is(provided, actual[key as keyof SubscriptionPriceQuote])) return false;
  }
  return true;
}
