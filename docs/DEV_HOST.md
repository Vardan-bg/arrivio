# Development build on a real host

The default dev server binds `localhost`/a LAN IP. This profile runs the same
local dev stack (Metro, Fastify, local Supabase) so the **browser and the phone
development build share one Metro**:

| Client                   | URL                                                                          |
| ------------------------ | ---------------------------------------------------------------------------- |
| Browser (dev)            | `https://attnd.io/en`                                                        |
| Phone browser/dev client | `https://pc.tail45dfdb.ts.net/en`                                            |
| API / Supabase           | same origin as the page (`/api`, `/rest`, `/storage`, `/auth`)               |
| Phone dev client         | `exp+attndio://expo-development-client/?url=https%3A%2F%2Fpc.tail45dfdb.ts.net` |

The dev HTTPS proxy listens on both `127.0.0.1:443` (attnd.io) and the Tailscale
IP `:443` (`pc.tail45dfdb.ts.net`), and routes by path:

```text
/api/*, /ws, /health          -> Fastify :3000
/rest/v1, /storage/v1, ...    -> local Supabase :54321
everything else               -> Metro :8092
```

Web dev resolves API/Supabase from `window.location.origin`; the native app
uses the Tailscale host from `.env.development.local`. One Metro bundle
therefore works at `attnd.io` and `pc.tail...` at the same time. The host is
auto-detected from `REACT_NATIVE_PACKAGER_HOSTNAME` / Tailscale; override with
`DEV_HOST`.

While `dev:host:tls` runs, `attnd.io` is the **dev** build, not the production
static export. The command stops the production-like static proxy first. To go
back to the production artifact, stop dev and run `prodlike:serve`.

## Environment files

`npm run dev:host` writes two gitignored files:

- `.env.development.local` — Expo client. It has priority over `.env.local`.
  `EXPO_PUBLIC_SITE_URL=https://attnd.io`; the native API/Supabase origin is
  `https://pc.tail45dfdb.ts.net` (web overrides both with the page origin).
- `backend/.env.development.local` — backend URL overlay
  (`PUBLIC_API_URL`, `APP_WEB_URL`, `CORS_ORIGIN`, `SUPABASE_URL`). Dev mode
  loads `.env` -> `.env.local` -> this file; production mode never reads either
  `.env` or `.env.local`. Server-side Supabase stays on loopback.

The production-like `.env.production.local` and the plain `.env.local` dev
workflow are untouched.

**Which file for the phone dev build?** Use `.env.development.local` (written by
`dev:host:tls`); it points the native API/Supabase at
`https://pc.tail45dfdb.ts.net` (same origin, no ports). `.env.production.local`
belongs to the `prodlike:*` static rehearsal (`api.attnd.io` /
`supabase.attnd.io`) and is not what a development client should use.
`.env.local` remains the plain HTTP plane (`:3000` / `:54321`).

## Commands

```powershell
# HTTP profile, Tailscale only (good for Expo Go):
npm run dev:host

# HTTPS profile: dev at attnd.io + Tailscale phone (recommended):
npm run dev:host:tls

# Rewrite the env files only (no servers).
npm run dev:host:env

# Show the HTTP/HTTPS URLs and Tailscale address.
npm run dev:host:status

# Stop dev backend/Metro/HTTPS proxy. This does NOT restart the production
# static proxy; run prodlike:serve to switch attnd.io back to the artifact.
npm run dev:host:stop
```

`scripts/restart-attndio.ps1` (no arguments) now runs the same real-host dev
stack as `npm run dev:host:tls`. Use `-RealHost:$false` for the old
localhost-only interactive panel.

`DEV_HOST=<host>` overrides the detected hostname. `DEV_SKIP_SUPABASE=1` skips
the `supabase start` check when the stack is already up.

## Phone setup

1. Connect the phone to the same tailnet (Tailscale).
2. Open `https://pc.tail45dfdb.ts.net/en` in the phone browser first to verify
   the host is reachable.
3. **Development build (recommended, required for native Crisp):** scan the
   dev-client QR printed by `npm run dev:host:tls` (also written to
   `.tmp/dev-host/start.log` when started detached), or open
   `exp+attndio://expo-development-client/?url=<encoded URL>`.
