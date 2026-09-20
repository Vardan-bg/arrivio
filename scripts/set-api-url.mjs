#!/usr/bin/env node
/**
 * Switch EXPO_PUBLIC_API_URL between this machine and localhost.
 *
 * Usage:
 *   node scripts/set-api-url.mjs lan            # auto-detect LAN IPv4
 *   node scripts/set-api-url.mjs local          # http://localhost:3000
 *   node scripts/set-api-url.mjs http://host:3000
 *
 * Writes the value to `.env.local`, which @expo/env loads with higher
 * priority than `.env` (and which is gitignored via `.env*.local`).
 */
import { networkInterfaces } from 'node:os';
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const KEY = 'EXPO_PUBLIC_API_URL';
const envLocalPath = join(process.cwd(), '.env.local');
const VIRTUAL =
  /(vEthernet|WSL|Hyper-V|Loopback|VirtualBox|VMware|Default Switch|Bluetooth|Tailscale|ZeroTier|VPN|TAP|TUN|Npcap|docker)/i;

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
    console.error('No LAN IPv4 address found. Pass a URL explicitly.');
    process.exit(1);
  }
  return { url: `http://${pick.address}:3000`, source: `${pick.name} (${pick.address})` };
}

const arg = (process.argv[2] ?? '').trim();
if (!arg || arg === 'help' || arg === '--help') {
  console.log('Usage: set-api-url.mjs <lan|local|http://host:port>');
  process.exit(arg ? 0 : 1);
}

let url;
let source = 'explicit';
if (arg === 'lan') {
  ({ url, source } = detectLan());
} else if (arg === 'local' || arg === 'localhost') {
  url = 'http://localhost:3000';
  source = 'localhost';
} else if (/^https?:\/\//.test(arg)) {
  url = arg.replace(/\/$/, '');
} else {
  console.error(`Unknown target: ${arg}`);
  process.exit(1);
}

const line = `${KEY}=${url}`;
let lines = existsSync(envLocalPath)
  ? readFileSync(envLocalPath, 'utf8').split(/\r?\n/)
  : [];
let replaced = false;
lines = lines.map((l) => {
  if (l.startsWith(`${KEY}=`)) {
    replaced = true;
    return line;
  }
  return l;
});
if (!replaced) lines.push(line);
writeFileSync(envLocalPath, lines.filter((l, i, a) => l !== '' || i < a.length - 1).join('\n') + '\n');

console.log(`.env.local -> ${line}  [${source}]`);
if (url.includes('localhost')) {
  console.log('Restart Metro to apply; web/emulator only (device cannot reach localhost).');
} else {
  console.log('Restart Metro (`npx expo start --clear`); phone must be on the same network.');
}
