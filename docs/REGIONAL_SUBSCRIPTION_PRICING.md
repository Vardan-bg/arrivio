# Regional subscription pricing and region confirmation

Each subscription_plans row retains one canonical monthly USD price and its
existing features. One confirmed usage region applies to Personal and Business.
There are no region-specific plans or subscription rows.

## Launch catalog, reviewed 2026-10-29

These are normal monthly USD prices for the new product, without an annual
commitment or an expiring sale. The two subscription kinds stay separate:

| Audience / plan | Previous base | New base (1.00) | 0.70 |  0.50 |  0.35 |
| --------------- | ------------: | --------------: | ---: | ----: | ----: |
| User / Free     |            $0 |              $0 |   $0 |    $0 |    $0 |
| User / Personal |         $4.99 |              $3 |   $2 | $1.50 |    $1 |
| User / Pro      |         $9.99 |              $7 |   $5 | $3.50 | $2.50 |
| Owner / Free    |            $0 |              $0 |   $0 |    $0 |    $0 |
| Owner / Premium |           $99 |             $20 |  $14 |   $10 |    $7 |

- Personal sells convenience to a frequent visitor: personal forecast windows,
  reminders and freed-slot tools. Ordinary booking remains available on Free.
  $3 lowers the barrier while the public catalog and repeat usage are still growing.
- Pro is a user subscription for booking on behalf of clients, maintaining the
  client list, paid/not-paid tracking and CSV export. $7 fits a lightweight
  coordination tool; it is separate from managing an organization.
- Premium is an owner subscription for unlimited queues, analytics and the
  Operations Room. $20 is a low-entry organization price compared with the old
  $99, and is not a per-operator fee. An account may hold both kinds independently.

