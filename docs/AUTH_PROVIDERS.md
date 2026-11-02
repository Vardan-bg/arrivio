# Social sign-in (Google, Apple, Telegram, LinkedIn)

The app owns its authentication: Fastify verifies the password (bcrypt) and
signs the session token. Social sign-in is therefore a **server-side
authorization-code flow** in the API — no provider SDK runs in the client and no
client secret ships in a bundle.

## How the flow works

1. The app opens `GET /api/auth/oauth/<provider>/start?...`.
   The API stores a one-time state (hash only, 10 minutes) together with the
   platform, locale, post-login path and the policy versions the person saw,
   then redirects to the provider.
2. The provider redirects to
   `GET/POST /api/auth/oauth/<provider>/callback`.
   The API consumes the state, exchanges the code, verifies the identity token
   or provider hash, then resolves the account.
3. The callback redirects to the app with a **one-time code** (not a token):
   - web: `<APP_WEB_URL>/<locale>/oauth-callback?code=…`
   - native: `<APP_DEEP_LINK_SCHEME>://oauth-callback?code=…`
4. The app calls `POST /api/auth/oauth/exchange { code }` and receives the same
   payload as password login (`token`, `user`, `profile`, `redirect`).

Codes are single-use and expire after 120 seconds. The state is deleted when
consumed, so a replayed callback fails (`state_expired`). Tokens never appear in
URLs, history, referrers or logs.

### Account rules

- An identity is `(provider, provider subject)` → `auth_oauth_identities`.
- An existing account is joined **only** by a provider email that the provider
  marks verified **and** that the account already confirmed. Anything else is
  refused with `email_conflict` ("sign in with your password instead").
- Telegram provides no email. Telegram-only accounts have `email = null`; they
  still get a profile, subscriptions and consent audit (keyed by a hash of the
  provider subject), and they delete themselves by typing `delete` instead of an
  email address.
- Creating an account requires the explicit consent flag (`acceptedTerms=1`,
  sent only after the sign-up checkbox is ticked) **and** the current policy
  versions. A missing flag is refused with `terms_required`; a stale client with
  `terms_version_mismatch` — rather than recording consent that was never
  displayed, same rule as password signup. The flag is carried in the OAuth
  state and enforced only when the callback would create a new account, so an
  existing identity can still sign in from a page without a consent box (for
  example the normal sign-in screen). Sign-in pages therefore cannot register a
  first-time social visitor; it must go through sign-up.
- Social-only accounts have no password (`profile.has_password = false`). The
  security screen offers "Forgot password" to set one; deletion works without a
  password.

### Accounts without email

Telegram never returns an email, and Apple can hide it behind a private relay
address that is only sent on the first consent. Such an account has
`profiles.email = null` and `auth.users.email = null`. This is supported, not a
crash: sign-in, bookings, RSVPs, push notifications, support chat and deletion
all work. What degrades:

- no email reminders/receipts/confirmations (the outbox marks them
  `missing_recipient`; push stays the only channel);
- no email-based password recovery (there is no address to send to);
- Apple/Google/LinkedIn sign-in with a verified address will **not** attach to
  this account — email linking needs a confirmed address, so it creates or joins
  whichever account owns that email instead;
- support cannot identify the person by email.

Owner registration always uses email/password, so a business account cannot end
up in this state. For consumers the proper fix is a follow-up "add and verify an
email" action in Account security; until then, treat social-only accounts as
push-first. Their deletion confirms with `delete` instead of an address.

## Configuration

All values are **backend only** (`.env` locally, the host's secret store in
production). A provider is advertised by `GET /api/auth/oauth/providers` only
when its credentials are present; otherwise its button is hidden and its routes
return `provider_not_available`.

```dotenv
# Defaults to PUBLIC_API_URL. Every redirect URI below is built from it.
OAUTH_CALLBACK_BASE_URL=https://api.attnd.io

OAUTH_GOOGLE_CLIENT_ID=
OAUTH_GOOGLE_CLIENT_SECRET=

OAUTH_APPLE_CLIENT_ID=        # Services ID, e.g. app.attnd.io.signin
OAUTH_APPLE_TEAM_ID=
OAUTH_APPLE_KEY_ID=
OAUTH_APPLE_PRIVATE_KEY=      # .p8 contents; \n escapes are accepted

OAUTH_TELEGRAM_CLIENT_ID=
OAUTH_TELEGRAM_CLIENT_SECRET=

OAUTH_LINKEDIN_CLIENT_ID=
OAUTH_LINKEDIN_CLIENT_SECRET=
```