4. **Expo Go:** use the HTTP profile (`npm run dev:host`, not `dev:host:tls`)
   and open `exp://pc.tail45dfdb.ts.net:8092`. Expo Go can run the app, but the
   native Crisp SDK is unavailable there; the chat button reports that a
   development build is required.
5. The app uses the same host for API and Supabase, so no separate LAN address
   is needed.

## HTTPS

`npm run dev:host:tls` uses a **Tailscale-issued certificate** for the phone
listener when the tailnet supports HTTPS certificates (Tailscale admin console
-> DNS -> HTTPS Certificates -> Enable). No phone trust step is needed.

If Tailscale certs are unavailable, the command signs a separate dev leaf with
the existing rehearsal CA (without touching the production-like certificate) and
prints the CA path. Install that CA once on the phone:

- **Android:** Settings -> Security -> Encryption & credentials -> Install a
  certificate -> CA certificate.
- **iOS:** open the `.cer` profile, install it, then enable it under Settings ->
  General -> About -> Certificate Trust Settings.

The attnd.io listener uses the rehearsal pfx (already trusted in the Windows
current-user store by `prodlike:certs`).

## Crisp on local host imitations

The Crisp website ID is bundled in `src/lib/support-config.ts`; the backend
holds the workspace token/keys.

- Dev host: `.env.local` already has the `CRISP_*` values, so
  `/api/support/crisp/*` returns 200 and the chat opens. This includes
  `https://attnd.io` while `dev:host:tls` is active, because it uses the dev
  backend.
- Production-like host: the backend deliberately reads only
  `.env.production.local`. Copy the local `CRISP_*` block from
  `backend/.env.local` into `backend/.env.production.local` for the imitation
  (the committed `backend/.env.production.example` only has placeholders).
  Restart `npm run prodlike:backend` after changing it.
- The Crisp bot master switch is in **Platform dashboard -> Support bot**; the
  environment keys alone do not force bot replies to every conversation.

Verified on both host imitations: Crisp settings load from `client.crisp.chat`,
`/language`, `/identity` and `/context` return 200, and the chat window opens.

## Troubleshooting

- **Metro `EMFILE: too many open files` (Windows/OneDrive):** a checkout under
  OneDrive now uses an in-memory transform cache automatically (no
  `%LOCALAPPDATA%\Temp\attndio-metro-*` files). If it still happens, stop the
  stack, delete any remaining `attndio-metro-*` directories, and restart. Set
  `EXPO_METRO_CACHE=file` to opt back into the disk cache on a non-OneDrive
  checkout; `EXPO_METRO_CACHE=memory` forces memory.
- **`failed to parse environment file: .env.local (unexpected character '»' in variable name)`:** the file was saved with a UTF-8 BOM. Re-save it without a BOM (Windows PowerShell:
  `[IO.File]::WriteAllText($path, (Get-Content $path -Raw), [Text.UTF8Encoding]::new($false))`).
  The BOM's bytes are read as `»` and break the dev-host env loader.
- **Phone cannot resolve the host:** confirm Tailscale is connected on the
  phone and `tailscale status` shows it. Use `DEV_HOST=<lan-ip>` only when both
  devices are on the same LAN (HTTP, no phone DNS).
- **Port 8092/3000 still busy:** `npm run dev:host:stop` kills the process tree
  holding those ports, including a previous detached start. It does not touch
  the production-like backend on `:3001`.
- **`attnd.io` shows the production build:** a production-like `serve.mjs` is
  still running on `127.0.0.1:443`; `dev:host:tls` stops it automatically. If it
  was started manually, stop it or rerun `dev:host:tls`.
- **HTTPS browser warning:** trust the rehearsal CA (`npm run prodlike:certs`)
  or use the Tailscale certificate. The phone needs the CA only when the
  Tailscale certificate is unavailable.
- **Browser geolocation does nothing over HTTP:** use `npm run dev:host:tls`;
  browsers require a secure context (or localhost).
- **Metro cold start** can take a minute; the first `/en` request may wait for
  the web bundle. The `/status` endpoint answers immediately once Metro is up.
