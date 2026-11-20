# Manual integration test accounts

These accounts exist in the local development database. Both use the local test
password `testpass123` and were created as ordinary customers on 2026-10-29, with
Free user plans and no pinned billing country. Their state can change during
manual testing; check it before reusing an account that must be unpinned.

| Account | Email |
| --- | --- |
| Manual Alice | `tester.vasya.pupkin+attndio-alice-20261029@gmail.com` |
| Manual Bob | `tester.vasya.pupkin+attndio-bob-20261029@gmail.com` |

These are separate application accounts and Crisp identities, using plus aliases
of the project's documented developer Gmail mailbox. They are not independently
created Gmail mailboxes. Do not send test messages or email unless explicitly requested.

On 2026-10-29, sign-in was checked for both accounts and Crisp returned each
correct email in its server-side `session:joined` response on a fresh browser
session. No visitor chat messages were sent. A new conversation with no messages
can return 404 from the saved-conversation metadata API; that alone does not mean
its email was rejected.

## Creating more accounts

1. Confirm that the application and backend use the local database. Do not reset
   existing users or change their email to prepare a test.
2. Use an unused alias such as
   `tester.vasya.pupkin+attndio-<purpose>-<unique-suffix>@gmail.com`, and create the
   account through the normal signup flow. Grant only the role needed by the test.
3. Verify sign-in with the supplied credentials and check the actual starting
   subscription/billing-country state. Do not make a payment just to verify an
   account that needs to remain unpinned.
4. For Crisp testing, verify email acceptance in Crisp itself after the session
   has loaded. Check the provider's session response, saved conversation metadata or admin panel;
   `Crisp.user.setEmail()` and the browser's local getter can appear successful even
   when the gateway rejects the value. Keep account-switch isolation enabled.
5. Record the verified credentials and relevant state for the person testing.
   Keep auth tokens, Crisp continuity tokens and raw gateway diagnostics out of
   documentation and command output.

The old `customer-*@seed.arrivio.test` fixtures remain useful for local database
and isolated automated tests, but are not approved for manual external-service
checks. Do not infer email rejection from a matching error-name string embedded
in session data: inspect the actual error event and the server email field. The `attnd.io` domain returned NXDOMAIN when checked on
2026-10-29; do not treat it as a working email domain until mail/DNS setup is
verified. A real-looking address alone does not prove that a provider accepts it.

## Google Play review demo (production)

Created on 2026-11-20 through the production signup API for the Android store
review. The password is intentionally not committed; it lives in the gitignored
`.tmp/play-demo-account.json` together with the sample-data URLs.

| Account | Email | State |
| --- | --- | --- |
| Play Owner | `tester.vasya.pupkin+attndio-play-owner-playreview@gmail.com` | owner + operator, Demo Clinic |
| Play Guest | `tester.vasya.pupkin+attndio-play-guest-playreview@gmail.com` | customer |

Demo Clinic has an active booking queue **Consultations** (30-minute slots, one
staffed service) and an attendance event **Open Day** with one dated occurrence
and capacity. Use the owner account in Play Console → App access.

## Billing check

Selecting another country/city on the home page changes discovery location,
not subscription prices. Unpinned accounts receive standard quotes. The first
successful bank payment with valid issuer data establishes the country for future
quotes; the accepted amount of that first payment stays unchanged. Development
mock payments simulate a US issuer, so paying would change the account's pinned
state. See [bank verification](DEPLOYMENT.md#bank-country-verification-before-enabling-subscription-payments).
