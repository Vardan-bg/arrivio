# Legal copy review — policies, terms and pricing

Status: **draft for human legal review**. The pages under `/[locale]/legal/*`
are implemented and wired into registration, the account menu and public
footers. They are not a substitute for advice from a qualified lawyer in the
operator's jurisdiction.

This document is the fact-check sheet: every material claim in the generated
copy is mapped to the code or schema that supports it, followed by the open
decisions that must be settled before publication. Update the effective dates
and consent versions in `backend/src/shared/legal.ts` when a document changes.

## 1. Deployment facts that must be confirmed

| Setting | Env var | Current fallback | Notes |
| --- | --- | --- | --- |
| Operator name | `EXPO_PUBLIC_LEGAL_ENTITY_NAME` | `attnd.io` | Replace with the registered legal entity. |
| Contact mailbox | `EXPO_PUBLIC_LEGAL_CONTACT_EMAIL` | `support@attnd.io` | Must be monitored and deliverable. Verify the mailbox/domain first. |
| Postal address | `EXPO_PUBLIC_LEGAL_ENTITY_ADDRESS` | empty | Add if your jurisdiction requires a published address. |
| Governing law | `EXPO_PUBLIC_LEGAL_JURISDICTION` | `the Republic of Armenia` | Confirm with counsel. Place of establishment, not the bank's country. |
| Minimum age | `LEGAL_MIN_AGE` in `backend/src/shared/legal.ts` | 16 | Confirm against local child-consent rules. |
| Effective date | `LEGAL_EFFECTIVE_DATE` | `2026-11-23` | Set the actual publication date. |
| Policy versions | `TERMS_VERSION`, `PRIVACY_VERSION`, `COOKIE_VERSION` | `2026-10-31` / `2026-11-23` / `2026-11-23` | Signup records the first two; bump on material changes. |

The app cannot invent a company address or jurisdiction. Publishing with the
fallbacks is acceptable only if the operator really trades as `attnd.io`, uses
that mailbox and is established in Armenia.

## 2. Claim-by-claim evidence

### Accounts and authentication

| Claim | Evidence |
| --- | --- |
| Accounts use name, email, password | `backend/src/routes/auth.ts` signup body; `auth.users`, `profiles`. |
| Passwords are bcrypt hashes, never stored plaintext | `passwordHashRounds`, `bcrypt.hash` in signup/reset/change. |
| Password reset links are single-use, hashed and expire in 60 minutes | `20261108000000_account_lifecycle.sql` (`password_reset_tokens`), `auth.ts` request/confirm routes. |
| Changing/resetting a password invalidates other API sessions | `profiles.token_version`, `session-version.ts`, `plugins/auth.ts` `requireAuth`. Tokens without `ver` are version 0. |
| Signup records accepted policy versions and a one-way email hash | `account_consents`, signup transaction, `POLICY_VERSIONS`. |
| Self-service deletion requires password + typed email | `POST /api/account/delete` in `auth.ts`; `account/security.tsx`. |
| Admin/reviewer accounts cannot self-delete | Same route returns `admin_account_requires_support`. |
| One account = one organization | `organizations_owner_id_uidx`; registration policy. |
| New organizations are reviewed before public discovery | `organizations.status`, `/api/admin/orgs`, browse filters on `confirmed`. |
| Monitor credentials are shown once and emailed to the owner | `routes/monitors.ts`; `monitorCredentialsEmail`; password column was dropped. |

**Known limitation:** token-version revocation is enforced by the Fastify API.
PostgREST reads authenticate the JWT directly and do not check
`profiles.token_version`; a stolen old token can still read RLS-scoped rows until
it expires. The copy therefore says "API sessions", not "all devices". Do not
promise a global logout until a database-side session check or shorter-lived
tokens are implemented.

### Bookings, events and attendee data

| Claim | Evidence |
| --- | --- |
| Bookings/tickets carry slot, code, position, status, check-in history | `tickets` table; booking/ticket routes. |
| Attendance guests may supply name/email/phone | `attendance_registrations` guest fields. |
| Check-in secrets are stored hashed/encrypted | `qr_secret_hash`, `manage_token_hash`, `recovery_code_hash`, encrypted variants. |
| Organizers see their own attendee/booking data | `is_queue_staff` / RLS and backend authz. |
| Customer deletion keeps bookings with the organizer but removes the account link | `tickets_user_id_fkey` and `payment_intents_user_id_fkey` `ON DELETE SET NULL`; account-deletion test. |
| Owner deletion removes the organization, queues and bookings in them | `organizations.owner_id` cascade, `queues.owner_id` cascade, `tickets.queue_id` cascade. Disclosed in the deletion policy. |