Redirect URIs to register (literally, including scheme and host):

| Provider | Redirect URI |
| --- | --- |
| Google | `https://api.attnd.io/api/auth/oauth/google/callback` |
| Apple | `https://api.attnd.io/api/auth/oauth/apple/callback` |
| Telegram | `https://api.attnd.io/api/auth/oauth/telegram/callback` (also add the local `http://localhost:3000/...` URL if BotFather accepts it) |
| LinkedIn | `https://api.attnd.io/api/auth/oauth/linkedin/callback` |

**Local and live share one app where the provider allows it.** Keep the same
client ID/secret in `backend/.env` and `backend/.env.local`; only
`OAUTH_CALLBACK_BASE_URL` differs. Google and Telegram accept both callbacks on
the same client (BotFather registers a list of allowed URLs); Apple and LinkedIn
require HTTPS (a tunnel for local testing). Full matrix and launch checklist:
[docs/DEPLOYMENT.md](./DEPLOYMENT.md) → "Social sign-in providers".

## Provider setup

### Google

1. Google Cloud Console → **APIs & Services → OAuth consent screen**. Fill the
   app name, support email, and (while unverified) add test users.
2. **Credentials → Create credentials → OAuth client ID → Web application**.
3. Authorized redirect URI: the Google row above. No JavaScript origin is
   needed — the exchange happens on the server.
4. Copy the client ID and secret into `OAUTH_GOOGLE_*`.
5. Scopes used: `openid email profile` (no API access beyond the profile).
   Publishing the consent screen removes the 100-test-user cap.

### Apple

1. Apple Developer → **Certificates, Identifiers & Profiles → Identifiers**.
   Create a **Services ID** (e.g. `app.attnd.io.signin`).
2. Enable **Sign in with Apple** on it, then **Configure**: add the API domain
   (`api.attnd.io`) and the return URL from the table above. Apple requires an
   `https` domain it can verify — localhost will not work.
3. **Keys → +** → enable Sign in with Apple → download the `.p8` file once.
   Record the **Key ID**.
4. Set `OAUTH_APPLE_CLIENT_ID` (Services ID), `OAUTH_APPLE_TEAM_ID`,
   `OAUTH_APPLE_KEY_ID`, and paste the `.p8` into `OAUTH_APPLE_PRIVATE_KEY`
   (escaped `\n` is fine).
5. The API mints the `client_secret` ES256 JWT itself (1-hour cache); nothing is
   stored.
6. The person's name arrives only on the **first** authorization; later
   sign-ins carry no name, so the profile keeps what the first consent gave.

### Telegram

Telegram Login now speaks standard **OpenID Connect** (Authorization Code +
PKCE); the legacy bot-token `hash` flow is gone.

1. **@BotFather** → your bot → **Login Widget**. Add every **Allowed URL**:
   `https://api.attnd.io/api/auth/oauth/telegram/callback` and, if you want local
   testing, `http://localhost:3000/api/auth/oauth/telegram/callback`. One bot can
   hold both, so no second bot is needed.
2. In the same section BotFather shows the **Client ID** (the numeric bot id) and
   the **Client Secret**. Put them in `OAUTH_TELEGRAM_CLIENT_ID` /
   `OAUTH_TELEGRAM_CLIENT_SECRET`.
3. The API redirects to `https://oauth.telegram.org/auth` with PKCE, exchanges
   the code at `https://oauth.telegram.org/token` (HTTP Basic), and verifies the
   `id_token` against `https://oauth.telegram.org/.well-known/jwks.json`
   (`iss`/`aud`/`exp`).
4. Scopes: `openid profile`. Telegram never returns an email, so these accounts
   have `email = null` (the deletion flow asks them to type `delete`).

### LinkedIn

