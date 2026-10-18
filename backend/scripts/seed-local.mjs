#!/usr/bin/env node
// Seed the local Docker Postgres with a curated, namespaced dataset covering
// every entity and every enumerated type (org categories/statuses, all three
// queue modes, all user roles, cross-org operators, far-future + outdated
// tickets, freed-slot watches/offers/releases, attendance, monitors, etc.).
//
// Additive + idempotent: everything lives under the `@seed.arrivio.test`
// namespace (plus one `qm-*@arrivio.app` monitor). Re-running deletes only the
// previous seed rows and reinserts; pulled-live data is untouched.
//
// All accounts use the password `testpass123` (bcrypt, backend-compatible).
//
// Usage:  npm --prefix backend run seed:local
// Safety: refuses to run against a non-local host unless ALLOW_REMOTE_SEED=1.

import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import postgres from 'postgres';
import bcrypt from 'bcryptjs';

const here = dirname(fileURLToPath(import.meta.url));
const backendDir = resolve(here, '..');

function readEnv(path) {
  const out = {};
  let text = '';
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return out;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

const env = { ...readEnv(resolve(backendDir, '.env')), ...readEnv(resolve(backendDir, '.env.local')) };
const DATABASE_URL =
  process.env.DATABASE_URL || env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

const host = (() => {
  try {
    return new URL(DATABASE_URL).hostname;
  } catch {
    return '';
  }
})();
if (!['127.0.0.1', 'localhost', '::1'].includes(host) && process.env.ALLOW_REMOTE_SEED !== '1') {
  console.error(`Refusing to seed non-local host "${host}". Set ALLOW_REMOTE_SEED=1 to override.`);
  process.exit(1);
}

const PASSWORD = 'testpass123';
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 10);

const sql = postgres(DATABASE_URL, { max: 4, onnotice: () => {} });

const uid = () => crypto.randomUUID();
const iso = (d) => new Date(d).toISOString();
const days = (n) => Date.now() + n * 86400000;
// Offset helper: callers compose it with `days()` (e.g. `days(-20) + hours(3)`),
// so it must NOT add Date.now() again — doing so landed timestamps in 2083.
const hours = (n) => n * 3600000;
const minutes = (n) => n * 60000;
const hex = (n) => crypto.randomBytes(n).toString('hex');

const WEEK = {
  mon: { enabled: true, start: '09:00', end: '17:00' },
  tue: { enabled: true, start: '09:00', end: '17:00' },
  wed: { enabled: true, start: '09:00', end: '17:00' },
  thu: { enabled: true, start: '09:00', end: '17:00' },
  fri: { enabled: true, start: '09:00', end: '17:00' },
  sat: { enabled: true, start: '10:00', end: '14:00' },
  sun: { enabled: false, start: '00:00', end: '00:00' },
};

// ---------------------------------------------------------------------------
// Data model
// ---------------------------------------------------------------------------

// key -> role flags + optional plans. `owner` implies an organization.
const USERS = [
  { key: 'admin', first: 'Ada', last: 'Admin', admin: true },
  { key: 'reviewer', first: 'Rex', last: 'Reviewer', reviewer: true },

  // One owner per organization (14 categories + 3 status demos).
  { key: 'owner-healthcare', first: 'Hannah', last: 'Hart', owner: true },
  { key: 'owner-government', first: 'Greg', last: 'Gov', owner: true },
  { key: 'owner-finance', first: 'Fiona', last: 'Ford', owner: true, ownerPlan: { id: 'premium', expired: true } },
  { key: 'owner-education', first: 'Ethan', last: 'Edu', owner: true },
  { key: 'owner-retail', first: 'Rita', last: 'Retail', owner: true },
  { key: 'owner-food', first: 'Oscar', last: 'Oliver', owner: true },
  { key: 'owner-entertainment', first: 'Elena', last: 'Evans', owner: true },
  { key: 'owner-sports', first: 'Sam', last: 'Stone', owner: true },
  { key: 'owner-hobbies', first: 'Hugo', last: 'Hill', owner: true },
  // Owner + operator + consumer (role switching / cross administration).
  {
    key: 'owner-consult',
    first: 'Cora',
    last: 'Cross',
    owner: true,
    operator: true,
    ownerPlan: { id: 'premium' },
  },
  { key: 'owner-community', first: 'Cleo', last: 'Cole', owner: true },
  { key: 'owner-transport', first: 'Tina', last: 'Turner', owner: true },
  { key: 'owner-support', first: 'Sven', last: 'Soto', owner: true },
  { key: 'owner-other', first: 'Olga', last: 'Ortiz', owner: true },
  { key: 'owner-draft', first: 'Dora', last: 'Draft', owner: true },
  { key: 'owner-pending', first: 'Petra', last: 'Pending', owner: true },
  { key: 'owner-rejected', first: 'Rolf', last: 'Rejected', owner: true },

  // Shared operators (cross-org).
  { key: 'op-north', first: 'Nora', last: 'North', operator: true },
  { key: 'op-south', first: 'Sean', last: 'South', operator: true },
  { key: 'op-cross', first: 'Cody', last: 'Cross', operator: true },
  { key: 'op-solo', first: 'Solo', last: 'Solo', operator: true },

  // Consumers.
  { key: 'customer-alice', first: 'Alice', last: 'Anders' },
  { key: 'customer-bob', first: 'Bob', last: 'Baker' },
  { key: 'customer-carol', first: 'Carol', last: 'Clark', consumerPlan: { id: 'consumer_premium' } },
  { key: 'customer-dave', first: 'Dave', last: 'Davis', consumerPlan: { id: 'consumer_pro' } },
  {
    key: 'customer-erin',
    first: 'Erin',
    last: 'Evans',
    consumerPlan: { id: 'consumer_premium', expired: true },
  },
];