### Payments and subscriptions

| Claim | Evidence |
| --- | --- |
| Card data is entered on Ameria's page and not stored by attnd.io | `lib/ameria.ts`; hosted `payPageBaseUrl`; no card columns. |
| Subscription billing periods are 30 days | `account.ts` mock-pay and `subscription-payments.ts` finalize (`30 * 86400000`). |
| Paid plans do not auto-renew | No stored card/renewal job; subscription page says `autoRenewOff`; expiry degrades entitlements. |
| Regional price uses confirmed country and issuer country | `subscription-pricing.ts`, `account_regions`, `account_billing_countries`, quote snapshot columns. |
| A country mismatch can refuse/review the payment | `subscription-payments.ts` reasons `bank_country_mismatch`, `billing_country_review_required`. |
| Two-step authorization holds up to the larger of catalog/list | `authorized_amount = pricing.holdAmount`; `holdAmount = max(base, list)` in `shared/subscription-pricing.ts`. |
| Final capture equals the discounted quote | `pricing.amount` after discount; capture uses intent amount. |
| Price changes re-quote open checkouts | `pricing_version`, `matchesSubscriptionQuote`, `subscription_price_changed`; reconciliation compares list price. |
| Discounts are one per purchase, can be plan/kind/country/window/limit scoped | `subscription_discounts`; `checkDiscount`; `reserveDiscount`. |
| Fixed discounts larger than a plan price are not silently charged | `quoteSubscriptionPriceWithConfig` refuses to apply; checkout returns `discount_not_applicable`. |
| Welcome gifts end automatically and have no cash value | `subscription-promo.ts`, `subscription_promotions`, admin campaigns. |
| Ticket payments are not processed by the platform | `features.faq.a4`; booking flow collects no money; monetization decision in `AGENTS.md`. |
| Business plan commission is not collected today | Ticket payments frozen; terms state the rate is shown but not collected through the platform. |

### Data flows and processors

| Disclosure | Evidence |
| --- | --- |
| Supabase for database/storage | `src/lib/supabase.ts`, backend `DATABASE_URL`, storage buckets. |
| Resend for transactional email | `backend/src/lib/email.ts` (`api.resend.com`). |
| Crisp for optional support chat | `src/lib/support-chat*.ts`, `routes/crisp-bot.ts`. |
| Google Analytics 4 for consent-gated website usage statistics | `src/lib/web-analytics.ts`, `src/hooks/use-google-analytics.ts`, Cookie settings. |
| Google Analytics for Firebase (optional app usage statistics) | `src/lib/firebase-analytics.ts`, `src/contexts/app-analytics.tsx`, `firebase.json` (`analytics_auto_collection_enabled: false`). |
| Sentry for crash and error diagnostics | `src/lib/sentry.ts`, `backend/src/lib/sentry.ts`, `backend/src/shared/observability.ts`. |
| Camera/QR frames processed on device, not stored | `src/components/qr-scanner.tsx`, monitor check-in flow. |
| CSV guest-list import processed into registrations | `src/app/[locale]/owner/queues/[id]/attendees/import.tsx`, backend attendance import. |
| AI providers for translation/support | `backend/src/lib/ai.ts`, `aiPurposes.ts`, `support-bot.ts`. |
| OpenStreetMap/Nominatim for geocoding | `src/lib/geocode.ts`, `backend/src/routes/geo.ts`. |
| Cloudflare edge geolocation for IP region suggestions | `functions/geo/ip-region.ts`, `src/lib/ip-region.ts`. |
| Apple/Google maps on native | `src/components/location-picker.tsx` (`react-native-maps`). |
| Expo push delivery | `src/lib/push.ts`, `lib/notify.ts`. |
| No advertising or cross-site analytics | No ad SDK, pixel or remarketing. Product metrics are first-party SQL (`routes/admin.ts`); website analytics is consent-gated GA4 with advertising features off (`src/lib/web-analytics.ts`). |
| Application logs omit query values and auth headers | `backend/src/lib/request-logging.ts`, `api-client.ts`, `ApiError`. |

### Cookies / browser storage

