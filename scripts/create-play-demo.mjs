#!/usr/bin/env node
/**
 * Create a production demo owner account for Google Play review.
 *
 * The account is created through the real signup API (confirmed auth user,
 * profile, consent audit, auto-created organization) and then filled with a
 * demo clinic, a booking queue and an attendance event. Credentials are written
 * to `.tmp/play-demo-account.json` (gitignored) and never printed.
 *
 * Usage:
 *   node scripts/create-play-demo.mjs
 *   node scripts/create-play-demo.mjs --suffix=20261120
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

const API = (process.env.PLAY_DEMO_API_URL ?? 'https://api.attnd.io').replace(/\/$/, '');
const BASE_EMAIL = 'tester.vasya.pupkin@gmail.com';
const TERMS_VERSION = '2026-10-31';
const PRIVACY_VERSION = '2026-11-04';
const ROOT = process.cwd();
const OUT = join(ROOT, '.tmp', 'play-demo-account.json');

function arg(name, fallback) {
  const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

function envFile(path) {
  const values = {};
  if (!readFileSync || !path) return values;
  try {
    for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      values[line.slice(0, eq).trim()] = line.slice(eq + 1).trim().replace(/^"(.*)"$/, '$1');
    }
  } catch {
    /* optional file */
  }
  return values;
}

const supabase = envFile(join(ROOT, '.env.production.local'));
const SUPABASE_URL = (supabase.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '');
const SUPABASE_ANON = supabase.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

const suffix = arg('suffix', 'playreview');
const ownerEmail = `${BASE_EMAIL.replace('@', `+attndio-play-owner-${suffix}@`)}`;
const guestEmail = `${BASE_EMAIL.replace('@', `+attndio-play-guest-${suffix}@`)}`;
const password = `Attnd-${randomBytes(9).toString('base64url')}-${randomBytes(3).toString('hex')}!`;

async function call(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    throw new Error(`${method} ${path} -> ${response.status} ${text.slice(0, 400)}`);
  }
  return data;
}

async function signup(email, { owner }) {
  const exists = await call('/api/auth/email-exists', {
    method: 'POST',
    body: { email },
  });
  if (exists?.exists) throw new Error(`Account already exists: ${email}. Re-run with --suffix=...`);
  return call('/api/auth/signup', {
    method: 'POST',
    body: {
      email,
      password,
      firstName: 'Play',
      lastName: owner ? 'Owner' : 'Guest',
      isOwner: owner,
      acceptedTerms: true,
      termsVersion: TERMS_VERSION,
      privacyVersion: PRIVACY_VERSION,
    },
  });
}

const workingHours = {
  mon: { enabled: true, start: '09:00', end: '18:00' },
  tue: { enabled: true, start: '09:00', end: '18:00' },
  wed: { enabled: true, start: '09:00', end: '18:00' },
  thu: { enabled: true, start: '09:00', end: '18:00' },
  fri: { enabled: true, start: '09:00', end: '18:00' },
  sat: { enabled: false, start: '09:00', end: '18:00' },
  sun: { enabled: false, start: '09:00', end: '18:00' },
};