const ORGS = [
  {
    key: 'healthcare', owner: 'owner-healthcare', name: 'Aurora Medical Clinic', category: 'healthcare',
    status: 'confirmed', city: 'Yerevan', cc: 'AM', state: 'Yerevan', postcode: '0001', lat: 40.1811, lng: 44.5136,
    desc: 'Walk-in and scheduled care for the whole family.',
  },
  {
    key: 'government', owner: 'owner-government', name: 'Yerevan Passport Office', category: 'government',
    status: 'confirmed', city: 'Yerevan', cc: 'AM', state: 'Yerevan', postcode: '0010', lat: 40.1776, lng: 44.5126,
    desc: 'Passport, ID and civil registry services.',
  },
  {
    key: 'finance', owner: 'owner-finance', name: 'Cascade Bank', category: 'finance',
    status: 'confirmed', city: 'Yerevan', cc: 'AM', state: 'Yerevan', postcode: '0015', lat: 40.1857, lng: 44.5167,
    desc: 'Retail banking branch with advisory desks.',
  },
  {
    key: 'education', owner: 'owner-education', name: 'Bright Future Academy', category: 'education',
    status: 'confirmed', city: 'Gyumri', cc: 'AM', state: 'Shirak', postcode: '3101', lat: 40.7894, lng: 43.8475,
    desc: 'Community school open days and workshops.',
  },
  {
    key: 'retail', owner: 'owner-retail', name: 'FreshMart Supermarket', category: 'retail',
    status: 'confirmed', city: 'Yerevan', cc: 'AM', state: 'Yerevan', postcode: '0025', lat: 40.1918, lng: 44.5095,
    desc: 'Grocery pickup and service counter.',
  },
  {
    key: 'food', owner: 'owner-food', name: 'Spice Table Restaurant', category: 'food',
    status: 'confirmed', city: 'Yerevan', cc: 'AM', state: 'Yerevan', postcode: '0009', lat: 40.1792, lng: 44.5155,
    desc: 'Modern Armenian cuisine, reservations recommended.',
  },
  {
    key: 'entertainment', owner: 'owner-entertainment', name: 'CineStar Multiplex', category: 'entertainment',
    status: 'confirmed', city: 'Yerevan', cc: 'AM', state: 'Yerevan', postcode: '0033', lat: 40.1555, lng: 44.5286,
    desc: 'Premieres, screenings and special events.',
  },
  {
    key: 'sports', owner: 'owner-sports', name: 'FitZone Gym', category: 'sports',
    status: 'confirmed', city: 'Yerevan', cc: 'AM', state: 'Yerevan', postcode: '0054', lat: 40.2065, lng: 44.5210,
    desc: 'Personal training and group fitness classes.',
  },
  {
    key: 'hobbies', owner: 'owner-hobbies', name: 'Clay & Craft Studio', category: 'hobbies',
    status: 'confirmed', city: 'Vanadzor', cc: 'AM', state: 'Lori', postcode: '2001', lat: 40.8128, lng: 44.4883,
    desc: 'Pottery, ceramics and handcraft workshops.',
  },
  {
    key: 'business', owner: 'owner-consult', name: 'Consult Hub', category: 'business',
    status: 'confirmed', city: 'Yerevan', cc: 'AM', state: 'Yerevan', postcode: '0060', lat: 40.1760, lng: 44.5200,
    desc: 'Business and strategy advisory sessions.',
  },
  {
    key: 'community', owner: 'owner-community', name: 'Neighborhood Help Desk', category: 'community',
    status: 'confirmed', city: 'Yerevan', cc: 'AM', state: 'Yerevan', postcode: '0037', lat: 40.1500, lng: 44.5000,
    desc: 'Mutual aid and local support services.',
  },
  {
    key: 'transport', owner: 'owner-transport', name: 'Skyline Transfers', category: 'transport',
    status: 'confirmed', city: 'Yerevan', cc: 'AM', state: 'Yerevan', postcode: '0041', lat: 40.1420, lng: 44.3960,
    desc: 'Airport and city transfer bookings.',
  },
  {
    key: 'support', owner: 'owner-support', name: 'SupportLine', category: 'customer_service',
    status: 'confirmed', city: 'Yerevan', cc: 'AM', state: 'Yerevan', postcode: '0070', lat: 40.1700, lng: 44.5300,
    desc: 'Customer support counters.',
  },
  {
    key: 'other', owner: 'owner-other', name: 'City Services Desk', category: 'other',
    status: 'confirmed', city: 'Yerevan', cc: 'AM', state: 'Yerevan', postcode: '0080', lat: 40.1650, lng: 44.5050,
    desc: 'Miscellaneous city services.',
  },
  {
    key: 'draft', owner: 'owner-draft', name: 'Draft Ventures', category: 'business',
    status: 'draft', city: 'Yerevan', cc: 'AM', state: 'Yerevan', postcode: '0090', lat: 40.1600, lng: 44.5400,
    desc: 'Work in progress, not yet submitted.',
  },
  {
    key: 'pending', owner: 'owner-pending', name: 'Pending Cafe', category: 'food',
    status: 'pending', submittedDaysAgo: 3, city: 'Yerevan', cc: 'AM', state: 'Yerevan', postcode: '0095',
    lat: 40.1520, lng: 44.5120, desc: 'Awaiting reviewer approval.',
  },
  {
    key: 'rejected', owner: 'owner-rejected', name: 'Rejected Barbershop', category: 'other',
    status: 'rejected', submittedDaysAgo: 30, reviewedDaysAgo: 25, reviewNote: 'Incomplete address, please resubmit.',
    city: 'Yerevan', cc: 'AM', state: 'Yerevan', postcode: '0099', lat: 40.1470, lng: 44.5080,
    desc: 'Rejected submission kept for the review demo.',
  },
];