| Claim | Evidence |
| --- | --- |
| Auth token and preferences use browser local storage | `src/lib/token-store.ts`, `src/lib/storage.ts`, theme/locale/records-view hooks. |
| Language preference is a necessary first-party cookie | `src/lib/i18n/locale-cookie.ts` writes `attndio_lang` only on an explicit choice; `functions/index.ts` reads it at `/` for the initial redirect. No advertising or cross-site use. |
| Crisp loads only when support is opened | `support-chat.web.ts` (`autoload: false`, `load()` inside `show/open`). |
| Ameria hosted page may set its own cookies | External redirect in `lib/api/payment.ts` / `payment/redirect.ts`. |
| Granular optional consent in the cookie banner | `src/components/cookie-confirmation.tsx`, `src/contexts/cookie-consent.tsx`: necessary only, analytics, support chat, or both; both optional purposes are independent. |
| Google Analytics loads only after analytics consent | `src/lib/web-analytics.ts`, `src/hooks/use-google-analytics.ts`: loader plus explicit SPA page views, `send_page_view: false`, embed/device frames excluded, withdrawal reloads to stop the tag. |
| GA4 property scope | Property `attnd.io` (555140722), web stream `G-GQVTMQTX1L`; page path, referrer, approximate IP region and device info only; no names, emails, bookings or support messages; advertising/remarketing features disabled. |

### Account deletion and retention

| Claim | Evidence |
| --- | --- |
| Deletion removes profile, email, preferences, devices, watches/offers, support identity | Cascades from `auth.users`/`profiles`; support identity tables reference `auth.users` with cascade. |
| Email delivery log rows for the address are deleted | `POST /api/account/delete` deletes `email_log` by address. |
| Payment/financial history can survive with a null user reference | Set-null FKs; deletion policy wording is deliberately qualified for owner-owned queue cascades. |
| Consent audit keeps only version/time/email hash | `account_consents.user_id` set null; `email_hash` retained. |
| Deletion audit keeps timestamp/hash/flags | `account_deletions` (no email, no profile FK). |
| Pending checkouts cannot complete against a deleted account | Deletion fails open intents; `finalizeSubscriptionPayment` throws on missing user. |
| Deletion email is sent | `accountDeletedEmail` in `lib/email.ts`; best effort. |
| Backups may retain data briefly | No claim of instant backup erasure; wording is intentionally limited. |

## 3. Consistency audit of existing product copy

Checked and aligned:

- `features.faq.a4` says paid queue tickets are paid to the organizer at the
  venue and attnd.io does not process ticket payments. Terms §6 and the
  Subscription Policy §11 say the same.
- Subscription screen says paid periods do **not** auto-renew and shows the
  welcome gift's end date. Terms §7/§8 and Subscription Policy §6/§9 match.
- Subscription screen shows a regional price, a maximum hold and the final
  collection amount. Terms §8 and Subscription Policy §5 describe the hold.
- The welcome-gift banner says opening the app activates a free plan for a
  limited time. Subscription Policy §9 describes it as promotional access with
  no cash value and automatic expiry.
- The business plan card shows a commission rate. Subscription Policy §11
  explains that ticket payments are not currently processed, so the rate is not
  collected through the platform. **Product decision:** if commissions are
  meant to be charged some other way, this copy must change before launch.
- The queue page shows a paid price with "pay at the venue". Terms §6 matches.
- `account.billing.free` / `autoRenewOff` copy matches the absence of renewal.
- The deletion screen warns owners about organization/queue/booking loss; the
  Account Deletion Policy says the same.

Potential contradictions to watch:

- **"Monthly"** in the UI means a 30-day prepaid period, not a calendar month.
  The policies say 30 days. Avoid marketing copy that implies automatic monthly
  billing.
- **Regional price vs. catalog price.** The pricing page must always show both
  the regional price and any discount before payment. The current subscription
  screen does.
- **Discount marketing.** Do not advertise a discount as permanent or
  guaranteed. The admin can disable a code at any time; terms reserve that.
- **Commission rates.** Because ticket payments are frozen, do not describe
  Business plans as "lower fees" unless the features copy is changed to explain
  that no ticket fees are currently collected. The owner-plan SEO copy and the
  plan feature list were changed to say the reduced rate applies *when ticket
  payments are enabled*; keep future marketing copy consistent.
- **Support assistant.** The privacy policy says support messages may be
  processed by AI providers. Keep the Crisp/admin configuration consistent; do
  not claim human-only support.

## 4. Open legal/product decisions

1. **Entity and address.** Which legal entity contracts with users? Add the
   registered address and company number if required.
2. **Governing law and consumer forum.** Armenia is a placeholder. Confirm the
   jurisdiction, arbitration/venue clause and mandatory consumer protections in
   target markets (EU/UK especially).
