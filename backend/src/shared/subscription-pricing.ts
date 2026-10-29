/**
 * Product policy, not an exchange rate or a live economic feed. Income groups:
 * World Bank FY27, reviewed 2026-10-29:
 * https://datahelpdesk.worldbank.org/knowledgebase/articles/906519-world-bank-country-and-lending-groups
 * Bump the version whenever coefficients, country assignments or rounding change.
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

export type SubscriptionPriceQuote = {
  countryCode: string | null;
  coefficient: number;
  version: string;
  baseAmount: number;
  amount: number;
  currency: 'USD';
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

/** Regional quotes round half up to $0.50; standard catalog prices stay exact. */
export function quoteSubscriptionPrice(
  basePrice: number | string | null,
  country: string | null,
): SubscriptionPriceQuote {
  const baseCents = Math.round(Number(basePrice ?? 0) * 100);
  if (!Number.isSafeInteger(baseCents) || baseCents < 0) {
    throw new Error('Invalid subscription base price');
  }
  const countryCode = normalizeBillingCountry(country);
  const basisPoints =
    countryCode && LOW_INCOME.has(countryCode)
      ? 3500
      : countryCode && LOWER_MIDDLE_INCOME.has(countryCode)
        ? 5000
        : countryCode && UPPER_MIDDLE_INCOME.has(countryCode)
          ? 7000
          : 10000;
  // Keep the rounding in integer cents/basis points. Tiny custom catalog prices
  // stay positive without ever charging more than their canonical amount.
  const amountCents =
    baseCents === 0 || basisPoints === 10000
      ? baseCents
      : Math.min(baseCents, Math.max(50, Math.round((baseCents * basisPoints) / 500000) * 50));
  return {
    countryCode,
    coefficient: basisPoints / 10000,
    version: SUBSCRIPTION_PRICING_VERSION,
    baseAmount: baseCents / 100,
    amount: amountCents / 100,
    currency: 'USD',
  };
}

/** Older clients may omit a quote. Supplied quotes are checked, never trusted. */
export function matchesSubscriptionQuote(
  expected: unknown,
  actual: SubscriptionPriceQuote,
): boolean {
  if (expected === undefined) return true;
  if (!expected || typeof expected !== 'object') return false;
  const value = expected as Record<string, unknown>;
  return (Object.keys(actual) as (keyof SubscriptionPriceQuote)[]).every(
    (key) => value[key] === actual[key],
  );
}