function yerevanInstant(daysAhead, hour) {
  const day = new Date();
  day.setUTCDate(day.getUTCDate() + daysAhead);
  while (day.getUTCDay() === 0 || day.getUTCDay() === 6) day.setUTCDate(day.getUTCDate() + 1);
  const y = day.getUTCFullYear();
  const m = String(day.getUTCMonth() + 1).padStart(2, '0');
  const d = String(day.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}T${String(hour).padStart(2, '0')}:00:00+04:00`;
}

async function activateQueue(queueId, token) {
  if (!SUPABASE_URL || !SUPABASE_ANON) {
    return { ok: false, reason: 'missing production Supabase URL/anon key' };
  }
  const response = await fetch(`${SUPABASE_URL}/rest/v1/queues?id=eq.${queueId}`, {
    method: 'PATCH',
    headers: {
      apikey: SUPABASE_ANON,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({ status: 'active' }),
  });
  if (!response.ok) return { ok: false, reason: `${response.status}: ${await response.text()}` };
  return { ok: true };
}

async function main() {
  const owner = await signup(ownerEmail, { owner: true });
  const ownerToken = owner.token;
  const ownerId = owner.user.id;
  const guest = await signup(guestEmail, { owner: false });

  const { org } = await call('/api/orgs', { token: ownerToken });
  if (!org?.id) throw new Error('Auto-created organization was not found');
  await call(`/api/orgs/${org.id}`, {
    method: 'PATCH',
    token: ownerToken,
    body: {
      name: 'Demo Clinic',
      description:
        'A demo clinic used for app-store review. It shows a consultation queue and an open-day event.',
      category: 'healthcare',
      address: '12 Amiryan Street',
      city: 'Yerevan',
      state_region: 'Yerevan',
      country: 'Armenia',
      country_code: 'AM',
      contact_email: 'support@attnd.io',
      contact_phone: '+374 10 000000',
    },
  });

  const bookingQueue = (
    await call('/api/queues', {
      method: 'POST',
      token: ownerToken,
      body: {
        organization_id: org.id,
        visibility: 'unlisted',
        name: 'Consultations',
        description: 'A 30-minute consultation with a specialist.',
        mode: 'booking',
        status: 'paused',
        category: 'healthcare',
        slot_duration: 30,
        calendar_horizon: 'month',
        timezone: 'Asia/Yerevan',
        address: '12 Amiryan Street',
        city: 'Yerevan',
        country: 'Armenia',
        country_code: 'AM',
        working_hours: workingHours,
        add_self_as_operator: true,
        default_locale: 'en',
      },
    })
  ).queue;

  let assignment = null;
  let bookingActive = false;
  try {
    assignment = (
      await call('/api/assignments', {
        method: 'POST',
        token: ownerToken,
        body: { queueId: bookingQueue.id, name: 'Consultation' },
      })
    ).assignment;
    await call(`/api/operators/${ownerId}/assignments`, {
      method: 'PUT',
      token: ownerToken,
      body: { queueId: bookingQueue.id, assignmentIds: [assignment.id] },
    });
    const activation = await activateQueue(bookingQueue.id, ownerToken);
    bookingActive = activation.ok;
    if (!activation.ok) console.warn(`booking queue activation skipped: ${activation.reason}`);
  } catch (error) {
    console.warn(`booking setup skipped: ${error.message}`);
  }

  const occurrenceStart = yerevanInstant(14, 10);
  const occurrenceEnd = yerevanInstant(14, 16);
  const eventQueue = (
    await call('/api/queues', {
      method: 'POST',
      token: ownerToken,
      body: {
        organization_id: org.id,
        visibility: 'unlisted',
        name: 'Open Day',
        description: 'Meet the team, tour the clinic and ask questions.',
        mode: 'attendance',
        status: 'active',
        category: 'healthcare',
        capacity: 20,
        timezone: 'Asia/Yerevan',
        address: '12 Amiryan Street',
        city: 'Yerevan',
        country: 'Armenia',
        country_code: 'AM',
        working_hours: workingHours,
        add_self_as_operator: true,
        default_locale: 'en',
        occurrences: [
          {
            startsAt: occurrenceStart,
            endsAt: occurrenceEnd,
            timezone: 'Asia/Yerevan',
            capacity: 20,
          },
        ],
      },
    })
  ).queue;

  let occurrence = null;
  try {
    const schedule = await call(`/api/attendance/queues/${eventQueue.id}/occurrences`, {
      token: ownerToken,
    });
    occurrence = schedule?.occurrences?.[0] ?? null;
  } catch (error) {
    console.warn(`occurrence lookup skipped: ${error.message}`);
  }

  const result = {
    createdAt: new Date().toISOString(),
    environment: API,
    owner: {
      email: ownerEmail,
      password,
      userId: ownerId,
      organizationId: org.id,
      organizationName: 'Demo Clinic',
    },
    guest: {
      email: guestEmail,
      password,
      userId: guest.user.id,
    },
    queues: {
      booking: {
        id: bookingQueue.id,
        name: 'Consultations',
        active: bookingActive,
        assignmentId: assignment?.id ?? null,
        publicUrl: `https://attnd.io/en/queues/${bookingQueue.id}`,
      },
      event: {
        id: eventQueue.id,
        name: 'Open Day',
        occurrenceId: occurrence?.id ?? null,
        startsAt: occurrenceStart,
        endsAt: occurrenceEnd,
        publicUrl: occurrence?.id ? `https://attnd.io/en/events/${occurrence.id}` : null,
      },
    },
    playConsoleAppAccess: [
      'Sign in with the owner email and password above.',
      'Open the owner dashboard.',
      'Queues → Consultations (booking).',
      'Queues → Open Day → event dates and guest list.',
    ],
  };

  mkdirSync(join(ROOT, '.tmp'), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`Demo account created: ${ownerEmail}`);
  console.log(`Credentials and sample-data URLs: ${OUT}`);
  console.log(`Booking queue active: ${bookingActive}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
