#!/usr/bin/env node
/**
 * Development build on a real hostname (Tailscale / LAN), for the phone app
 * (Expo development build) and the browser.
 *
 *   npm run dev:host        # write the dev-host env, start backend + Metro
 *   npm run dev:host:tls    # same, with HTTPS (Tailscale cert or local CA)
 *   npm run dev:host:env    # only (re)write .env.development.local files
 *   npm run dev:host:status # print the URLs and current Tailscale status
 *   npm run dev:host:stop   # stop the dev backend/Metro and the HTTPS proxy
 *
 * Why a separate env file:
 *   `.env.local` is the per-machine local plane (and is also used by the
 *   production-like backend). The dev host needs the SAME local Supabase/DB but
 *   public URLs, so it lives in `.env.development.local` (client) and
 *   `backend/.env.development.local` (backend). Expo gives
 *   `.env.development.local` priority over `.env.local`; the backend dev loader
 *   applies `ENV_FILE` after `.env.local`.
 *
 * Phone + browser:
 *   The default host is the Tailscale MagicDNS name (e.g.
 *   `pc.tail45dfdb.ts.net`). Both the PC and the phone resolve it through
 *   Tailscale, so the browser opens the same URL as the dev-client app. HTTP is
 *   enough for native; `--tls` adds HTTPS for browser secure-context APIs
 *   (geolocation) and for a trusted dev-client connection.
 *
 * TLS:
 *   `--tls` first tries `tailscale cert <host>` (trusted by every device on the
 *   tailnet; enable HTTPS certificates in the Tailscale admin console). If that
 *   is unavailable it falls back to the local rehearsal CA
 *   (`prodlike:certs`), which must be installed once on the phone. The local
 *   proxy binds the Tailscale IP on 443/3443/5443 so it does not collide with
 *   the production-like proxy on 127.0.0.1:443.
 */
import { execFileSync, spawn } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_ENV = join(ROOT, '.env.development.local');
const BACKEND_ENV = join(ROOT, 'backend', '.env.development.local');
const RUNTIME = join(ROOT, '.tmp', 'dev-host');
const PROXY_PID = join(RUNTIME, 'proxy.pid');
const TLS_DIR = join(RUNTIME, 'tls');
const LOCAL_TLS = join(ROOT, '.tmp', 'production-like', 'tls');
const LOCAL_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';

const HTTP_PORTS = { site: 8092, api: 3000, supabase: 54321 };
const TLS_PORTS = { site: 443, api: 443, supabase: 443 };
const ATTND_HOST = process.env.DEV_ATTND_HOST?.trim() || 'attnd.io';

function readEnv(file) {
  const out = {};
  if (!existsSync(file)) return out;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return out;
}

function tailscaleHost() {
  try {
    const json = JSON.parse(
      execFileSync('tailscale', ['status', '--json'], { encoding: 'utf8', timeout: 8000 }),
    );
    const dns = json?.Self?.DNSName;
    if (dns) return String(dns).replace(/\.$/, '');
  } catch {
    /* not on Tailscale or CLI unavailable */
  }
  return null;
}

function tailscaleIpv4() {
  try {
    const out = execFileSync('tailscale', ['ip', '-4'], { encoding: 'utf8', timeout: 5000 });
    return out
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? null;
  } catch {
    return null;
  }
}

function lanIpv4() {
  const candidates = [];
  for (const [name, addresses] of Object.entries(networkInterfaces())) {
    if (/(vEthernet|WSL|Hyper-V|Loopback|VirtualBox|VMware|Tailscale|ZeroTier|VPN)/i.test(name)) {
      continue;
    }
    for (const address of addresses ?? []) {
      if (address.family === 'IPv4' && !address.internal) candidates.push(address.address);
    }
  }
  return candidates.find((ip) => /^192\.168\./.test(ip)) ?? candidates[0] ?? null;
}

function resolveHost() {
  const explicit = process.env.DEV_HOST?.trim();
  if (explicit) {
    return explicit
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '')
      .replace(/:\d+$/, '');
  }
  const local = readEnv(join(ROOT, '.env.local'));
  if (local.REACT_NATIVE_PACKAGER_HOSTNAME) return local.REACT_NATIVE_PACKAGER_HOSTNAME;
  return tailscaleHost() ?? lanIpv4() ?? 'localhost';
}

function isLocalUrl(value) {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '[::1]' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.endsWith('.ts.net')
    );
  } catch {
    return false;
  }
}

