#!/usr/bin/env node
/**
 * Translate the Play Store listing into the app's published UI languages.
 *
 * Source copy lives here so a store-listing change is deliberate and reviewable.
 * Outputs `.tmp/play-store/store-listing-translations.csv` for Play Console's
 * "Import translations with AI" file importer.
 *
 * Usage:
 *   node scripts/play-store-listing-translations.mjs
 *   GOOGLE_TRANSLATE_API_KEY=... node scripts/play-store-listing-translations.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const OUT_DIR = join(ROOT, '.tmp', 'play-store');
const OUT_CSV = join(OUT_DIR, 'store-listing-translations.csv');
const OUT_JSON = join(OUT_DIR, 'store-listing-translations.json');

const APP_NAME = 'attnd.io: Queue & Booking';
const APP_DESCRIPTOR = 'Queue & Booking';
const SHORT_DESCRIPTION = 'Queues, appointment booking and event registration.';
const SHORT_FALLBACK = 'Queues, bookings and event registration.';
const APP_NAME_OVERRIDES = {
  ar: 'attnd.io: قوائم وحجوزات',
  'fr-FR': 'attnd.io: Files et réservation',
  'hu-HU': 'attnd.io: Sorok és foglalás',
  'nl-NL': 'attnd.io: Wachtrijen & boeken',
  'ru-RU': 'attnd.io: Очереди и запись',
};
const FULL_DESCRIPTION = `attnd.io helps organizations run queues, appointments and events from one simple app.

For customers:
• Join a queue and follow your place live
• Book an appointment or service in available time slots
• RSVP to events and get a QR code for check-in
• Receive reminders and updates in your language

For teams:
• Set up scheduled bookings, services and capacity
• Manage live bookings and service flow
• Check people in with a QR scanner
• Add staff with roles and invitations
• Track activity with built-in analytics
• Publish a public page with your own cover and details

Built for clinics, salons, restaurants, retail and community events. Supports multiple languages and works on mobile and web.

Create a free account to get started. Business tools are available from the same account.`;

// Play locale -> Google Translate target. Brand name stays untranslated.
const LOCALES = {
  am: 'am',
  ar: 'ar',
  'bn-BD': 'bn',
  'cs-CZ': 'cs',
  'da-DK': 'da',
  'de-DE': 'de',
  'el-GR': 'el',
  'es-ES': 'es',
  'es-419': 'es',
  'fa-IR': 'fa',
  'fi-FI': 'fi',
  fil: 'tl',
  'fr-FR': 'fr',
  gu: 'gu',
  'iw-IL': 'he',
  'hi-IN': 'hi',
  'hu-HU': 'hu',
  'hy-AM': 'hy',
  id: 'id',
  'it-IT': 'it',
  'ja-JP': 'ja',
  'kn-IN': 'kn',
  'ko-KR': 'ko',
  'mr-IN': 'mr',
  ms: 'ms',
  'nl-NL': 'nl',
  'no-NO': 'no',
  'pl-PL': 'pl',
  'pt-BR': 'pt',
  'pt-PT': 'pt',
  ro: 'ro',
  'ru-RU': 'ru',
  'sv-SE': 'sv',
  sw: 'sw',
  'ta-IN': 'ta',
  'te-IN': 'te',
  th: 'th',
  'tr-TR': 'tr',
  uk: 'uk',
  ur: 'ur',
  vi: 'vi',
  'zh-CN': 'zh-CN',
};

function envFile(path) {
  const values = {};
  try {
    for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      values[line.slice(0, eq).trim()] = line
        .slice(eq + 1)
        .trim()
        .replace(/^"(.*)"$/, '$1');
    }
  } catch {
    /* optional */
  }
  return values;
}

function apiKey() {
  if (process.env.GOOGLE_TRANSLATE_API_KEY) return process.env.GOOGLE_TRANSLATE_API_KEY;
  const local = envFile(join(ROOT, 'backend', '.env.local'));
  const base = envFile(join(ROOT, 'backend', '.env'));
  return local.GOOGLE_TRANSLATE_API_KEY ?? base.GOOGLE_TRANSLATE_API_KEY ?? '';
}

function decodeEntities(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

async function translate(key, target, texts) {
  const response = await fetch(
    `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: texts, target, format: 'text', source: 'en' }),
    },
  );
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(`${target} ${response.status}: ${JSON.stringify(body).slice(0, 300)}`);
  }
  return (body?.data?.translations ?? []).map((t) => decodeEntities(t.translatedText));
}

function csvCell(value) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

async function main() {
  const key = apiKey();
  if (!key) throw new Error('GOOGLE_TRANSLATE_API_KEY is required');
  mkdirSync(OUT_DIR, { recursive: true });

  const rows = [{ locale: 'en-US', appName: APP_NAME, short: SHORT_DESCRIPTION, full: FULL_DESCRIPTION }];
  for (const [locale, target] of Object.entries(LOCALES)) {
    const [descriptor, queues, bookings, short, shortFallback, full] = await translate(key, target, [
      APP_DESCRIPTOR,
      'Queues',
      'Bookings',
      SHORT_DESCRIPTION,
      SHORT_FALLBACK,
      FULL_DESCRIPTION,
    ]);
    let appName = APP_NAME_OVERRIDES[locale] ?? `attnd.io: ${descriptor.trim()}`;
    if (appName.length > 30) appName = `attnd.io: ${queues.trim()}`;
    if (appName.length > 30) appName = `attnd.io: ${bookings.trim()}`;
    if (appName.length > 30) appName = 'attnd.io';
    let chosenShort = short;
    if (short.length > 80) {
      chosenShort = shortFallback;
      if (chosenShort.length > 80) {
        console.warn(`${locale}: short description fallback is ${chosenShort.length}/80 characters`);
      }
    }
    rows.push({ locale, appName, short: chosenShort, full });
    process.stdout.write(`${locale} `);
  }
  process.stdout.write('\n');

  writeFileSync(OUT_JSON, `${JSON.stringify(rows, null, 2)}\n`);
  const header = ['Locale', 'App name', 'Short description', 'Full description'];
  const csv = [
    header.map(csvCell).join(','),
    ...rows.map((row) =>
      [row.locale, row.appName, row.short, row.full].map(csvCell).join(','),
    ),
  ].join('\n');
  writeFileSync(OUT_CSV, `${csv}\n`);
  console.log(`Wrote ${rows.length} locales to ${OUT_CSV}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});