// services: booking queues -> leaves (staffed) + optional org-scope global service.
const QUEUES = [
  // --- healthcare ---
  {
    key: 'health-booking', owner: 'owner-healthcare', org: 'healthcare', name: 'Vaccination & Check-up Booking',
    mode: 'booking', status: 'active', category: 'healthcare', visibility: 'listed', vm: 'qr',
    slot: 15, horizon: 'month', tz: 'Asia/Yerevan', city: 'Yerevan', cc: 'AM', lat: 40.1811, lng: 44.5136,
    address: '12 Abovyan St', postcode: '0001', featuredDays: 30,
    desc: 'Book a vaccination or general check-up slot.',
    services: { leaves: [['Vaccination Room', ['op-north']], ['Consultation Room', ['op-north', 'op-cross']]] },
  },
  {
    key: 'health-walkin', owner: 'owner-healthcare', org: 'healthcare', name: 'Walk-in Triage',
    mode: 'queue', status: 'active', category: 'healthcare', visibility: 'listed', vm: 'qr', capacity: 50,
    city: 'Yerevan', cc: 'AM', lat: 40.1811, lng: 44.5136, desc: 'Take a number for the triage nurse.',
  },
  // --- government ---
  {
    key: 'gov-walkin', owner: 'owner-government', org: 'government', name: 'Passport Counter',
    mode: 'queue', status: 'active', category: 'government', visibility: 'listed', vm: 'otp', capacity: 100,
    city: 'Yerevan', cc: 'AM', lat: 40.1776, lng: 44.5126, desc: 'Passport and ID issuance queue.',
  },
  // --- finance ---
  {
    key: 'fin-booking', owner: 'owner-finance', org: 'finance', name: 'Loan Advisor',
    mode: 'booking', status: 'active', category: 'finance', visibility: 'listed', vm: 'qr',
    slot: 30, horizon: 'quarter', tz: 'Asia/Yerevan', paid: true, price: 5000, currency: 'AMD',
    city: 'Yerevan', cc: 'AM', lat: 40.1857, lng: 44.5167, desc: 'Advisory session with a loan specialist.',
    services: { leaves: [['Loan Advisor', ['op-north', 'op-south']], ['Account Opening', ['op-south']]] },
  },
  // --- education ---
  {
    key: 'edu-attendance', owner: 'owner-education', org: 'education', name: 'Open Day',
    mode: 'attendance', status: 'active', category: 'education', visibility: 'listed', vm: 'qr',
    city: 'Gyumri', cc: 'AM', lat: 40.7894, lng: 43.8475, desc: 'Register and check in for our open days.',
  },
  // --- retail ---
  {
    key: 'retail-walkin', owner: 'owner-retail', org: 'retail', name: 'Pickup Counter',
    mode: 'queue', status: 'active', category: 'retail', visibility: 'listed', vm: 'qr', capacity: 30,
    city: 'Yerevan', cc: 'AM', lat: 40.1918, lng: 44.5095, desc: 'Collect online orders in store.',
  },
  // --- food ---
  {
    key: 'food-booking', owner: 'owner-food', org: 'food', name: 'Table Reservation',
    mode: 'booking', status: 'active', category: 'food', visibility: 'listed', vm: 'none',
    slot: 120, horizon: 'month', tz: 'Asia/Yerevan', city: 'Yerevan', cc: 'AM', lat: 40.1792, lng: 44.5155,
    desc: 'Reserve a table for lunch or dinner.',
    services: { leaves: [['Lunch Table', ['op-south']], ['Dinner Table', ['op-south', 'op-cross']]] },
  },
  // --- entertainment ---
  {
    key: 'ent-attendance', owner: 'owner-entertainment', org: 'entertainment', name: 'Movie Premiere',
    mode: 'attendance', status: 'active', category: 'entertainment', visibility: 'listed', vm: 'qr',
    city: 'Yerevan', cc: 'AM', lat: 40.1555, lng: 44.5286, featuredDays: 20,
    desc: 'RSVP for premieres and special screenings.',
  },
  // --- sports ---
  {
    key: 'sports-booking', owner: 'owner-sports', org: 'sports', name: 'Gym Session',
    mode: 'booking', status: 'active', category: 'sports', visibility: 'listed', vm: 'qr',
    slot: 60, horizon: 'year', tz: 'Asia/Yerevan', city: 'Yerevan', cc: 'AM', lat: 40.2065, lng: 44.5210,
    desc: 'Book a personal training or group class.',
    services: { leaves: [['Personal Training', ['op-cross']], ['Group Class', ['op-cross', 'op-solo']]] },
  },
  // --- hobbies ---
  {
    key: 'hobby-attendance', owner: 'owner-hobbies', org: 'hobbies', name: 'Pottery Workshop',
    mode: 'attendance', status: 'active', category: 'hobbies', visibility: 'listed', vm: 'none',
    city: 'Vanadzor', cc: 'AM', lat: 40.8128, lng: 44.4883, desc: 'Hands-on ceramics workshops.',
  },
  // --- business (global/org-scope service demo) ---
  {
    key: 'biz-booking', owner: 'owner-consult', org: 'business', name: 'Consultation Session',
    mode: 'booking', status: 'active', category: 'business', visibility: 'listed', vm: 'qr',
    slot: 45, horizon: 'quarter', tz: 'Asia/Yerevan', city: 'Yerevan', cc: 'AM', lat: 40.1760, lng: 44.5200,
    desc: 'Strategy session with a consultant.',
    services: {
      leaves: [['Strategy Session', ['op-cross']]],
      global: [['Advisory (all queues)', ['op-cross', 'owner-consult']]],
    },
  },
  // --- community ---
  {
    key: 'comm-walkin', owner: 'owner-community', org: 'community', name: 'Community Help Desk',
    mode: 'queue', status: 'active', category: 'community', visibility: 'listed', vm: 'geolocation',
    capacity: 20, city: 'Yerevan', cc: 'AM', lat: 40.1500, lng: 44.5000, desc: 'Local aid and referrals.',
  },
  // --- transport (paused) ---
  {
    key: 'transport-booking', owner: 'owner-transport', org: 'transport', name: 'Airport Transfer',
    mode: 'booking', status: 'paused', category: 'transport', visibility: 'listed', vm: 'none',
    slot: 60, horizon: 'month', tz: 'Asia/Yerevan',
    city: 'Yerevan', cc: 'AM', lat: 40.1420, lng: 44.3960, desc: 'Schedule an airport pickup.',
    services: { leaves: [['Airport Pickup', ['op-south']]] },
  },
  // --- customer service (closed) ---
  {
    key: 'support-walkin', owner: 'owner-support', org: 'support', name: 'Support Window',
    mode: 'queue', status: 'closed', category: 'customer_service', visibility: 'listed', vm: 'qr', capacity: 20,
    city: 'Yerevan', cc: 'AM', lat: 40.1700, lng: 44.5300, desc: 'Temporarily closed support counter.',
  },
  // --- other (org-backed but unlisted) ---
  {
    key: 'other-walkin', owner: 'owner-other', org: 'other', name: 'City Services Desk',
    mode: 'queue', status: 'active', category: 'other', visibility: 'unlisted', vm: 'none', capacity: 10,
    city: 'Yerevan', cc: 'AM', lat: 40.1650, lng: 44.5050, desc: 'Unlisted walk-in desk.',
  },
  // --- draft / pending / rejected orgs ---
  {
    key: 'draft-q', owner: 'owner-draft', org: 'draft', name: 'Draft Booking', mode: 'booking', status: 'paused',
    category: 'business', visibility: 'listed', vm: 'none', slot: 30, horizon: 'month', tz: 'Asia/Yerevan',
    city: 'Yerevan', cc: 'AM', lat: 40.1600, lng: 44.5400, desc: 'Belongs to a draft org.',
  },
  {
    key: 'pending-q', owner: 'owner-pending', org: 'pending', name: 'Pending Cafe Queue', mode: 'queue',
    status: 'paused', category: 'food', visibility: 'listed', vm: 'none', capacity: 15,
    city: 'Yerevan', cc: 'AM', lat: 40.1520, lng: 44.5120, desc: 'Belongs to a pending org.',
  },
  {
    key: 'rejected-q', owner: 'owner-rejected', org: 'rejected', name: 'Rejected Shop Queue', mode: 'queue',
    status: 'paused', category: 'other', visibility: 'unlisted', vm: 'none', capacity: 5,
    city: 'Yerevan', cc: 'AM', lat: 40.1470, lng: 44.5080, desc: 'Belongs to a rejected org.',
  },
  // --- org-less direct-link queues ---
  {
    key: 'popup-booking', owner: 'owner-healthcare', org: null, name: 'Pop-up Rapid Test',
    mode: 'booking', status: 'active', category: 'healthcare', visibility: 'unlisted', vm: 'qr',
    slot: 20, horizon: 'month', tz: 'Asia/Yerevan', city: 'Yerevan', cc: 'AM', lat: 40.1790, lng: 44.5150,
    desc: 'Direct-link pop-up, no organization.',
    services: { leaves: [['Rapid Test', ['op-cross']]] },
  },
  {
    key: 'popup-walkin', owner: 'owner-community', org: null, name: 'Concert Entrance',
    mode: 'queue', status: 'active', category: 'community', visibility: 'unlisted', vm: 'qr', capacity: 200,
    city: 'Yerevan', cc: 'AM', lat: 40.1810, lng: 44.5100, desc: 'Direct-link entrance queue.',
  },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const users = {}; // key -> id
const orgs = {}; // key -> id
const queues = {}; // key -> id
const assignments = {}; // "queueKey/leafName" -> id

async function insertUser(u) {
  const id = uid();
  const email = `${u.key}@seed.arrivio.test`;
  await sql`
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      confirmation_token, recovery_token, email_change, email_change_token_new,
      email_change_token_current, reauthentication_token, phone_change, phone_change_token,
      raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous, created_at, updated_at
    ) values (
      '00000000-0000-0000-0000-000000000000', ${id}, 'authenticated', 'authenticated', ${email},
      ${PASSWORD_HASH}, now(), '', '', '', '', '', '', '', '',
      ${sql.json({ provider: 'email', providers: ['email'] })},
      ${sql.json({
        sub: id,
        email,
        first_name: u.first,
        last_name: u.last,
        email_verified: true,
        phone_verified: false,
      })},
      false, false, now(), now()
    )`;
  await sql`
    update profiles set
      is_queue_owner = ${!!u.owner},
      is_operator = ${!!u.operator},
      is_admin = ${!!u.admin},
      is_reviewer = ${!!u.reviewer},
      locale = ${u.key.startsWith('owner') || u.reviewer ? 'en' : 'es'},
      phone = ${'+374 00 ' + Math.floor(100000 + Math.random() * 899999)}
    where id = ${id}`;
  users[u.key] = id;
  return id;
}

async function patchOrg(key, o) {
  const ownerId = users[o.owner];
  const rows = await sql`select id from organizations where owner_id = ${ownerId}`;
  if (!rows[0]) throw new Error(`org not auto-created for ${o.owner}`);
  const orgId = rows[0].id;
  orgs[key] = orgId;
  const submitted = o.submittedDaysAgo != null ? iso(days(-o.submittedDaysAgo)) : null;
  const reviewed = o.reviewedDaysAgo != null ? iso(days(-o.reviewedDaysAgo)) : null;
  await sql`
    update organizations set
      category = ${o.category},
      status = ${o.status},
      latitude = ${o.lat ?? null},
      longitude = ${o.lng ?? null},
      contact_email = ${`contact@${key}.example`},
      contact_phone = ${'+374 10 ' + Math.floor(100000 + Math.random() * 899999)},
      website = ${`https://${key}.example`},
      registration_id = ${o.status === 'confirmed' ? `AM-REG-${hex(3).toUpperCase()}` : null},
      submitted_at = ${submitted}::timestamptz,
      reviewed_at = ${reviewed}::timestamptz,
      review_note = ${o.reviewNote ?? null}
    where id = ${orgId}`;
  // Entity text lives only in the translations table (source locale included).
  await sql`
    insert into organization_translations
      (organization_id, locale, name, description, address, city, state_region, postcode,
       country, country_code, updated_by, updated_at)
    values (${orgId}, 'en', ${o.name}, ${o.desc ?? null}, ${o.address ?? null}, ${o.city ?? null},
            ${o.state ?? null}, ${o.postcode ?? null}, 'Armenia', ${o.cc ?? 'AM'}, ${ownerId}, now())
    on conflict (organization_id, locale) do update set
      name = excluded.name, description = excluded.description, address = excluded.address,
      city = excluded.city, state_region = excluded.state_region, postcode = excluded.postcode,
      country = excluded.country, country_code = excluded.country_code,
      updated_by = excluded.updated_by, updated_at = now()`;
}

async function setSubscription(ownerKey, kind, planId, expired = false) {
  const started = iso(days(-60));
  const expires = expired ? iso(days(-10)) : iso(days(30));
  const rates =
    planId === 'premium'
      ? { rate: '0.0200', fee: '0.30' }
      : { rate: null, fee: null };
  await sql`
    update account_subscriptions set
      plan_id = ${planId},
      commission_rate = ${rates.rate},
      flat_fee = ${rates.fee},
      started_at = ${started}::timestamptz,
      expires_at = ${expires}::timestamptz
    where owner_id = ${users[ownerKey]} and kind = ${kind}`;

  if (kind === 'owner' && planId === 'premium' && !expired) {
    await sql`
      update organizations set subscription_tier = 'premium', commission_rate = 0.0200, flat_fee = 0.30,
        subscription_start = ${started}::timestamptz, subscription_end = ${expires}::timestamptz
      where owner_id = ${users[ownerKey]}`;
  }
}

async function insertQueue(q) {
  const orgId = q.org ? orgs[q.org] : null;
  const stagingStatus = q.mode === 'booking' && q.status === 'active' ? 'paused' : q.status;
  const rows = await sql`
    insert into queues (
      organization_id, owner_id, mode, status, capacity, verification_method,
      latitude, longitude, working_hours, category, timezone, slot_duration, calendar_horizon,
      is_paid, ticket_price, currency, visibility, featured_until
    ) values (
      ${orgId}, ${users[q.owner]}, ${q.mode}::queue_mode,
      ${stagingStatus}::queue_status, ${q.capacity ?? null}, ${q.vm}::verification_method,
      ${q.lat ?? null}, ${q.lng ?? null},
      ${sql.json(WEEK)}, ${q.category}, ${q.tz ?? 'UTC'}, ${q.slot ?? null},
      ${q.horizon ?? 'month'}, ${!!q.paid}, ${q.paid ? q.price : null}, ${q.currency ?? 'USD'},
      ${q.visibility}, ${q.featuredDays ? iso(days(q.featuredDays)) : null}::timestamptz
    ) returning id`;
  const queueId = rows[0].id;
  queues[q.key] = queueId;
  // Queue text lives only in the translations table (source locale included).
  await sql`
    insert into queue_translations
      (queue_id, locale, name, description, address, city, state_region, postcode,
       country, country_code, updated_by, updated_at)
    values (${queueId}, 'en', ${q.name}, ${q.desc ?? null}, ${q.address ?? null}, ${q.city ?? null},
            ${q.state ?? null}, ${q.postcode ?? null}, 'Armenia', ${q.cc ?? 'AM'}, ${users[q.owner]}, now())
    on conflict (queue_id, locale) do update set
      name = excluded.name, description = excluded.description, address = excluded.address,
      city = excluded.city, state_region = excluded.state_region, postcode = excluded.postcode,
      country = excluded.country, country_code = excluded.country_code,
      updated_by = excluded.updated_by, updated_at = now()`;
}

async function insertServices(q) {
  if (!q.services) return;
  const queueId = queues[q.key];
  const allOperators = new Set();

  if (q.services.global) {
    for (const [name, ops] of q.services.global) {
      const a = await sql`
        insert into queue_assignments (queue_id, organization_id, scope, name, sort_order)
        values (null, ${orgs[q.org]}, 'org', ${name}, ${0}) returning id`;
      assignments[`global/${name}`] = a[0].id;
      for (const op of ops) {
        await sql`insert into operator_assignments (queue_id, operator_id, assignment_id)
          values (null, ${users[op]}, ${a[0].id})`;
        allOperators.add(op);
      }
    }
  }

  let parentId = null;
  if (q.services.leaves.length > 1) {
    const p = await sql`
      insert into queue_assignments (queue_id, scope, name, sort_order)
      values (${queueId}, 'queue', ${q.name + ' Services'}, ${0}) returning id`;
    parentId = p[0].id;
  }

  let order = 1;
  for (const [name, ops] of q.services.leaves) {
    const a = await sql`
      insert into queue_assignments (queue_id, parent_id, scope, name, sort_order)
      values (${queueId}, ${parentId}, 'queue', ${name}, ${order++}) returning id`;
    assignments[`${q.key}/${name}`] = a[0].id;
    for (const op of ops) {
      await sql`insert into operator_assignments (queue_id, operator_id, assignment_id)
        values (${queueId}, ${users[op]}, ${a[0].id})`;
      allOperators.add(op);
    }
  }

  for (const op of allOperators) {
    await sql`
      insert into queue_operators (queue_id, operator_id, invited_by, status)
      values (${queueId}, ${users[op]}, ${users[q.owner]}, 'active')
      on conflict do nothing`;
  }
}

let ticketSeq = 0;
async function insertTicket(t, opts = {}) {
  const queueId = queues[t.queue];
  const rows = await sql`
    insert into tickets (
      queue_id, user_id, assignment_id, status, position, slot_start, slot_end,
      verification_method, confirmation_code, booking_time, service_start_time, completion_time,
      ticket_number, check_in_deadline, payment_status, payment_id, amount_paid, platform_fee,
      org_payout, currency, client_id, client_paid
    ) values (
      ${queueId}, ${users[t.user]}, ${t.assignment ?? null},
      ${t.status}::ticket_status, ${t.position ?? null},
      ${t.slotStart ? iso(t.slotStart) : null}::timestamptz, ${t.slotEnd ? iso(t.slotEnd) : null}::timestamptz,
      ${t.vm ?? 'none'}::verification_method, ${t.code ?? String(1000 + ++ticketSeq)},
      ${iso(t.bookingTime ?? days(-1))}::timestamptz,
      ${t.serviceStart ? iso(t.serviceStart) : null}::timestamptz,
      ${t.completion ? iso(t.completion) : null}::timestamptz,
      ${t.number ?? `T-${1000 + ticketSeq}`}, ${t.deadline ? iso(t.deadline) : null}::timestamptz,
      ${t.paymentStatus ?? 'pending'}, ${t.paymentId ?? null}, ${t.amountPaid ?? null},
      ${t.platformFee ?? null}, ${t.orgPayout ?? null}, ${t.currency ?? null},
      ${t.clientId ?? null}, ${t.clientPaid ?? null}
    ) returning id`;
  return rows[0].id;
}

// ---------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------

async function cleanup() {
  // Deleting the owner accounts cascades to queues -> assignments + tickets.
  // The ticket release trigger would then insert slot_releases that reference
  // an assignment being deleted in the same cascade, so mute it.
  await sql`alter table tickets disable trigger tickets_release_slot`;
  await sql`alter table tickets disable trigger tickets_notify`;

  // Payouts and org-scope assignments do not cascade from the owner account.
  await sql`
    delete from payouts where organization_id in (
      select o.id from organizations o
      join profiles p on p.id = o.owner_id
      where p.email like '%@seed.arrivio.test')`;
  await sql`
    delete from queue_assignments where organization_id in (
      select o.id from organizations o
      join profiles p on p.id = o.owner_id
      where p.email like '%@seed.arrivio.test')`;

  // Monitor accounts are detected by email, not by the seed namespace; find
  // them through the monitors of seed queues before that cascade removes them.
  const monitorIds = await sql`
    select p.id from profiles p
    join queue_monitors qm on qm.email = p.email
    join queues q on q.id = qm.queue_id
    join organizations o on o.id = q.organization_id
    join profiles op on op.id = o.owner_id
    where op.email like '%@seed.arrivio.test'`;
  for (const m of monitorIds) {
    await sql`delete from auth.users where id = ${m.id}`;
  }

  const deleted = await sql`
    delete from auth.users where email like '%@seed.arrivio.test' returning id`;

  await sql`alter table tickets enable trigger tickets_release_slot`;
  await sql`alter table tickets enable trigger tickets_notify`;
  return deleted.length;
}

async function seed() {
  const removed = await cleanup();
  console.log(`Cleaned up ${removed} previous seed users.`);

  console.log('Creating users + auto-provisioned profiles/orgs/subscriptions...');
  for (const u of USERS) await insertUser(u);

  console.log('Enriching organizations...');
  for (const o of ORGS) await patchOrg(o.key, o);

  console.log('Applying subscriptions...');
  for (const u of USERS) {
    if (u.ownerPlan) await setSubscription(u.key, 'owner', u.ownerPlan.id, u.ownerPlan.expired);
    if (u.consumerPlan) await setSubscription(u.key, 'consumer', u.consumerPlan.id, u.consumerPlan.expired);
  }

  console.log('Creating queues...');
  for (const q of QUEUES) await insertQueue(q);
  for (const q of QUEUES) await insertServices(q);
  // Activate staffed booking queues (trigger-guarded).
  for (const q of QUEUES) {
    if (q.mode === 'booking' && q.status === 'active') {
      await sql`update queues set status = 'active' where id = ${queues[q.key]}`;
    }
  }

  console.log('Creating walk-in tickets...');
  // health-walkin: full status spread.
  await insertTicket({ queue: 'health-walkin', user: 'customer-alice', status: 'waiting', position: 1 });
  await insertTicket({ queue: 'health-walkin', user: 'customer-bob', status: 'waiting', position: 2 });
  await insertTicket({ queue: 'health-walkin', user: 'customer-carol', status: 'called', position: 3 });
  await insertTicket({ queue: 'health-walkin', user: 'customer-dave', status: 'in_progress', position: 4 });
  await insertTicket({ queue: 'health-walkin', user: 'customer-erin', status: 'completed', position: 5,
    bookingTime: days(-3), serviceStart: days(-3), completion: days(-3) });
  await insertTicket({ queue: 'health-walkin', user: 'owner-consult', status: 'cancelled', position: 6,
    bookingTime: days(-4) });
  await insertTicket({ queue: 'health-walkin', user: 'op-north', status: 'no_show', position: 7,
    bookingTime: days(-5) });
  // other walk-in queues: a couple each.
  await insertTicket({ queue: 'gov-walkin', user: 'customer-alice', status: 'waiting', position: 1, vm: 'otp' });
  await insertTicket({ queue: 'retail-walkin', user: 'customer-bob', status: 'waiting', position: 1 });
  await insertTicket({ queue: 'retail-walkin', user: 'customer-carol', status: 'completed', position: 2,
    bookingTime: days(-2), completion: days(-2) });
  await insertTicket({ queue: 'comm-walkin', user: 'customer-erin', status: 'waiting', position: 1, vm: 'geolocation' });
  await insertTicket({ queue: 'support-walkin', user: 'customer-dave', status: 'completed', position: 1,
    bookingTime: days(-40), completion: days(-40) });
  await insertTicket({ queue: 'other-walkin', user: 'customer-alice', status: 'waiting', position: 1 });
  await insertTicket({ queue: 'popup-walkin', user: 'customer-bob', status: 'waiting', position: 1, vm: 'qr' });

  console.log('Creating booking tickets (far-future + outdated)...');
  const far1 = { slotStart: Date.parse('2027-01-20T10:00:00Z'), slotEnd: Date.parse('2027-01-20T10:15:00Z') };
  const far2 = { slotStart: Date.parse('2027-03-10T19:00:00Z'), slotEnd: Date.parse('2027-03-10T21:00:00Z') };
  const far3 = { slotStart: Date.parse('2027-02-15T11:00:00Z'), slotEnd: Date.parse('2027-02-15T11:30:00Z') };
  const far4 = { slotStart: Date.parse('2027-08-05T18:00:00Z'), slotEnd: Date.parse('2027-08-05T19:00:00Z') };
  const far5 = { slotStart: Date.parse('2027-04-02T14:00:00Z'), slotEnd: Date.parse('2027-04-02T14:45:00Z') };
  const far6 = { slotStart: Date.parse('2027-05-01T09:00:00Z'), slotEnd: Date.parse('2027-05-01T09:20:00Z') };

  await insertTicket({ queue: 'health-booking', user: 'customer-bob', status: 'waiting', vm: 'qr',
    assignment: assignments['health-booking/Vaccination Room'], bookingTime: days(-1),
    ...far1, deadline: Date.parse('2027-01-20T09:40:00Z') });
  await insertTicket({ queue: 'food-booking', user: 'customer-alice', status: 'waiting',
    assignment: assignments['food-booking/Dinner Table'], bookingTime: days(-2), ...far2,
    deadline: Date.parse('2027-03-10T18:40:00Z') });
  await insertTicket({ queue: 'fin-booking', user: 'customer-carol', status: 'waiting', vm: 'qr',
    assignment: assignments['fin-booking/Loan Advisor'], bookingTime: days(-3), ...far3,
    paymentStatus: 'paid', paymentId: 'seed-pay-fin-1', amountPaid: 5000, platformFee: 130, orgPayout: 4870,
    currency: 'AMD', deadline: Date.parse('2027-02-15T10:40:00Z') });
  await insertTicket({ queue: 'sports-booking', user: 'customer-dave', status: 'waiting', vm: 'qr',
    assignment: assignments['sports-booking/Personal Training'], bookingTime: days(-1), ...far4,
    deadline: Date.parse('2027-08-05T17:40:00Z') });
  await insertTicket({ queue: 'biz-booking', user: 'owner-consult', status: 'waiting', vm: 'qr',
    assignment: assignments['biz-booking/Strategy Session'], bookingTime: days(-1), ...far5,
    deadline: Date.parse('2027-04-02T13:40:00Z') });
  await insertTicket({ queue: 'popup-booking', user: 'customer-erin', status: 'waiting', vm: 'qr',
    assignment: assignments['popup-booking/Rapid Test'], bookingTime: days(-1), ...far6,
    deadline: Date.parse('2027-05-01T08:40:00Z') });

  // Outdated / historical booking tickets.
  await insertTicket({ queue: 'health-booking', user: 'customer-alice', status: 'completed',
    assignment: assignments['health-booking/Consultation Room'], bookingTime: days(-80),
    slotStart: days(-75), slotEnd: days(-75) + minutes(15), serviceStart: days(-75), completion: days(-75) });
  await insertTicket({ queue: 'health-booking', user: 'customer-dave', status: 'cancelled',
    assignment: assignments['health-booking/Vaccination Room'], bookingTime: days(-90),
    slotStart: days(-85), slotEnd: days(-85) + minutes(15) });
  await insertTicket({ queue: 'health-booking', user: 'customer-erin', status: 'no_show',
    assignment: assignments['health-booking/Vaccination Room'], bookingTime: days(-70),
    slotStart: days(-65), slotEnd: days(-65) + minutes(15) });
  await insertTicket({ queue: 'fin-booking', user: 'customer-bob', status: 'completed',
    assignment: assignments['fin-booking/Account Opening'], bookingTime: days(-60),
    slotStart: days(-55), slotEnd: days(-55) + minutes(30), serviceStart: days(-55), completion: days(-55),
    paymentStatus: 'paid', amountPaid: 5000, platformFee: 130, orgPayout: 4870, currency: 'AMD' });
  await insertTicket({ queue: 'food-booking', user: 'customer-erin', status: 'completed',
    assignment: assignments['food-booking/Lunch Table'], bookingTime: days(-20),
    slotStart: days(-18), slotEnd: days(-18) + hours(2), completion: days(-18) });

  console.log('Creating freed-slot watches / offers / releases...');
  const watchFuture = await sql`
    insert into slot_watches (queue_id, user_id, assignment_id, range_start, range_end, auto_apply, active,
      armed_at, created_at, updated_at)
    values (${queues['food-booking']}, ${users['customer-alice']}, ${assignments['food-booking/Dinner Table']},
      ${iso(Date.parse('2027-03-01T00:00:00Z'))}::timestamptz, ${iso(Date.parse('2027-04-01T00:00:00Z'))}::timestamptz,
      false, true, ${iso(days(-7))}::timestamptz, ${iso(days(-7))}::timestamptz, now()) returning id`;
  // Watcher created in the past, range in the past, missed.
  await sql`
    insert into slot_watches (queue_id, user_id, assignment_id, range_start, range_end, auto_apply, active,
      armed_at, missed_at, created_at, updated_at)
    values (${queues['food-booking']}, ${users['customer-bob']}, ${assignments['food-booking/Lunch Table']},
      ${iso(days(-30))}::timestamptz, ${iso(days(-10))}::timestamptz, false, false,
      ${iso(days(-40))}::timestamptz, ${iso(days(-9))}::timestamptz, ${iso(days(-40))}::timestamptz, now())`;
  // Fulfilled watcher.
  await sql`
    insert into slot_watches (queue_id, user_id, assignment_id, range_start, range_end, auto_apply, active,
      armed_at, fulfilled_at, created_at, updated_at)
    values (${queues['sports-booking']}, ${users['customer-carol']}, ${assignments['sports-booking/Personal Training']},
      ${iso(days(-25))}::timestamptz, ${iso(days(-5))}::timestamptz, true, false,
      ${iso(days(-25))}::timestamptz, ${iso(days(-6))}::timestamptz, ${iso(days(-25))}::timestamptz, now())`;
  // Auto-apply watcher for the far future.
  await sql`
    insert into slot_watches (queue_id, user_id, assignment_id, range_start, range_end, auto_apply, active,
      armed_at, created_at, updated_at)
    values (${queues['sports-booking']}, ${users['customer-dave']}, ${assignments['sports-booking/Group Class']},
      ${iso(Date.parse('2027-07-01T00:00:00Z'))}::timestamptz, ${iso(Date.parse('2027-09-01T00:00:00Z'))}::timestamptz,
      true, true, ${iso(days(-1))}::timestamptz, ${iso(days(-1))}::timestamptz, now())`;

  await sql`
    insert into slot_offers (queue_id, watch_id, user_id, assignment_id, slot_start, slot_end, status, auto,
      offered_at, expires_at)
    values (${queues['food-booking']}, ${watchFuture[0].id}, ${users['customer-alice']},
      ${assignments['food-booking/Dinner Table']}, ${iso(Date.parse('2027-03-15T19:00:00Z'))}::timestamptz,
      ${iso(Date.parse('2027-03-15T21:00:00Z'))}::timestamptz, 'pending', false,
      ${iso(Date.now() + hours(-1))}::timestamptz, ${iso(Date.now() + hours(1))}::timestamptz)`;
  await sql`
    insert into slot_offers (queue_id, watch_id, user_id, assignment_id, slot_start, slot_end, status, auto,
      offered_at, expires_at, resolved_at)
    values (${queues['food-booking']}, ${watchFuture[0].id}, ${users['customer-bob']},
      ${assignments['food-booking/Lunch Table']}, ${iso(days(-12))}::timestamptz,
      ${iso(days(-12) + hours(2))}::timestamptz, 'claimed', true,
      ${iso(days(-13))}::timestamptz, ${iso(days(-12) + minutes(30))}::timestamptz, ${iso(days(-12))}::timestamptz)`;
  await sql`
    insert into slot_offers (queue_id, watch_id, user_id, assignment_id, slot_start, slot_end, status, auto,
      offered_at, expires_at, resolved_at)
    values (${queues['sports-booking']}, ${watchFuture[0].id}, ${users['customer-erin']},
      ${assignments['sports-booking/Group Class']}, ${iso(days(-8))}::timestamptz,
      ${iso(days(-8) + hours(1))}::timestamptz, 'expired', false,
      ${iso(days(-8))}::timestamptz, ${iso(days(-8) + minutes(60))}::timestamptz, ${iso(days(-8))}::timestamptz)`;

  await sql`
    insert into slot_releases (queue_id, assignment_id, slot_start)
    values (${queues['food-booking']}, ${assignments['food-booking/Dinner Table']},
      ${iso(Date.parse('2027-03-20T19:00:00Z'))}::timestamptz)`;
  await sql`
    insert into slot_releases (queue_id, assignment_id, slot_start, processed_at)
    values (${queues['health-booking']}, ${assignments['health-booking/Vaccination Room']},
      ${iso(days(-15))}::timestamptz, ${iso(days(-15) + minutes(5))}::timestamptz)`;

  console.log('Creating attendance occurrences + registrations...');
  const occ = {};
  occ.eduPast = await insertOccurrence('edu-attendance', { start: days(-20), end: days(-20) + hours(3), status: 'closed', capacity: 80 });
  occ.eduNext = await insertOccurrence('edu-attendance', { start: days(14), end: days(14) + hours(3), capacity: 80,
    regOpen: days(-7), regClose: days(12) });
  occ.eduFar = await insertOccurrence('edu-attendance', { start: Date.parse('2027-06-01T09:00:00Z'),
    end: Date.parse('2027-06-01T12:00:00Z'), capacity: 120, regOpen: days(1), regClose: days(150) });
  occ.entPast = await insertOccurrence('ent-attendance', { start: days(-10), end: days(-10) + hours(2), status: 'closed', capacity: 200 });
  occ.entNext = await insertOccurrence('ent-attendance', { start: days(21), end: days(21) + hours(2), capacity: 200,
    regOpen: days(-10), regClose: days(20) });
  occ.entCancelled = await insertOccurrence('ent-attendance', { start: days(5), end: days(5) + hours(2), status: 'cancelled', capacity: 100 });
  occ.entFar = await insertOccurrence('ent-attendance', { start: Date.parse('2027-05-20T19:00:00Z'),
    end: Date.parse('2027-05-20T21:30:00Z'), capacity: 250, regOpen: days(1), regClose: days(160) });
  occ.hobbyNext = await insertOccurrence('hobby-attendance', { start: days(7), end: days(7) + hours(3), capacity: 20,
    regOpen: days(-3), regClose: days(6) });

  const reg = {};
  reg.a1 = await insertRegistration(occ.eduNext.id, { user: 'customer-alice', rsvp: 'going', attendance: 'not_checked_in' });
  reg.b1 = await insertRegistration(occ.eduNext.id, { user: 'customer-bob', rsvp: 'maybe', attendance: 'not_checked_in' });
  reg.g1 = await insertRegistration(occ.eduNext.id, { guestName: 'Guest Georgia', guestEmail: 'georgia@example.com', rsvp: 'going', attendance: 'not_checked_in' });
  reg.c1 = await insertRegistration(occ.eduPast.id, { user: 'customer-carol', rsvp: 'going', attendance: 'checked_in', checkedIn: days(-20) + hours(1) });
  reg.d1 = await insertRegistration(occ.eduPast.id, { user: 'customer-dave', rsvp: 'going', attendance: 'no_show' });
  reg.e1 = await insertRegistration(occ.eduPast.id, { user: 'customer-erin', rsvp: 'declined', attendance: 'not_checked_in' });
  reg.f1 = await insertRegistration(occ.entNext.id, { user: 'customer-dave', rsvp: 'going', attendance: 'not_checked_in' });
  reg.h1 = await insertRegistration(occ.entFar.id, { user: 'customer-alice', rsvp: 'going', attendance: 'not_checked_in' });
  reg.i1 = await insertRegistration(occ.hobbyNext.id, { user: 'customer-bob', rsvp: 'waitlisted', attendance: 'not_checked_in' });

  await sql`
    insert into attendance_checkin_events (registration_id, occurrence_id, actor_id, action, method, occurred_at)
    values (${reg.c1}, ${occ.eduPast.id}, ${users['owner-education']}, 'entry', 'qr', ${iso(days(-20) + hours(1))}::timestamptz)`;
  await sql`
    insert into attendance_checkin_events (registration_id, occurrence_id, actor_id, action, method, occurred_at)
    values (${reg.d1}, ${occ.eduPast.id}, ${users['owner-education']}, 'no_show', 'manual', ${iso(days(-20) + hours(3))}::timestamptz)`;

  console.log('Creating monitors, invitations, clients, devices, notifications...');
  // Monitor for health-walkin (email derived from the queue id, password = testpass123).
  const monitorQueue = 'health-walkin';
  const monitorEmail = `qm-${queues[monitorQueue].slice(0, 8)}@arrivio.app`;
  const monitorId = uid();
  await sql`
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      confirmation_token, recovery_token, email_change, raw_app_meta_data, raw_user_meta_data,
      is_sso_user, is_anonymous, created_at, updated_at
    ) values (
      '00000000-0000-0000-0000-000000000000', ${monitorId}, 'authenticated', 'authenticated', ${monitorEmail},
      ${PASSWORD_HASH}, now(), '', '', '',
      ${sql.json({ provider: 'email', providers: ['email'] })},
      ${sql.json({ sub: monitorId, email: monitorEmail, first_name: 'Monitor', last_name: monitorQueue })},
      false, false, now(), now()
    )`;
  await sql`insert into queue_monitors (queue_id, email) values (${queues[monitorQueue]}, ${monitorEmail})`;

  await sql`
    insert into operator_invitations (queue_id, email, invited_by, expires_at)
    values (${queues['gov-walkin']}, 'invitee@seed.arrivio.test', ${users['owner-government']},
      ${iso(days(5))}::timestamptz)`;

  const clientA = await sql`
    insert into clients (owner_id, name, phone, email, note)
    values (${users['owner-consult']}, 'Acme LLC', '+374 91 111111', 'hello@acme.example', 'Retainer client')
    returning id`;
  await sql`
    insert into clients (owner_id, name, phone, email, note)
    values (${users['owner-consult']}, 'Beta Studio', '+374 91 222222', 'hi@beta.example', 'Monthly advisory')`;
  await insertTicket({ queue: 'biz-booking', user: 'customer-alice', status: 'completed',
    assignment: assignments['biz-booking/Strategy Session'], bookingTime: days(-15),
    slotStart: days(-12), slotEnd: days(-12) + minutes(45), completion: days(-12),
    clientId: clientA[0].id, clientPaid: true });

  await sql`
    insert into device_tokens (user_id, token, platform) values
      (${users['customer-alice']}, ${'ExponentPushToken[seed-alice-0001]'}, 'android'),
      (${users['customer-carol']}, ${'ExponentPushToken[seed-carol-0002]'}, 'ios'),
      (${users['owner-consult']}, ${'ExponentPushToken[seed-consult-0003]'}, 'web')`;

  const someTicket = await sql`
    select id from tickets where queue_id = ${queues['health-booking']} and status = 'waiting' limit 1`;
  await sql`
    insert into notifications (user_id, ticket_id, type, status, title, channel, content, dispatched_at, sent_at, dedupe_key)
    values
      (${users['customer-bob']}, ${someTicket[0]?.id ?? null}, 'reminder', 'sent', 'Time to attend', 'push',
       'Your booking is at 10:00', ${iso(days(-1))}::timestamptz, ${iso(days(-1))}::timestamptz, ${'seed-notif-sent'}),
      (${users['customer-alice']}, null, 'slot_offer', 'pending', 'Slot available', 'push',
       'A slot just freed up', null, null, ${'seed-notif-pending'}),
      (${users['customer-erin']}, null, 'reminder', 'failed', 'Time to attend', 'push',
       'Delivery failed', ${iso(days(-2))}::timestamptz, null, ${'seed-notif-failed'})`;
  await sql`update notifications set sent_error = 'DeviceNotRegistered' where dedupe_key = 'seed-notif-failed'`;
  await sql`
    insert into notifications (user_id, type, status, title, channel, content, dedupe_key)
    values (${users['customer-dave']}, 'reminder', 'skipped', 'Time to attend', 'sms',
      'No device token', ${'seed-notif-skipped'})`;

  console.log('Creating analytics snapshots, payment intents, payouts...');
  await sql`
    insert into analytics_snapshots (queue_id, completed_count, avg_wait_seconds, max_wait_seconds, min_wait_seconds, recorded_at)
    values
      (${queues['health-walkin']}, 42, 620, 1800, 120, ${iso(days(-7))}::timestamptz),
      (${queues['health-walkin']}, 55, 580, 1500, 90, ${iso(days(-1))}::timestamptz),
      (${queues['gov-walkin']}, 130, 1400, 3600, 200, ${iso(days(-1))}::timestamptz)`;

  const orderId = await sql`select nextval('ameria_order_id_seq') as n`;
  await sql`
    insert into payment_intents (user_id, queue_id, assignment_id, slot_start, slot_end, platform, amount, currency,
      order_id, payment_id, status)
    values (${users['customer-carol']}, ${queues['fin-booking']}, ${assignments['fin-booking/Loan Advisor']},
      ${iso(Date.parse('2027-02-15T11:00:00Z'))}::timestamptz, ${iso(Date.parse('2027-02-15T11:30:00Z'))}::timestamptz,
      'web', 5000, 'AMD', ${orderId[0].n}, 'seed-ameria-pay-1', 'completed')`;

  const orderId2 = await sql`select nextval('ameria_order_id_seq') as n`;
  await sql`
    insert into payment_intents (user_id, org_id, plan_id, subscription_kind, platform, amount, currency,
      order_id, payment_id, status)
    values (${users['owner-consult']}, ${orgs['business']}, 'premium', 'owner', 'web', 99, 'USD',
      ${orderId2[0].n}, 'seed-ameria-sub-1', 'completed')`;

  const orderId3 = await sql`select nextval('ameria_order_id_seq') as n`;
  await sql`
    insert into payment_intents (user_id, plan_id, subscription_kind, platform, amount, currency,
      order_id, status)
    values (${users['customer-carol']}, 'consumer_premium', 'consumer', 'native', 4.99, 'USD',
      ${orderId3[0].n}, 'pending')`;

  await sql`
    insert into payouts (organization_id, period_start, period_end, total_tickets, total_revenue, total_commission,
      net_payout, status)
    values (${orgs['finance']}, ${iso(days(-30))}::timestamptz, ${iso(days(-1))}::timestamptz,
      12, 60000, 1560, 58440, 'pending')`;

  return { users: Object.keys(users).length, orgs: Object.keys(orgs).length, queues: Object.keys(queues).length };
}

async function insertOccurrence(queueKey, o) {
  const rows = await sql`
    insert into attendance_occurrences (queue_id, starts_at, ends_at, timezone, capacity,
      registration_open_at, registration_close_at, status)
    values (${queues[queueKey]}, ${iso(o.start)}::timestamptz, ${iso(o.end)}::timestamptz, 'Asia/Yerevan',
      ${o.capacity ?? null}, ${o.regOpen ? iso(o.regOpen) : null}::timestamptz,
      ${o.regClose ? iso(o.regClose) : null}::timestamptz, ${o.status ?? 'active'}) returning id`;
  return { id: rows[0].id, ...o };
}

async function insertRegistration(occurrenceId, r) {
  const rows = await sql`
    insert into attendance_registrations (occurrence_id, user_id, guest_name, guest_email, guest_phone,
      rsvp_status, attendance_status, qr_secret_hash, manage_token_hash, recovery_code_hash,
      qr_secret_encrypted, recovery_code_encrypted, checked_in_at)
    values (${occurrenceId}, ${r.user ? users[r.user] : null}, ${r.guestName ?? null}, ${r.guestEmail ?? null},
      ${r.guestPhone ?? null}, ${r.rsvp ?? 'going'}, ${r.attendance ?? 'not_checked_in'},
      ${hex(32)}, ${hex(32)}, ${hex(16)}, ${hex(32)}, ${hex(16)},
      ${r.checkedIn ? iso(r.checkedIn) : null}::timestamptz) returning id`;
  return rows[0].id;
}

// ---------------------------------------------------------------------------

try {
  const summary = await seed();
  console.log('\nSeed complete:');
  console.log(`  users: ${summary.users} (password: ${PASSWORD})`);
  console.log(`  orgs:  ${summary.orgs}`);
  console.log(`  queues:${summary.queues}`);
  console.log(`\nAll accounts are <key>@seed.arrivio.test, e.g. owner-healthcare@seed.arrivio.test, admin@seed.arrivio.test.`);
} catch (err) {
  console.error('\nSeed failed:', err);
  process.exitCode = 1;
} finally {
  await sql.end();
}