function localAnonKey() {
  try {
    const out = execFileSync('cmd', ['/c', 'supabase status -o env'], { encoding: 'utf8' });
    const match = /^ANON_KEY="?([^"\r\n]+)"?/m.exec(out);
    if (match) return match[1];
  } catch {
    /* stack not running yet; fall back below */
  }
  const local = readEnv(join(ROOT, '.env.local'));
  if (
    local.EXPO_PUBLIC_SUPABASE_ANON_KEY &&
    isLocalUrl(local.EXPO_PUBLIC_SUPABASE_URL ?? '')
  ) {
    return local.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  }
  return LOCAL_ANON_KEY;
}

function resolveProfile({ tls, host }) {
  if (tls) {
    // Browser at attnd.io; phone/dev client at the Tailscale host. Both listeners
    // of the dev proxy use path routing, so API and Supabase are same-origin.
    const siteUrl = `https://${ATTND_HOST}`;
    const nativeUrl = `https://${host}`;
    return {
      host,
      tls,
      ports: TLS_PORTS,
      siteUrl,
      nativeUrl,
      apiUrl: nativeUrl,
      supabaseUrl: nativeUrl,
    };
  }
  const siteUrl = `http://${host}:${HTTP_PORTS.site}`;
  return {
    host,
    tls,
    ports: HTTP_PORTS,
    siteUrl,
    nativeUrl: siteUrl,
    apiUrl: `http://${host}:${HTTP_PORTS.api}`,
    supabaseUrl: `http://${host}:${HTTP_PORTS.supabase}`,
  };
}

function writeEnv(profile) {
  const anon = localAnonKey();
  const local = readEnv(join(ROOT, '.env.local'));
  const client = [
    '# Generated by `npm run dev:host`; do not edit by hand (it is gitignored).',
    '# Production-like values live in .env.production.local; the plain dev plane',
    '# remains .env.local.',
    '# Web dev resolves API/Supabase from the page origin (same proxy); native',
    '# uses the Tailscale host below.',
    `EXPO_PUBLIC_SITE_URL=${profile.siteUrl}`,
    `EXPO_PUBLIC_API_URL=${profile.apiUrl}`,
    `EXPO_PUBLIC_SUPABASE_URL=${profile.supabaseUrl}`,
    `EXPO_PUBLIC_SUPABASE_ANON_KEY=${anon}`,
    'EXPO_PUBLIC_PAYMENT_PROVIDER=mock',
    `EXPO_PUBLIC_LINKEDIN_URL=${local.EXPO_PUBLIC_LINKEDIN_URL ?? 'https://www.linkedin.com/company/attnd-io'}`,
    `EXPO_PUBLIC_TELEGRAM_URL=${local.EXPO_PUBLIC_TELEGRAM_URL ?? 'https://t.me/attnd_io'}`,
    `EXPO_PUBLIC_ANDROID_STORE_URL=${local.EXPO_PUBLIC_ANDROID_STORE_URL ?? 'https://play.google.com/store/apps/details?id=com.tanches.attndio'}`,
    `REACT_NATIVE_PACKAGER_HOSTNAME=${profile.host}`,
    `EXPO_PACKAGER_PROXY_URL=${profile.nativeUrl}`,
    '',
  ].join('\n');
  writeFileSync(CLIENT_ENV, client);

  const backend = [
    '# Generated by `npm run dev:host`; DB/JWT/service keys come from .env.local.',
    `PUBLIC_API_URL=${profile.tls ? profile.siteUrl : profile.apiUrl}`,
    `APP_WEB_URL=${profile.siteUrl}`,
    `CORS_ORIGIN=${profile.tls ? `${profile.siteUrl},${profile.nativeUrl}` : profile.siteUrl}`,
    // Server-to-server Supabase access stays on loopback; the client uses the
    // same-origin proxy.
    'SUPABASE_URL=http://127.0.0.1:54321',
    '',
  ].join('\n');
  writeFileSync(BACKEND_ENV, backend);
}

function ensureRuntimeDir() {
  for (const dir of [RUNTIME, TLS_DIR]) {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  }
}