1. [developers.linkedin.com](https://www.linkedin.com/developers/) → **Create
   app** (attach a company page).
2. **Products** → request **Sign In with LinkedIn using OpenID Connect**.
3. **Auth** tab → Authorized redirect URLs → the LinkedIn row above.
4. Copy **Client ID** and **Primary Client Secret** into `OAUTH_LINKEDIN_*`.
5. Scopes: `openid profile email`. The API reads `https://api.linkedin.com/v2/userinfo`.

## App side

- `SocialAuthButtons` (`src/components/social-auth-buttons.tsx`) renders only the
  providers the API reports, on the sign-in and sign-up screens.
- On web the start URL is a normal navigation. On native it runs
  `WebBrowser.openAuthSessionAsync(startUrl, '<scheme>://oauth-callback')`.
  The redirect URL is parsed in-process, so the flow works even though the
  callback is a custom scheme.
- `/[locale]/(auth)/oauth-callback` exchanges the code through `AuthContext.completeOAuth`
  and then honours the saved post-login path (or the monitor console for
  `qm-*` accounts). `src/app/oauth-callback.tsx` is the fallback deep-link
  route when the OS reopens the app cold.
- **Expo Go cannot receive a custom scheme.** Social sign-in needs a development
  or production build (`npm run start:client`); on Expo Go the browser opens and
  the app never receives the callback.

## Local HTTPS origin (dev host / Tailscale, ngrok fallback)

OAuth needs an `https` callback that the **device running the browser** can
reach (the provider only redirects the browser; its servers never call the
callback). The dev host already gives that: `npm run dev:host` serves
`https://pc.tail45dfdb.ts.net` with a valid certificate and proxies `/api` to
`localhost:3000`, so it works for the web app, a phone on the tailnet and
Apple/LinkedIn (which reject `http://localhost`).

1. Start the dev host (`npm run dev:host`) and the backend/Metro.
2. In `backend/.env.local`:
   ```dotenv
   APP_WEB_URL=https://pc.tail45dfdb.ts.net
   OAUTH_CALLBACK_BASE_URL=https://pc.tail45dfdb.ts.net
   ```
3. Register that exact callback in each provider dashboard (Google redirect
   URI, Telegram Login Widget allowed URLs, LinkedIn redirect URL, Apple return
   URL when it exists):
   `https://pc.tail45dfdb.ts.net/api/auth/oauth/<provider>/callback`
4. Restart the backend (config is read at startup) and reload the app (the
   provider list is cached per session). The app returns to `APP_WEB_URL`, so
   open it at the same origin.

**Fallback: ngrok** — use it if the dev host/Tailscale is unavailable. Start
`ngrok http 3000 --url=kilogram-acorn-sphinx.ngrok-free.dev`, set
`OAUTH_CALLBACK_BASE_URL=https://kilogram-acorn-sphinx.ngrok-free.dev` and
register that callback too. The free plan shows a one-time browser warning per
browser session; "Visit Site" keeps the full URL (including `code`/`state`).
Server-to-server requests (token exchange, Crisp webhooks) do not see it. An
`ERR_NGROK_3200` answer means the agent is not running.

The app's own API origin can stay on the LAN host; only the callback base and
`APP_WEB_URL` need the HTTPS origin for the round trip to land where the app is
open.

## Manual verification (local plane)

1. `npm run env:local`, `npm run backend:dev`, `npm run start:client`.
2. With credentials configured, open sign-in: the provider buttons appear. With
   a provider unset, its button is absent and its start URL returns 404.
3. Complete the flow; expect to land back in the app signed in and
   `/api/auth/me` to return the same account. Check `auth_oauth_identities` got
   one row and `account_consents` two rows for a first-time account.
4. Repeat the flow: it must reuse the same account (no duplicate).
5. Use the same provider email as an existing password account: with a verified
   email it links; unverified returns `email_conflict`.

## Automated coverage

`backend/tests/oauth.test.ts` (14 cases) stubs provider HTTP: state start and
one-time consumption, a full Google exchange with a locally signed id_token and
JWKS, verified/unverified email linking, Telegram HMAC + replay + stale
`auth_date`, LinkedIn userinfo, passwordless deletion, audience rejection and
the Apple client secret. `src/__tests__/oauth-client.test.ts` covers the client
URL builder, the native return URI and provider discovery.

## Troubleshooting

- `redirect_uri_mismatch` / "invalid redirect" — the registered URI differs from
  `OAUTH_CALLBACK_BASE_URL` (scheme, host, path, trailing slash, or the API is
  behind a different public origin).
- `invalid_client` on Apple — the Services ID, Team ID, Key ID or `.p8` do not
  match; the key must still be active.
- Telegram page says "Bot domain invalid" — `/setdomain` does not match the
  callback host.
- `provider_verification_failed` — the id_token signature/claims failed, the
  nonce did not match, or the Telegram hash/`auth_date` was stale.
- `email_conflict` — the provider email belongs to an existing password account
  but the provider did not mark it verified, or the account never confirmed it.
- Buttons missing — `GET /api/auth/oauth/providers` is empty: check the env vars
  and restart the backend (config is read at startup).
