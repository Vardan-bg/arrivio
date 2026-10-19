#!/usr/bin/env node
/**
 * Switch the whole dev data plane in one command: the Supabase target the
 * client reads/writes against (PostgREST, Storage) AND the backend env the
 * Fastify process/tests load.
 *
 *   node scripts/switch-env.mjs local [--lan|<host>]   # local Docker stack
 *   node scripts/switch-env.mjs hosted                 # hosted project
 *   node scripts/switch-env.mjs status                 # show resolved values
 *   node scripts/switch-env.mjs check                  # exit 1 on a mixed plane
 *
 * `local`  — writes EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY /
 *            EXPO_PUBLIC_API_URL into the client `.env.local` (`@expo/env`
 *            gives it priority over `.env`) and re-enables `backend/.env.local`
 *            (local DB + local GoTrue JWT secret). Host defaults to 127.0.0.1;
 *            `--lan` auto-detects the LAN IPv4, or pass a host explicitly
 *            (e.g. a Tailscale name or 10.0.2.2 for the Android emulator).
 * `hosted` — removes those client overrides (falls back to `.env`, the hosted
 *            project) and renames `backend/.env.local` to `.env.local.disabled`.
 *
 * Mixing the planes is the 401 trap: a backend on the local JWT secret issues
 * tokens hosted PostgREST rejects, and vice versa. Keep both sides switched
 * together; `status` flags a mismatch and `check` (a pre-hook on every start
 * script) refuses to boot on one.
 *
 * Both processes read env at startup: restart Metro (`npx expo start --clear`)
 * and the backend after switching.
 */
import { networkInterfaces } from 'node:os';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Resolve the repo root from this file, not cwd — the npm pre-hooks below run
// it with `backend/` as the working directory.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_ENV = join(ROOT, '.env');
const CLIENT_ENV_LOCAL = join(ROOT, '.env.local');
const BACKEND_ENV_LOCAL = join(ROOT, 'backend', '.env.local');
const BACKEND_ENV_LOCAL_DISABLED = `${BACKEND_ENV_LOCAL}.disabled`;

const KEYS = ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY', 'EXPO_PUBLIC_API_URL'];

// `supabase start` defaults, verified against `supabase status`. The anon key
// is signed with the fixed local JWT secret, which is also what
// backend/.env.local sets as SUPABASE_JWT_SECRET — that shared secret is why
// local PostgREST accepts backend-issued tokens.
const LOCAL_SUPABASE_PORT = 54321;
const LOCAL_API_PORT = 3000;
const LOCAL_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';

const VIRTUAL =
  /(vEthernet|WSL|Hyper-V|Loopback|VirtualBox|VMware|Default Switch|Bluetooth|Tailscale|ZeroTier|VPN|TAP|TUN|Npcap|docker)/i;

function readEnv(path) {
  const map = {};
  if (!existsSync(path)) return map;
  const re = new RegExp(`^(${KEYS.join('|')})=(.*)$`);
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = re.exec(line.trim());
    if (m) map[m[1]] = m[2];
  }
  return map;
}

/**
 * Merge `patch` into the env file in place: existing KEY= lines are replaced
 * (or dropped when the value is null), unknown lines/comments are preserved.
 */
function patchEnvFile(path, patch) {
  const lines = existsSync(path) ? readFileSync(path, 'utf8').split(/\r?\n/) : [];
  const seen = new Set();
  const out = [];
  for (const line of lines) {
    const key = KEYS.find((k) => line.startsWith(`${k}=`));
    if (key && key in patch) {
      seen.add(key);
      if (patch[key] !== null) out.push(`${key}=${patch[key]}`);
    } else {
      out.push(line);
    }
  }
  for (const [key, value] of Object.entries(patch)) {
    if (value !== null && !seen.has(key)) out.push(`${key}=${value}`);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  writeFileSync(path, `${out.join('\n')}\n`);
}

function detectLan() {
  const candidates = [];
  for (const [name, addrs] of Object.entries(networkInterfaces())) {
    if (VIRTUAL.test(name)) continue;
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      candidates.push({ name, address: a.address });
    }
  }
  const isPrivate = (ip) =>
    /^192\.168\./.test(ip) || /^10\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
  const pick = candidates.find((c) => isPrivate(c.address)) ?? candidates[0];
  if (!pick) {
    console.error('No LAN IPv4 address found. Pass a host explicitly.');
    process.exit(1);
  }
  return { host: pick.address, source: `${pick.name} (${pick.address})` };
}

function enableBackendLocal() {
  if (existsSync(BACKEND_ENV_LOCAL)) return 'already active';
  if (existsSync(BACKEND_ENV_LOCAL_DISABLED)) {
    renameSync(BACKEND_ENV_LOCAL_DISABLED, BACKEND_ENV_LOCAL);
    return 're-enabled';
  }
  return 'missing (no local profile found — nothing to enable)';
}

function disableBackendLocal() {
  if (!existsSync(BACKEND_ENV_LOCAL)) {
    return existsSync(BACKEND_ENV_LOCAL_DISABLED) ? 'already disabled' : 'missing';
  }
  renameSync(BACKEND_ENV_LOCAL, BACKEND_ENV_LOCAL_DISABLED);
  return 'disabled';
}

function planeOf(url) {
  if (!url) return null;
  try {
    const { hostname, port } = new URL(url);
    if (['localhost', '127.0.0.1', '::1'].includes(hostname)) return 'local';
    if (port === String(LOCAL_SUPABASE_PORT)) return 'local';
    return 'hosted';
  } catch {
    return null;
  }
}

