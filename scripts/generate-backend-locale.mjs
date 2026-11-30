import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * The API's translation pipeline needs the English locale as its source of
 * truth. Releases on the VPS ship only `backend/dist`, so `readEnglishLocale()`
 * could not see the repository's `src/i18n/locales/en.json` and silently kept
 * whatever old copy the release directory already had (2826 of today's 3127
 * translatable strings). This script embeds a copy inside `backend/src` so it
 * is compiled into `backend/dist` and therefore refreshed with every deploy.
 *
 * Run with `--check` to fail when the copy is out of date (wired into
 * `npm run check`).
 */
const ROOT = resolve(import.meta.dirname, '..');
const SOURCE = resolve(ROOT, 'src/i18n/locales/en.json');
const TARGET = resolve(ROOT, 'backend/src/shared/en-locale.generated.json');
const MIN_TRANSLATABLE = 3000;

function leaves(value, prefix = '') {
  let count = 0;
  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (child && typeof child === 'object' && !Array.isArray(child)) count += leaves(child, path);
    else count += 1;
  }
  return count;
}

function translatableLeaves(locale) {
  return leaves(locale) - leaves(locale.legal ?? {});
}

const locale = JSON.parse(readFileSync(SOURCE, 'utf8'));
const total = leaves(locale);
const translatable = translatableLeaves(locale);
if (translatable < MIN_TRANSLATABLE) {
  throw new Error(
    `en.json has only ${translatable} translatable strings (expected >= ${MIN_TRANSLATABLE}); refusing to package a suspicious source`,
  );
}

if (process.argv.includes('--check')) {
  if (!existsSync(TARGET)) {
    console.error('backend/src/shared/en-locale.generated.json is missing; run npm run locale:sync');
    process.exit(1);
  }
  const current = JSON.parse(readFileSync(TARGET, 'utf8'));
  if (JSON.stringify(current) !== JSON.stringify(locale)) {
    console.error(
      'backend/src/shared/en-locale.generated.json is out of date with src/i18n/locales/en.json; run npm run locale:sync',
    );
    process.exit(1);
  }
  console.log(`locale source in sync: ${translatable} translatable / ${total} total strings`);
} else {
  mkdirSync(dirname(TARGET), { recursive: true });
  writeFileSync(TARGET, `${JSON.stringify(locale, null, 2)}\n`);
  console.log(
    `packaged ${translatable} translatable / ${total} total strings into backend/src/shared/en-locale.generated.json`,
  );
}