/** Trusted Tailscale cert when the tailnet supports it, otherwise the local CA. */
function prepareTls(host) {
  ensureRuntimeDir();
  const cert = join(TLS_DIR, 'tailscale.crt');
  const key = join(TLS_DIR, 'tailscale.key');
  let tail = null;
  try {
    execFileSync('tailscale', ['cert', '--cert-file', cert, '--key-file', key, host], {
      stdio: 'pipe',
      timeout: 60_000,
    });
    if (existsSync(cert) && existsSync(key)) tail = { mode: 'tailscale', cert, key };
  } catch (error) {
    const message = String(error?.stderr ?? error?.message ?? '').trim();
    console.warn(
      `[dev:host] Tailscale certificate unavailable for ${host}` +
        (message ? ` (${message.split('\n')[0]})` : '') +
        '; using the local rehearsal CA.',
    );
  }

  if (!existsSync(join(LOCAL_TLS, 'ca.cer'))) {
    execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        join(ROOT, 'scripts', 'production-like', 'certs.ps1'),
        'setup',
      ],
      { stdio: 'inherit' },
    );
  }

  if (!tail) {
    // Sign a separate dev leaf with the existing rehearsal CA. This leaves the
    // production-like certificate untouched.
    execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        join(ROOT, 'scripts', 'dev-host', 'cert.ps1'),
        '-DnsName',
        host,
      ],
      { stdio: 'inherit' },
    );
    tail = {
      mode: 'local',
      pfx: join(TLS_DIR, 'dev.pfx'),
      passphraseFile: join(TLS_DIR, 'passphrase.txt'),
    };
  }

  // attnd.io on the same proxy uses the existing rehearsal pfx.
  if (!existsSync(join(LOCAL_TLS, 'attndio.pfx'))) {
    execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        join(ROOT, 'scripts', 'production-like', 'certs.ps1'),
        'setup',
      ],
      { stdio: 'inherit' },
    );
  }

  return {
    tail,
    attnd: {
      pfx: join(LOCAL_TLS, 'attndio.pfx'),
      passphraseFile: join(LOCAL_TLS, 'passphrase.txt'),
    },
    ca: join(LOCAL_TLS, 'ca.cer'),
  };
}

function startProxy(profile, tlsMaterial) {
  ensureRuntimeDir();
  const bind = profile.host.endsWith('.ts.net') ? tailscaleIpv4() : '0.0.0.0';
  if (!bind) throw new Error(`Cannot resolve the Tailscale IPv4 address for ${profile.host}`);
  const log = openSync(join(RUNTIME, 'proxy.log'), 'a');
  const child = spawn(process.execPath, [join(ROOT, 'scripts', 'dev-host', 'proxy.mjs')], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', log, log],
    env: {
      ...process.env,
      DEV_HOST: profile.host,
      DEV_ATTND_HOST: ATTND_HOST,
      DEV_ATTND_BIND: '127.0.0.1',
      DEV_TAIL_BIND: bind,
      DEV_METRO_HOST: 'localhost',
      DEV_METRO_PORT: '8092',
      DEV_API_PORT: '3000',
      DEV_SUPABASE_PORT: '54321',
      DEV_TAIL_CERT: tlsMaterial.tail.cert ?? '',
      DEV_TAIL_KEY: tlsMaterial.tail.key ?? '',
      DEV_TAIL_PFX: tlsMaterial.tail.pfx ?? '',
      DEV_TAIL_PFX_PASSPHRASE_FILE: tlsMaterial.tail.passphraseFile ?? '',
      DEV_ATTND_PFX: tlsMaterial.attnd.pfx,
      DEV_ATTND_PFX_PASSPHRASE_FILE: tlsMaterial.attnd.passphraseFile,
    },
  });
  child.unref();
  closeSync(log);
  writeFileSync(PROXY_PID, `${child.pid}\n`);
  return child.pid;
}

function killStaleDevProcesses() {
  const script = [
    'Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |',
    '  Where-Object {',
    '    $_.ProcessId -ne $PID -and $_.CommandLine -and',
    "    $_.CommandLine -notmatch 'Get-CimInstance|taskkill|dev-host\\.mjs|npm run dev:host' -and",
    "    $_.CommandLine -match 'dev-host[\\\\/](backend|metro)\\.log|dev-host[\\\\/]proxy\\.mjs|tsx (watch )?src/server\\.ts|expo.*start.*8092'",
    '  } |',
    '  ForEach-Object { taskkill /PID $_.ProcessId /T /F *> $null }',
  ].join(' ');
  try {
    execFileSync('powershell', ['-NoProfile', '-Command', script], { stdio: 'ignore' });
  } catch {
    /* nothing to kill */
  }
}