function resolveClient() {
  const local = readEnv(CLIENT_ENV_LOCAL);
  const base = readEnv(CLIENT_ENV);
  return (key) =>
    local[key] !== undefined
      ? { value: local[key], source: '.env.local' }
      : base[key] !== undefined
        ? { value: base[key], source: '.env' }
        : { value: null, source: null };
}

function planes() {
  return {
    clientPlane: planeOf(resolveClient()('EXPO_PUBLIC_SUPABASE_URL').value),
    backendPlane: existsSync(BACKEND_ENV_LOCAL) ? 'local' : 'hosted',
  };
}

function mismatchMessage(clientPlane, backendPlane) {
  return (
    `client is on ${clientPlane} Supabase while the backend is on ${backendPlane} — ` +
    'backend-issued tokens will 401 against the other PostgREST. Run `npm run env:local` or `npm run env:hosted`.'
  );
}

function status() {
  const resolved = resolveClient();
  console.log(`client  ${CLIENT_ENV_LOCAL}${existsSync(CLIENT_ENV_LOCAL) ? '' : ' (absent)'}`);
  for (const key of KEYS) {
    const { value, source } = resolved(key);
    console.log(`  ${key}=${value ?? '(unset)'}  [${source ?? 'unset'}]`);
  }
  const backendActive = existsSync(BACKEND_ENV_LOCAL);
  console.log(
    `backend ${backendActive ? 'backend/.env.local ACTIVE (local DB + local JWT secret)' : 'backend/.env.local disabled (backend .env = hosted)'}`,
  );

  const { clientPlane, backendPlane } = planes();
  if (clientPlane && clientPlane !== backendPlane) {
    console.warn(`\nWARNING: ${mismatchMessage(clientPlane, backendPlane)}`);
  }
}

function check({ clientOnly = false } = {}) {
  const { clientPlane, backendPlane } = planes();
  if (clientOnly) {
    // Static web builds only use the client/Supabase plane; the backend is
    // deliberately not part of the export. Still require a resolvable client
    // target so a build cannot silently run with no Supabase URL.
    if (!clientPlane) {
      console.error(
        'env:check --client failed: EXPO_PUBLIC_SUPABASE_URL is unset; cannot build the static site.',
      );
      process.exit(1);
    }
    return;
  }
  // A plane that cannot be determined (no env at all) is not an assertion,
  // only a known mismatch fails the boot.
  if (clientPlane && clientPlane !== backendPlane) {
    console.error(`env:check failed: ${mismatchMessage(clientPlane, backendPlane)}`);
    process.exit(1);
  }
}

const [command, ...rest] = process.argv.slice(2);
const explicitHost = rest.find((a) => !a.startsWith('--'))?.replace(/^https?:\/\//, '');
const useLan = rest.includes('--lan');

if (!command || command === 'help' || command === '--help') {
  console.log(
    [
      'Usage: switch-env.mjs <local [--lan|<host>] | hosted | status | check>',
      '',
      '  local          client -> local Docker Supabase, backend/.env.local enabled',
      '                 host defaults to 127.0.0.1 (web/emulator); --lan detects LAN',
      '                 IPv4, or pass a host (Tailscale name, 10.0.2.2 emulator host)',
      '  hosted         client -> .env fallback (hosted project), backend local off',
      '  status         print resolved values + plane-mismatch check',
      '  check          same check, silent unless mixed, exit 1 (used by pre-hooks)',
      '  check --client validate only the client/Supabase plane (static build)',
    ].join('\n'),
  );
  process.exit(command ? 0 : 1);
}

if (command === 'local') {
  const { host, source } = useLan
    ? detectLan()
    : { host: explicitHost ?? '127.0.0.1', source: 'default' };
  patchEnvFile(CLIENT_ENV_LOCAL, {
    EXPO_PUBLIC_SUPABASE_URL: `http://${host}:${LOCAL_SUPABASE_PORT}`,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: LOCAL_ANON_KEY,
    EXPO_PUBLIC_API_URL: `http://${host}:${LOCAL_API_PORT}`,
  });
  const backend = enableBackendLocal();
  console.log(`client .env.local -> local Supabase + API on ${host}  [${source}]`);
  console.log(`backend/.env.local -> ${backend}`);
  console.log(
    'Restart Metro (`npx expo start --clear`) and the backend to pick the env up.' +
      (host === '127.0.0.1'
        ? '\nPhysical device: re-run with `--lan` or a reachable host name.'
        : ''),
  );
} else if (command === 'hosted') {
  patchEnvFile(CLIENT_ENV_LOCAL, {
    EXPO_PUBLIC_SUPABASE_URL: null,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: null,
    EXPO_PUBLIC_API_URL: null,
  });
  const backend = disableBackendLocal();
  console.log('client .env.local -> overrides removed, falling back to .env (hosted project)');
  console.log(`backend/.env.local -> ${backend}`);
  console.log(
    'Restart Metro and the backend. Note: no hosted backend is deployed yet — ' +
      'EXPO_PUBLIC_API_URL resolves from .env and hosted PostgREST only accepts tokens ' +
      'signed by the hosted project.',
  );
} else if (command === 'status') {
  status();
} else if (command === 'check') {
  check({ clientOnly: rest.includes('--client') });
} else {
  console.error(`Unknown command: ${command}`);
  process.exit(1);
}
