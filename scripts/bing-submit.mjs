#!/usr/bin/env node
/**
 * Submit priority URLs to Bing through the Webmaster URL Submission API.
 *
 * Quota is per verified site (Bing reports it; new sites often get far less
 * than the documented 10,000/day). The script reads the real quota first,
 * builds a prioritized list from the per-locale sitemaps, and submits only
 * what the quota allows. Keys stay local: set BING_WEBMASTER_API_KEY or keep
 * the key in .tmp/bing-api-key.txt (gitignored).
 *
 * Usage:
 *   node scripts/bing-submit.mjs
 *   node scripts/bing-submit.mjs --dry-run
 */
import fs from 'node:fs';

const SITE_URL = 'https://attnd.io/';
const API_BASE = 'https://ssl.bing.com/webmaster/api.svc/json';
const key =
  process.env.BING_WEBMASTER_API_KEY ||
  (fs.existsSync('.tmp/bing-api-key.txt')
    ? fs.readFileSync('.tmp/bing-api-key.txt', 'utf8').trim()
    : '');

if (!key) {
  console.error('Missing BING_WEBMASTER_API_KEY (or .tmp/bing-api-key.txt).');
  process.exit(1);
}

const dryRun = process.argv.includes('--dry-run');
const seed = process.argv.includes('--seed');
const seedLimitArg = process.argv.find((arg) => arg.startsWith('--seed-limit='));
const seedLimit = seedLimitArg ? Number(seedLimitArg.split('=')[1]) : 0;
const STATE_FILE = '.tmp/bing-submitted.json';

function loadSubmitted() {
  if (!fs.existsSync(STATE_FILE)) return new Set();
  try {
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function saveSubmitted(previous, urls) {
  const all = [...new Set([...previous, ...urls])].sort();
  fs.mkdirSync('.tmp', { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(all, null, 2));
}

const CORE_PATHS = [
  '/',
  '/queue-management',
  '/appointment-booking',
  '/event-registration',
  '/pricing',
];

const PRIORITY_PATHS = [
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
  '/how-it-works',
  '/help',
  '/download',
  '/about',
  '/browse',
  '/browse/food',
  '/browse/healthcare',
  '/browse/sports',
  '/browse/community',
  '/browse/education',
  '/browse/entertainment',
  '/news',
  '/legal/',
  '/best',
  '/best/queue-management-2027',
  '/best/appointment-booking-2027',
  '/best/event-registration-2027',
  '/best/waitwhile-alternatives-2027',
  '/best/qminder-alternatives-2027',
];

async function getQuota() {
  const url = `${API_BASE}/GetUrlSubmissionQuota?siteUrl=${encodeURIComponent(
    SITE_URL,
  )}&apikey=${encodeURIComponent(key)}`;
  const res = await fetch(url);
  const body = await res.json();
  if (!res.ok || !body.d) {
    throw new Error(`Quota request failed: ${res.status} ${JSON.stringify(body)}`);
  }
  return body.d;
}

async function fetchSitemap(locale) {
  const res = await fetch(`https://attnd.io/sitemaps/${locale}.xml`);
  if (!res.ok) return [];
  const xml = await res.text();
  return Array.from(xml.matchAll(/<loc>(.*?)<\/loc>/g), (match) => match[1]);
}

function pathOf(url) {
  try {
    return new URL(url).pathname.replace(/^\/[^/]+/, '') || '/';
  } catch {
    return '';
  }
}

function selectLocaleUrls(urls, paths) {
  const byPath = new Map(urls.map((url) => [pathOf(url), url]));
  return paths.map((path) => byPath.get(path)).filter(Boolean);
}

async function buildList(quota, submitted) {
  const selected = [];
  const seen = new Set();
  const add = (urls) => {
    for (const url of urls) {
      if (selected.length >= quota) return;
      if (!submitted.has(url) && !seen.has(url)) {
        seen.add(url);
        selected.push(url);
      }
    }
  };

  add(selectLocaleUrls(await fetchSitemap('en'), PRIORITY_PATHS));
  add(selectLocaleUrls(await fetchSitemap('ru'), PRIORITY_PATHS));

  const topLocales = new Set([
    'es', 'de', 'fr', 'pt', 'it', 'ja', 'ko', 'tr', 'ar', 'hi',
    'id', 'vi', 'pl', 'uk', 'nl',
  ]);
  const topPaths = [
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
  const locales = [
    'am', 'ar', 'bn', 'cs', 'da', 'de', 'el', 'es', 'fa', 'fi', 'fil', 'fr', 'gu',
    'ha', 'he', 'hi', 'hu', 'hy', 'id', 'it', 'ja', 'kn', 'ko', 'mr', 'ms', 'nl',
    'no', 'pl', 'pt', 'ro', 'sv', 'sw', 'ta', 'te', 'th', 'tr', 'uk', 'ur', 'vi',
    'zh-CN',
  ];

  for (const locale of locales) {
    add(selectLocaleUrls(await fetchSitemap(locale), topLocales.has(locale) ? topPaths : CORE_PATHS));
    if (selected.length >= quota) break;
  }

  return selected;
}

async function submitBatch(urls) {
  const res = await fetch(
    `${API_BASE}/SubmitUrlBatch?apikey=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ siteUrl: SITE_URL, urlList: urls }),
    },
  );
  const body = await res.text();
  if (!res.ok) {
    throw new Error(`Submit failed: ${res.status} ${body}`);
  }
  return body;
}

const quotaBefore = await getQuota();
const daily = Number(quotaBefore.DailyQuota || 0);
if (daily <= 0) {
  console.log('No daily Bing submission quota left today.');
  process.exit(0);
}

const submitted = loadSubmitted();
const limit = seed && seedLimit > 0 ? seedLimit : daily;
const urls = await buildList(limit, submitted);
console.log(`Bing quota before: daily=${daily}, monthly=${quotaBefore.MonthlyQuota}`);
console.log(`Already submitted (state): ${submitted.size}`);
console.log(`Selected URLs: ${urls.length}`);
console.log(urls.join('\n'));

if (seed) {
  saveSubmitted(submitted, urls);
  console.log(`Seeded ${urls.length} URLs into ${STATE_FILE}; nothing submitted.`);
  process.exit(0);
}

if (dryRun) {
  console.log('Dry run: nothing submitted.');
  process.exit(0);
}

for (let i = 0; i < urls.length; i += 500) {
  const batch = urls.slice(i, i + 500);
  console.log(`Submitting batch ${i / 500 + 1}: ${batch.length} URLs...`);
  await submitBatch(batch);
  saveSubmitted(submitted, batch);
  for (const url of batch) submitted.add(url);
}

const quotaAfter = await getQuota();
console.log(
  `Bing quota after: daily=${quotaAfter.DailyQuota}, monthly=${quotaAfter.MonthlyQuota}`,
);
