#!/usr/bin/env node
/**
 * Submit URLs to IndexNow (Bing, Yandex and other participating engines).
 *
 * The proof file must already be deployed at:
 *   https://attnd.io/<INDEXNOW_KEY>.txt
 *
 * Usage:
 *   node scripts/indexnow-submit.mjs https://attnd.io/en/ https://attnd.io/ru/
 *   node scripts/indexnow-submit.mjs --priority
 *   node scripts/indexnow-submit.mjs --priority --dry-run
 *
 * IndexNow only notifies engines about URLs. It does not guarantee crawling,
 * indexing, ranking or AI citations.
 */
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_KEY = 'attndio-indexnow-2026';
const HOST = 'attnd.io';
const key = process.env.INDEXNOW_KEY || DEFAULT_KEY;
const keyLocation = `https://${HOST}/${key}.txt`;
const args = process.argv.slice(2);
const usePriority = args.includes('--priority');
const dryRun = args.includes('--dry-run');
const explicitUrls = args.filter((arg) => /^https?:\/\//.test(arg));

const CORE_PATHS = [
  '/',
  '/queue-management',
  '/appointment-booking',
  '/event-registration',
  '/pricing',
];

const TOP_LOCALE_PATHS = [
  ...CORE_PATHS,
  '/solutions',
  '/solutions/healthcare',
  '/solutions/beauty',
  '/solutions/restaurants',
  '/solutions/retail',
  '/solutions/government',
  '/features',
  '/features/owner',
  '/features/consumer',
];

const TOP_LOCALES = ['es', 'de', 'fr', 'pt', 'it', 'ja', 'ko', 'tr', 'ar', 'hi'];

function pathOf(url) {
  try {
    return new URL(url).pathname.replace(/^\/[^/]+/, '') || '/';
  } catch {
    return '';
  }
}

async function fetchSitemap(locale) {
  const res = await fetch(`https://attnd.io/sitemaps/${locale}.xml`);
  if (!res.ok) return [];
  const xml = await res.text();
  return Array.from(xml.matchAll(/<loc>(.*?)<\/loc>/g), (match) => match[1]);
}

function selectByPaths(urls, paths) {
  const byPath = new Map(urls.map((url) => [pathOf(url), url]));
  return paths.map((path) => byPath.get(path)).filter(Boolean);
}

async function buildPriorityUrls() {
  const selected = [];
  const seen = new Set();
  const add = (urls) => {
    for (const url of urls) {
      if (seen.has(url)) continue;
      seen.add(url);
      selected.push(url);
    }
  };

  add(await fetchSitemap('en'));
  add(await fetchSitemap('ru'));

  const locales = [
    'am', 'ar', 'bn', 'cs', 'da', 'de', 'el', 'es', 'fa', 'fi', 'fil', 'fr', 'gu',
    'ha', 'he', 'hi', 'hu', 'hy', 'id', 'it', 'ja', 'kn', 'ko', 'mr', 'ms', 'nl',
    'no', 'pl', 'pt', 'ro', 'sv', 'sw', 'ta', 'te', 'th', 'tr', 'uk', 'ur', 'vi',
    'zh-CN',
  ];

  for (const locale of locales) {
    const urls = await fetchSitemap(locale);
    add(selectByPaths(urls, TOP_LOCALES.includes(locale) ? TOP_LOCALE_PATHS : CORE_PATHS));
  }

  return selected.slice(0, 10000);
}

const proofFile = path.join(process.cwd(), 'public', `${key}.txt`);
if (!fs.existsSync(proofFile)) {
  console.error(`Missing public proof file: ${proofFile}`);
  process.exit(1);
}

const liveProof = await fetch(keyLocation);
if (!liveProof.ok) {
  console.error(`IndexNow proof is not live (${liveProof.status}): ${keyLocation}`);
  process.exit(1);
}

const urls = usePriority ? await buildPriorityUrls() : explicitUrls;
if (urls.length === 0) {
  console.error('Usage: node scripts/indexnow-submit.mjs <url> [url...] | --priority');
  process.exit(1);
}

console.log(`Prepared ${urls.length} URLs.`);
if (dryRun) {
  console.log(urls.slice(0, 20).join('\n'));
  console.log('Dry run: nothing submitted.');
  process.exit(0);
}

const response = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({
    host: HOST,
    key,
    keyLocation,
    urlList: urls,
  }),
});

const body = await response.text();
console.log(`IndexNow ${response.status}: ${body || '(no body)'}`);
console.log(`Key location: ${keyLocation}`);
console.log(`URLs: ${urls.length}`);

if (!response.ok) process.exit(1);