function spawnLogged(label, command, args, { cwd, env }) {
  ensureRuntimeDir();
  const log = openSync(join(RUNTIME, `${label}.log`), 'a');
  const child = spawn(command, args, {
    cwd,
    env,
    detached: true,
    stdio: ['ignore', log, log],
  });
  child.unref();
  closeSync(log);
  writeFileSync(join(RUNTIME, `${label}.pid`), `${child.pid}\n`);
  return child.pid;
}

function stopPidFile(file, label) {
  if (!existsSync(file)) return;
  const pid = Number(readFileSync(file, 'utf8').trim());
  if (pid) {
    try {
      execFileSync('powershell', ['-NoProfile', '-Command', `taskkill /PID ${pid} /T /F`], {
        stdio: 'ignore',
      });
    } catch {
      /* already gone */
    }
  }
  try {
    unlinkSync(file);
  } catch {
    /* already gone */
  }
  console.log(`[dev:host] stopped ${label}`);
}

function startBackend(env) {
  return spawnLogged('backend', 'cmd', ['/c', 'npx --yes tsx watch src/server.ts'], {
    cwd: join(ROOT, 'backend'),
    env,
  });
}

function startMetro(env, tls) {
  const cli = join(ROOT, 'node_modules', 'expo', 'bin', 'cli');
  if (!existsSync(cli)) throw new Error('Expo CLI is missing; run npm install first');
  // With TLS the public edge is the proxy, which reaches Metro on loopback.
  // `--lan` can bind IPv6-only on Windows (the proxy then gets ECONNREFUSED on
  // 127.0.0.1); `--localhost` keeps the proxy target stable. The HTTP profile
  // has no proxy, so the phone connects to Metro on the LAN directly.
  const hostFlag = tls ? '--localhost' : '--lan';
  return spawnLogged(
    'metro',
    process.execPath,
    [cli, 'start', '--dev-client', '--web', hostFlag, '--port', '8092', '--clear'],
    { cwd: ROOT, env },
  );
}

function ensureSupabase() {
  if (process.env.DEV_SKIP_SUPABASE === '1') return;
  try {
    execFileSync('cmd', ['/c', 'supabase start'], {
      stdio: 'ignore',
      timeout: 300_000,
      cwd: ROOT,
    });
  } catch {
    throw new Error(
      'Local Supabase is not running. Start Docker Desktop and run `supabase start`, or set DEV_SKIP_SUPABASE=1 if it is already up.',
    );
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(label, url, check, timeoutMs = 180_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (response.ok && (await check(response))) return;
    } catch {
      /* service still starting */
    }
    await sleep(1000);
  }
  throw new Error(`${label} did not become ready at ${url}; see .tmp/dev-host/${label.toLowerCase()}.log`);
}

function stopDevServices() {
  stopPidFile(PROXY_PID, 'dev HTTPS proxy');
  stopPidFile(join(RUNTIME, 'metro.pid'), 'Metro');
  stopPidFile(join(RUNTIME, 'backend.pid'), 'dev backend');
  killStaleDevProcesses();
  // Fallback for a process that outlived its pid file.
  const script = [
    '$ports = @(3000, 8092);',
    'Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |',
    '  Where-Object { $_.LocalPort -in $ports } |',
    '  ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }',
  ].join(' ');
  try {
    execFileSync('powershell', ['-NoProfile', '-Command', script], { stdio: 'ignore' });
  } catch {
    /* nothing listening */
  }
  console.log('[dev:host] dev backend/Metro and the dev proxy are stopped.');
}

function devClientUrl(profile) {
  return `exp+attndio://expo-development-client/?url=${encodeURIComponent(profile.nativeUrl)}`;
}

function printInfo(profile, tlsMaterial) {
  console.log('');
  console.log(`[dev:host] browser      ${profile.siteUrl}/en`);
  console.log(`[dev:host] phone browser ${profile.nativeUrl}/en  (Tailscale connected)`);
  console.log(`[dev:host] dev client   ${devClientUrl(profile)}`);
  if (!profile.tls) console.log(`[dev:host] Expo Go      exp://${profile.host}:8092`);
  console.log(`[dev:host] API          ${profile.nativeUrl}/health`);
  console.log(`[dev:host] Supabase     ${profile.nativeUrl}/rest/v1/`);
  if (!profile.tls) {
    console.log(
      '[dev:host] HTTP is enough for native. For browser geolocation/secure context, run npm run dev:host:tls.',
    );
  } else if (tlsMaterial?.tail?.mode === 'local') {
    console.log(
      `[dev:host] local CA: install ${tlsMaterial.ca} on the phone once ` +
        '(Android: CA certificate; iOS: profile + Certificate Trust Settings).',
    );
  } else if (tlsMaterial?.tail?.mode === 'tailscale') {
    console.log('[dev:host] Tailscale certificate in use (trusted on every tailnet device).');
  }
  console.log(
    '[dev:host] phone app: install a development build, then scan the QR above or enter the dev-client URL.',
  );
  console.log('[dev:host] stop: npm run dev:host:stop');
  console.log('');
}

