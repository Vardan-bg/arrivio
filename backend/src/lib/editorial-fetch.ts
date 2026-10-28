import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { request } from 'node:https';

const blocked = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  blocked.addSubnet(address, prefix);
export function publicAddress(address: string): boolean {
  if (isIP(address) === 4) return !blocked.check(address);
  return isIP(address) === 6 && /^[23][0-9a-f]{3}:/i.test(address) && !/^2001:db8:/i.test(address);
}

/** Pin the checked IP to the actual TLS request: redirects/DNS rebinding cannot reach local services. */
export async function fetchEditorialPage(
  value: string,
  redirects = 0,
  maxBytes = 1_000_000,
  allowUrl?: (url: string) => boolean,
  onFinalUrl?: (url: string) => void,
): Promise<string> {
  const url = new URL(value);
  if (allowUrl && !allowUrl(url.href)) throw new Error('robots_disallowed');
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443'))
    throw new Error('unsafe_source');
  const records = await lookup(url.hostname, { all: true });
  if (!records.length || records.some((r) => !publicAddress(r.address)))
    throw new Error('unsafe_source');
  return new Promise((resolve, reject) => {
    const selected = records[0];
    const req = request(
      url,
      {
        method: 'GET',
        family: selected.family,
        headers: {
          'user-agent': 'attnd.io-EditorialBot/1.0 (+https://attnd.io)',
          accept:
            'text/html,text/plain,application/json,application/rss+xml,application/atom+xml,application/xml,text/xml',
        },
        lookup: (_hostname, options, callback) => {
          if ((options as { all?: boolean }).all) {
            (callback as unknown as (error: null, addresses: typeof records) => void)(null, [
              selected,
            ]);
          } else callback(null, selected.address, selected.family);
        },
      },
      (res) => {
        if (res.statusCode && [301, 302, 303, 307, 308].includes(res.statusCode)) {
          res.resume();
          if (redirects >= 3 || !res.headers.location) return reject(new Error('source_redirect'));
          const next = new URL(res.headers.location, url);
          // Never follow cross-origin redirects without checking that origin's robots policy.
          if (next.origin !== url.origin) return reject(new Error('source_redirect_origin'));
          void fetchEditorialPage(next.href, redirects + 1, maxBytes, allowUrl, onFinalUrl).then(
            resolve,
            reject,
          );
          return;
        }
        if (res.statusCode === 404 && url.pathname === '/robots.txt') {
          res.resume();
          resolve('');
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`source_http_${res.statusCode ?? 0}`));
          return;
        }
        onFinalUrl?.(url.href);
        let bytes = 0;
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > maxBytes) res.destroy(new Error('source_too_large'));
          else chunks.push(chunk);
        });
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        res.on('error', reject);
      },
    );
    req.setTimeout(12_000, () => req.destroy(new Error('source_timeout')));
    const deadline = setTimeout(() => req.destroy(new Error('source_timeout')), 15_000);
    req.on('close', () => clearTimeout(deadline));
    req.on('error', reject);
    req.end();
  });
}

function robotsPathMatches(pattern: string, path: string): boolean {
  const exact = pattern.endsWith('$');
  const parts = (exact ? pattern.slice(0, -1) : pattern).split('*');
  const first = parts[0];
  if (parts.length === 1) return exact ? path === first : path.startsWith(first);
  if (!path.startsWith(first)) return false;
  let cursor = first.length;
  // Ordered literal searches avoid exponential backtracking on untrusted robots rules.
  for (const part of parts.slice(1, -1)) {
    if (!part) continue;
    const index = path.indexOf(part, cursor);
    if (index < 0) return false;
    cursor = index + part.length;
  }
  const last = parts[parts.length - 1];
  if (!last) return true;
  return exact
    ? path.length - last.length >= cursor && path.endsWith(last)
    : path.indexOf(last, cursor) >= 0;
}

export function robotsAllows(robots: string, value: string): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let group = { agents: [] as string[], rules: [] as { allow: boolean; path: string }[] };
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).toLowerCase(),
      val = line.slice(colon + 1).trim();
    if (key === 'user-agent') {
      if (group.rules.length) {
        groups.push(group);
        group = { agents: [], rules: [] };
      }
      if (val) group.agents.push(val.toLowerCase());
    }
    if ((key === 'allow' || key === 'disallow') && val)
      group.rules.push({ allow: key === 'allow', path: val });
  }
  groups.push(group);
  const botGroups = groups.filter((g) =>
    g.agents.some((a) => a !== '*' && 'attnd.io-editorialbot'.includes(a)),
  );
  const applicable = botGroups.length ? botGroups : groups.filter((g) => g.agents.includes('*'));
  const url = new URL(value);
  const path = url.pathname + url.search;
  const rules = applicable
    .flatMap((g) => g.rules)
    .filter((r) => robotsPathMatches(r.path, path))
    .sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow));
  return rules[0]?.allow ?? true;
}