3. **Refund policy.** The app currently states prepaid periods are
   non-refundable except where required by law. Confirm this is enforceable in
   each market; EU/UK consumers may have stronger withdrawal rights for digital
   services. Consider a short cooling-off rule and a manual refund path.
4. **Taxes/VAT.** Prices are USD and exclude tax unless checkout says
   otherwise. Confirm whether VAT/GST must be collected and shown, and whether
   the payment provider handles it.
5. **Regional pricing fairness.** Country bands are a commercial policy. Check
   non-discrimination, sanctions and currency rules in target markets.
6. **Age.** 16 is a placeholder; confirm child-consent rules and whether
   business accounts need an 18+ rule.
7. **Data protection roles.** Organizers are described as separate controllers
   for attendee data. Confirm whether a data-processing agreement (DPA) is
   needed for organizers and whether the platform is a processor for some data.
8. **International transfers.** Confirm the Supabase region, Resend/Crisp/AI
   subprocessors and the transfer mechanism (SCCs/UK addendum).
9. **Crisp retention.** Document Crisp's retention and whether support
   transcripts contain special-category data. Do not promise deletion from
   Crisp unless the provider supports it.
10. **AI subprocessors.** List the providers actually enabled in production and
    whether they train on submitted data. The policy currently names examples,
    not a fixed list.
11. **Marketing consent.** The product has no marketing opt-in yet. If added,
    add a lawful-basis/consent flow and update the Privacy Policy.
12. **Seller of record.** Confirm who is the merchant for subscriptions and
    which entity appears on the card statement.
13. **Store listings.** Apple/Google require a privacy policy URL and an account
    deletion route. Use `https://attnd.io/en/legal/privacy` and
    `https://attnd.io/en/legal/account-deletion`; keep the locale prefix for the
    store's primary language.
14. **Data safety / privacy labels.** Map the actual data types in the tables
    above to Apple's App Privacy and Google Play Data Safety forms. Do not
    declare "no data collected".
15. **Legal review of translations.** Machine-translated legal text is risky.
    Keep English authoritative (the pages say so) and have target-language
    counsel review high-traffic locales before relying on them.

## 5. Pricing control model (for the operator)

The pricing tables are intentionally data, not code:

- `subscription_plans.price_monthly` — catalog/base price. Admin tab
  **Pricing → Catalog prices**.
- `subscription_price_bands` + `subscription_price_band_countries` — income
  bands and country assignment. **Pricing → Regional price bands**.
- `subscription_price_overrides` — fixed amount for a plan, optionally limited
  to one country and a start/end window. **Pricing → Fixed price overrides**.
- `subscription_discounts` — percent or fixed code, scoped by plan/product/
  country/date/uses. **Pricing → Discount codes**.
- `subscription_pricing_config.version` — auto-bumped by triggers on every
  price/band/override/discount change. An open checkout is re-quoted and may be
  refused with `subscription_price_changed` so the user can review.

Operational rules:

- Never edit pricing tables directly in production without recording why; use
  the admin console so the version bump and validation run.
- Overlapping overrides are resolved deterministically (country-specific first,
  then latest start, then newest id). Disable old rows instead of relying on
  overlap.
- A used discount cannot be deleted (redemptions reference it); disable it.
  Payment records keep the code/amount snapshot even if the discount row is
  later removed.
- A base price change affects future quotes immediately, not active paid
  periods. Existing `paid_pricing` snapshots are immutable.
- If you add a new processor (analytics, maps, email vendor), update the Privacy
  Policy, Cookie Notice and the app-store data forms in the same change.

## 6. Pre-publication checklist

- [ ] Entity name, address, contact mailbox and jurisdiction set in the
      environment.
- [ ] Human legal review of Terms, Privacy, Cookies, Registration, Subscription
      and Account Deletion documents.
- [ ] Effective date and consent versions updated to the publication date.
- [ ] Resend domain verified; `EMAIL_FROM` is not a `@resend.dev` sandbox.
- [ ] `APP_WEB_URL` points at the production origin so reset links work.
- [ ] Password reset tested from a real inbox (link opens, token single-use).
- [ ] Account deletion tested on web and native (owner and customer).
- [ ] Apple App Privacy and Google Play Data Safety forms match the vendor list.
- [ ] Store listing privacy-policy and account-deletion URLs return 200 without
      sign-in.
- [ ] Cookie banner decision re-checked after adding any analytics/marketing.
- [ ] Support chat disclosure added to the Crisp welcome message.
- [ ] Commission/fee marketing copy reconciled with the frozen ticket-payment
      model.
