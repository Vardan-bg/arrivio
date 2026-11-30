import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

// The audited entry was 6.15 MB. Keep a little headroom above the current
// ~3.56 MB build (GA4, expanded legal copy and the translatable 2027 buyer
// guides) so accidentally re-importing an entire SDK/icon set still fails the
// build.
export const WEB_ENTRY_BUDGET_BYTES = 3_600_000;

export function checkWebBundle(dist = 'dist', budget = WEB_ENTRY_BUDGET_BYTES) {
  const directory = resolve(dist, '_expo/static/js/web');
  const entries = readdirSync(directory).filter((name) => /^entry-.*\.js$/.test(name));
  if (!entries.length) throw new Error('Missing web entry bundle');
  return entries.map((name) => {
    const content = readFileSync(resolve(directory, name));
    if (content.length > budget) {
      throw new Error(`${name}: ${content.length} bytes exceeds entry budget ${budget}`);
    }
    return { name, bytes: content.length, gzipBytes: gzipSync(content).length };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  for (const entry of checkWebBundle(process.argv[2])) {
    console.log(`[bundle] ${entry.name}: ${entry.bytes} bytes; gzip ${entry.gzipBytes}; budget ${WEB_ENTRY_BUDGET_BYTES}`);
  }
}