function stopProductionSite() {
  const script = [
    'Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |',
    "  Where-Object { $_.CommandLine -match 'production-like[\\\\/]serve\\.mjs' } |",
    '  ForEach-Object { taskkill /PID $_.ProcessId /T /F *> $null }',
  ].join(' ');
  try {
    execFileSync('powershell', ['-NoProfile', '-Command', script], { stdio: 'ignore' });
  } catch {
    /* already stopped */
  }
}

async function start({ tls }) {
  const host = resolveHost();
  const profile = resolveProfile({ tls, host });
  if (!existsSync(join(ROOT, 'backend', '.env.local'))) {
    throw new Error(
      'backend/.env.local is missing. Run `npm run env:local` first so the dev host uses the local data plane.',
    );
  }
  ensureSupabase();
  writeEnv(profile);
  let tlsMaterial = null;
  if (tls) tlsMaterial = prepareTls(host);
  const env = {
    ...process.env,
    NODE_ENV: 'development',
    ENV_FILE: '.env.development.local',
    REACT_NATIVE_PACKAGER_HOSTNAME: host,
    // The phone dev client must load Metro from the Tailscale host; the browser
    // at attnd.io reaches the same Metro through the dev proxy.
    EXPO_PACKAGER_PROXY_URL: profile.nativeUrl,
  };

  console.log(`[dev:host] starting local Supabase/backend/Metro for ${profile.siteUrl} (${host})`);
  killStaleDevProcesses();
  const backendPid = startBackend(env);
  const metroPid = startMetro(env, tls);
  console.log(`[dev:host] backend pid ${backendPid}; Metro pid ${metroPid}`);
  await waitFor('Backend', 'http://127.0.0.1:3000/health', async (response) => {
    const body = await response.json();
    return body?.ok === true;
  });
  // Expo's --localhost can bind ::1 on Windows; probe the same hostname the
  // proxy uses instead of assuming 127.0.0.1.
  await waitFor('Metro', tls ? 'http://localhost:8092/status' : 'http://127.0.0.1:8092/status', async (response) => {
    return (await response.text()).trim() === 'packager-status:running';
  });

  if (tls) {
    // The dev proxy takes 127.0.0.1:443 for attnd.io. Stop the production-like
    // static proxy first; its backend (:3001) is separate and can stay.
    stopProductionSite();
    const pid = startProxy(profile, tlsMaterial);
    console.log(`[dev:host] HTTPS dev proxy pid ${pid} bound attnd.io + ${profile.host}`);
  }
  const url = devClientUrl(profile);
  try {
    const qr = await import('qrcode');
    console.log(await qr.toString(url, { type: 'terminal', small: true }));
  } catch {
    /* qrcode is optional; the URL above is enough */
  }
  printInfo(profile, tlsMaterial);
}

function status() {
  const host = resolveHost();
  const http = resolveProfile({ tls: false, host });
  const https = resolveProfile({ tls: true, host });
  console.log(`host: ${host}`);
  console.log(`http: ${http.siteUrl}/en   api ${http.apiUrl}   supabase ${http.supabaseUrl}`);
  console.log(`tls : browser ${https.siteUrl}/en   phone ${https.nativeUrl}/en`);
  console.log(`tls : same-origin api/supabase on both hosts`);
  const ip = tailscaleIpv4();
  console.log(`tailscale: ${ip ?? 'not available'}`);
  if (existsSync(CLIENT_ENV)) console.log(`env: ${CLIENT_ENV}`);
}

const args = process.argv.slice(2);
try {
  if (args.includes('--stop')) {
    stopDevServices();
  } else if (args.includes('--status')) {
    status();
  } else if (args.includes('--start')) {
    await start({ tls: args.includes('--tls') });
  } else {
    const host = resolveHost();
    const profile = resolveProfile({ tls: args.includes('--tls'), host });
    writeEnv(profile);
    console.log(`[dev:host] wrote ${CLIENT_ENV}`);
    console.log(`[dev:host] wrote ${BACKEND_ENV}`);
    printInfo(profile, null);
  }
} catch (error) {
  console.error(`[dev:host] ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