Market context from official prices checked on 2026-10-29:
[SimplyBook.me](https://simplybook.me/en/pricing) lists Basic at $13.90/month and
Standard at $29.90/month with monthly billing.
[Calendly](https://calendly.com/pricing) lists Standard at $10/seat/month with
annual billing; its invitees do not need a paid seat. These are reference points,
not feature-equivalent products. The launch prices above are our assessment of
current value and adoption friction, not measured willingness-to-pay or a margin forecast.

## Regional coefficients and rounding

| Country income group                               | Coefficient | Examples                 |
| -------------------------------------------------- | ----------: | ------------------------ |
| High income, unclassified, or absent quote country |        1.00 | US, Germany, Russia      |
| Upper middle income                                |        0.70 | Armenia, Georgia, Brazil |
| Lower middle income                                |        0.50 | India, Egypt, Nigeria    |
| Low income                                         |        0.35 | Ethiopia, Rwanda         |

Groups use a reviewed snapshot of the
[World Bank FY27 classification](https://datahelpdesk.worldbank.org/knowledgebase/articles/906519-world-bank-country-and-lending-groups),
reviewed 2026-10-29. Coefficients are our product policy, not World Bank
recommendations, purchasing-power estimates, or exchange rates.

Policy lives in backend/src/shared/subscription-pricing.ts. Bump
SUBSCRIPTION_PRICING_VERSION after changing a coefficient or country assignment.
Policy v2 calculates integer cents times integer basis points and rounds regional
prices to the nearest $0.50 (ties round up). For Armenia, Personal is $2, Pro is
$5 and owner Premium is $14. Free stays zero. Standard/unclassified countries
keep the canonical price exactly; tiny custom prices stay positive and never
exceed their base price. All launch prices in every country end in .00 or .50.
The coefficient is an input before rounding, so the UI shows the final regional
price and standard price without promising an exact percentage reduction.
Currency stays USD. Features, commissions and subscription duration do not change.

## First visit and last confirmed usage region

- LocationProvider starts without a geographic fallback. There is no implicit
  Armenia/Yerevan region.
- On the first visit, a same-origin request to the Cloudflare Pages Function
  `/geo/ip-region` suggests an approximate country and city from the edge
  connection metadata (`request.cf`). Native builds call the same route on
  `EXPO_PUBLIC_SITE_URL`. It sends no app token or referrer and the app does not
  retain the IP. Coordinates are rounded to two decimal places; account-region
  APIs retain no coordinates or street.
- RegionConfirmation shows a compact nonblocking card on every first landing.
  The visitor explicitly accepts the suggestion, requests device geolocation,
  or chooses a city/area using the shared LocationChip map. Public browsing
  remains available. GPS permission is requested only after pressing its button.
- An IP suggestion is not a confirmed region. It cannot personalize nearby
  services, update the account price region, or enable checkout until accepted.
  Manual selection and an explicit successful GPS selection confirm the region.
- The cache lasts six hours for IP detection. Saved manual/GPS choices retain
  precedence. A refreshed IP suggestion in a different country needs confirmation
  again; a late response never overwrites a newer manual selection.
- A failed (or unavailable) IP lookup is not retried for one hour per device;
  the successful result still caches for six hours. IP failure, malformed
  responses or a five-second timeout leave the location unknown and retain the
  map/GPS choices.
- Confirmed country/city/source are synchronized to account_regions on use and
  before loading subscription prices. The backend requires confirmed=true.
  RLS denies direct client table access. A locale, event country, IP header or
  URL query is not a price input.
- The shared picker works on the home page and Subscription page. There is no
  separate billing-country dropdown or permanent country lock.

Cloudflare geolocates the connection at its edge and the Pages Function returns
only country, city/region and rounded coordinates; there is no third-party
lookup, API key, paid service or quota. The free plan includes `request.cf`, so
this adds no cost. Detection is a best-effort suggestion with a manual fallback;
it does not establish residency or detect VPN abuse.

## Paid periods and region-change notifications

Changing country never shortens access, recalculates an existing payment or
creates a charge. The backend returns one in-app notice for each active paid
product (including temporary access gifts) when the confirmed country changes.
It includes the unchanged access end date and the price of the next subscription.
A same-country city correction or repeated synchronization produces no new notice.

RegionChangeNotification explains the change immediately, including when a
same-country city correction is queued while the country update is saving.
The Subscription page keeps the access end date and next regional price visible
for all active paid-plan periods, including legacy payments and access gifts
without a paid_pricing snapshot. Automatic renewal is off.

After expiry, Subscribe again permits an explicit purchase at the current
region price. Both checkout routes refuse early repurchase of the same active
plan, avoiding an accidental replacement of remaining paid days. No recurring
billing is introduced. Free switches and new gifts clear paid_pricing.

## Checkout snapshots

GET /api/account/plans keeps plan IDs and returns regional price_monthly,
canonical base_price_monthly and a pricing quote. Both hosted and mock checkouts
recalculate it on the server. A region must already be confirmed.

New clients echo the displayed quote. Any changed amount, country, coefficient,
version or currency returns 409 subscription_price_changed before an intent is
created or the bank is called; the page refreshes and requires another explicit
payment action. Clients may omit a quote, but never supply the charged amount.

Each intent freezes amount, currency, pricing_base_amount, pricing_coefficient,
billing_country_code and pricing_version. The bank callback verifies the saved
amount and stores that quote as account_subscriptions.paid_pricing. Later
country, catalog or policy changes do not rewrite it. Repeated callbacks remain
idempotent. Legacy intents without metadata still complete at their saved amount.

Region updates and checkout starts serialize on the profile row. A country can
change while an older checkout is pending: that checkout still buys its original
quote, while subsequent purchases use the latest confirmed region. Duplicate
checkout prevention and the existing 30-minute abandoned-checkout retry remain.

## Public pages and search crawlers

Every localized URL exports the same public catalog for all visitors to that
URL. Language does not imply a country. Static rendering does not request IP,
GPS or browser storage and does not render the first-visit card. The card after
hydration is nonblocking and never replaces public content or links.

Without a confirmed region, home leads with worldwide popular events, ranked
by public going_count, and general service cards. It does not lead with the
nearest dates or claim geographic proximity. The export separately queries the
top popular occurrences, including ones outside the first chronological batch;
it never reads private RSVP rows to infer popularity. Per-locale entity text
and crawlable links remain available without JavaScript. Runtime API failures
preserve already exported cards. Nearby service ranking activates only after
confirmation; date segments remain available for confirmed visitors.

There is no crawler detection, IP-based redirect, geographic robots rule or
special bot content. The robot's IP identifies its own network, not a future
reader. Google recommends separate language URLs and warns about relying on
IP-adaptive content:
[Google Search Central](https://developers.google.com/search/docs/specialty/international/locale-adaptive-pages).

## Rollout and rollback

Apply 20261107000100_regional_subscription_pricing.sql before the backend, then
ship the client. This first migration adds account_regions, nullable payment snapshots
and nullable paid_pricing. Existing plans, access dates and payment amounts stay
unchanged. Older clients without a confirmed account region must update to
confirm it before checkout; they cannot be charged silently at an assumed price.

For the launch price revision, apply
20261107000200_launch_subscription_prices.sql and ship policy v2 plus the updated
price label. The migration updates only the five existing catalog prices and
is safe to reapply. It changes neither features nor access dates nor payment
snapshots. An in-flight v1 checkout still finalizes at its original cent amount;
an old displayed quote must refresh before starting a new checkout.

New English labels are bundled. Other UI languages follow the existing
admin-managed draft/publish process and English fallback until published.

For rollback, restore the prior client/backend together and retain the added
schema/data. Old callbacks still use saved intent amounts. Do not drop metadata
while a deployed version may read it.

To roll back launch pricing, restore the prior policy and catalog values from
the table above in a new migration (or the saved pre-rollout catalog if it was
customized). Retain existing v1/v2 payment metadata; never reprice an existing
intent or paid period. The schema additions do not need to be removed.

Implementation applies the migration only to local Docker Postgres. Integration
tests use a stubbed bank, and the browser proof uses mock payment with external
delivery disabled. Hosted migration, merchant verification and production
deployment remain separate release work.
