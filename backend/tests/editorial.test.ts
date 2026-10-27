import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from '../src/db';
import { config } from '../src/config';
import * as ai from '../src/lib/ai';
import {
  populationQuota,
  editorialEstimate,
  editorialCalendar,
  type EditorialFacts,
} from '../src/shared/editorial';
import {
  candidateRejection,
  identityMarkers,
  parseEventPage,
  validateEditorial,
} from '../src/lib/editorial-content';
import { publicAddress, robotsAllows } from '../src/lib/editorial-fetch';
import {
  addEditorialProvider,
  editorialSettings,
  runEditorialImport,
  refreshEditorialPublication,
} from '../src/lib/editorial-import';
import { getApp, closeApp, createUser, auth } from './helpers';

const future = () => new Date(Date.now() + 10 * 86400_000).toISOString().slice(0, 10);
const facts = (): EditorialFacts => ({
  title: 'Orbit Science Forum',
  description: 'A forum about astronomy with research talks.',
  country: 'ZX',
  start: future(),
  officialUrl: 'https://example.org/forum',
  sourceUrl: 'https://listing.example/forum',
  sourceId: 'orbit',
});
const generated = {
  category: 'conference',
  topic: 'astronomy',
  translations: {
    en: {
      title: 'Orbit Science Forum',
      sentences: ['A forum brings astronomy researchers together.'],
      audience: 'Astronomy researchers',
    },
    hy: {
      title: 'Orbit Science Forum',
      sentences: ['Աստղագիտության հետազոտողները կհանդիպեն համաժողովում։'],
    },
  },
};
const output = () => ({
  json: generated,
  text: JSON.stringify(generated),
  provider: 'groq',
  model: 'test',
  usage: { total_tokens: 100 },
});

describe('editorial contracts', () => {
  it('bounds logarithmic quotas and estimates only enabled remaining quotas', () => {
    expect([0, 99999, 100000, 1e6, 1e7, 5e7, 1e8, 1e9].map(populationQuota)).toEqual([
      1, 1, 1, 7, 13, 18, 20, 20,
    ]);
    expect(
      editorialEstimate(
        [
          { quota: 20, published_count: 3, enabled: true },
          { quota: 1, published_count: 2, enabled: true },
          { quota: 20, published_count: 0, enabled: false },
        ],
        3,
      ),
    ).toEqual({ remaining: 17, days: 6 });
    expect(editorialEstimate([], 2)).toEqual({ remaining: 0, days: 0 });
  });
  it('recognizes tracking links, cross-source facts, annual editions and reschedules', () => {
    const f = facts();
    const markers = identityMarkers(f);
    expect(identityMarkers({ ...f, sourceUrl: f.sourceUrl + '?utm_source=x#foo' })).toEqual(
      markers,
    );
    expect(
      identityMarkers({ ...f, sourceUrl: 'https://other.example/event', sourceId: 'other' }).some(
        (m) => markers.includes(m),
      ),
    ).toBe(true);
    expect(
      identityMarkers({ ...f, start: f.start.slice(0, 4) + '-12-30' }).some((m) =>
        markers.includes(m),
      ),
    ).toBe(true);
    const next = String(Number(f.start.slice(0, 4)) + 1) + f.start.slice(4);
    expect(identityMarkers({ ...f, start: next }).some((m) => markers.includes(m))).toBe(false);
  });
  it('rejects hard exclusions before generation, allows country-only/date-only records', () => {
    const f = facts();
    expect(candidateRejection(f)).toBeNull();
    expect(candidateRejection({ ...f, cancelled: true })).toBe('cancelled');
    expect(candidateRejection({ ...f, start: '2039-01-01' })).toBe('outside_window');
    expect(candidateRejection({ ...f, start: '2020-01-01' })).toBe('past');
    expect(candidateRejection({ ...f, start: '2026-12-01T19:00:00' })).toBe('missing_date');
  });
  it('extracts facts without images, prices or coordinates; global sources cannot guess a country', () => {
    const raw = {
      '@type': 'Event',
      name: 'Forum',
      description: 'Science',
      startDate: future(),
      url: '/forum',
      location: { '@type': 'Place', address: { addressCountry: 'US' } },
      offers: { price: 10 },
      image: 'https://img.example/x.jpg',
      geo: { latitude: 30 },
    };
    const html = `<script type="application/ld+json">${JSON.stringify({ '@graph': [raw] })}</script>`;
    const result = parseEventPage(html, 'https://example.org/list', 'US');
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).not.toHaveProperty('image');
    expect(result.events[0]).not.toHaveProperty('price');
    expect(result.events[0]).not.toHaveProperty('latitude');
    expect(parseEventPage(html, 'https://example.org/list', 'AM').events).toEqual([]);
    const missing = html.replace('"addressCountry":"US"', '"addressLocality":"Somewhere"');
    expect(parseEventPage(missing, 'https://example.org/list', 'US').events).toEqual([]);
    expect(parseEventPage(missing, 'https://example.org/list', 'US', true).events).toHaveLength(1);
  });
  it('rejects oversized descriptions, missing translations, price/registration copy and unknown importance', () => {
    expect(validateEditorial(generated, ['en', 'hy']).translations.hy).toBeDefined();
    const bad = (text: unknown) => ({ ...generated, translations: { en: text } });
    expect(() => validateEditorial(generated, ['en', 'es'])).toThrow();
    expect(() =>
      validateEditorial(bad({ title: 'Forum', sentences: ['One. Two.', 'Three.', 'Four.'] }), [
        'en',
      ]),
    ).toThrow();
    expect(() =>
      validateEditorial(bad({ title: 'Forum', sentences: ['Tickets are free.'] }), ['en']),
    ).toThrow();
    expect(() =>
      validateEditorial(bad({ title: 'Forum', sentences: ['Бесплатный вход.'] }), ['en']),
    ).toThrow();
    expect(() =>
      validateEditorial(
        bad({ title: 'Forum', sentences: ['पहला वाक्य। दूसरा वाक्य। तीसरा वाक्य। चौथा वाक्य।'] }),
        ['en'],
      ),
    ).toThrow();
    expect(() =>
      validateEditorial(bad({ title: 'Forum', sentences: ['A forum.'], importance: 'huge' }), [
        'en',
      ]),
    ).toThrow();
  });
  it('blocks private source addresses and obeys the most specific robots group', () => {
    for (const ip of [
      '127.0.0.1',
      '10.0.0.1',
      '169.254.169.254',
      '::1',
      '::ffff:127.0.0.1',
      'fc00::1',
      '192.168.1.1',
      '100.64.1.1',
    ])
      expect(publicAddress(ip)).toBe(false);
    expect(publicAddress('8.8.8.8')).toBe(true);
    const robots =
      'User-agent: *\nDisallow: /\nUser-agent: attnd.io-EditorialBot\nDisallow: /private\nAllow: /private/public';
    expect(robotsAllows(robots, 'https://example.org/event')).toBe(true);
    expect(robotsAllows(robots, 'https://example.org/private/event')).toBe(false);
    expect(robotsAllows(robots, 'https://example.org/private/public')).toBe(true);
  });
});

describe('editorial publication and admin boundary', () => {
  let token = '';
  let adminId = '';
  let plainId = '';
  let plainToken = '';
  beforeAll(async () => {
    const admin = await createUser(`editorial-${Date.now()}@test.local`);
    adminId = admin.id;
    token = admin.token;
    await sql`update profiles set is_admin=true where id=${adminId}`;
    const plain = await createUser(`editorial-plain-${Date.now()}@test.local`);
    plainId = plain.id;
    plainToken = plain.token;
    await sql`insert into editorial_countries(code,name,population,population_year,quota,locales) values('ZX','Test only',1000,2024,20,array['en','hy']) on conflict do nothing`;
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    await sql`delete from editorial_runs where scope=${config.jobScope}`;
    await sql`delete from editorial_events where scope=${config.jobScope}`;
    await sql`delete from editorial_providers where scope=${config.jobScope}`;
    await sql`delete from editorial_sources where scope=${config.jobScope}`;
    await sql`delete from editorial_settings where scope=${config.jobScope}`;
    await editorialSettings();
    await addEditorialProvider({ provider: 'groq', model: 'test', key: 'test-secret-do-not-leak' });
    await sql`update editorial_settings set enabled=true where scope=${config.jobScope}`;
    vi.spyOn(ai, 'chatWithProvider').mockImplementation(async (_provider, request) =>
      request.messages[0].content.includes('strict factual editor')
        ? { ...output(), json: { approved: true, issues: [] } }
        : output(),
    );
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await sql`delete from editorial_runs where scope=${config.jobScope}`;
    await sql`delete from editorial_events where scope=${config.jobScope}`;
    await sql`delete from editorial_providers where scope=${config.jobScope}`;
    await sql`delete from editorial_sources where scope=${config.jobScope}`;
    await sql`delete from editorial_settings where scope=${config.jobScope}`;
    await sql`delete from editorial_countries where code='ZX'`;
    await sql`delete from auth.users where id in (${adminId},${plainId})`;
    await closeApp();
    await sql.end();
  });
  it('publishes one country-only event with warnings and true publication time; repeat runs never regenerate it', async () => {
    const start = Date.now();
    const result = await runEditorialImport({ country: 'ZX', facts: facts() });
    expect(result.status).toBe('published');
    const [event] = await sql`select * from editorial_events where id=${result.eventId!}`;
    expect(event.warnings).toEqual(['country_only', 'time_unknown']);
    expect(new Date(event.published_at).getTime()).toBeGreaterThanOrEqual(start);
    expect(event.facts.description).toBe('');
    expect(event.facts).not.toHaveProperty('latitude');
    expect(
      (
        await runEditorialImport({
          country: 'ZX',
          facts: { ...facts(), sourceUrl: 'https://other.example/forum', sourceId: 'other' },
        })
      ).status,
    ).toBe('skipped');
    expect(ai.chatWithProvider).toHaveBeenCalledTimes(2);
    await sql`update editorial_events set status='disabled' where id=${result.eventId!}`;
    expect((await runEditorialImport({ country: 'ZX', facts: facts() })).status).toBe('skipped');
    expect(ai.chatWithProvider).toHaveBeenCalledTimes(2);
  });
  it('previews one event, is idempotent, and applies eligibility before calling AI', async () => {
    expect(
      (
        await runEditorialImport({
          preview: true,
          country: 'ZX',
          facts: { ...facts(), cancelled: true },
        })
      ).status,
    ).toBe('skipped');
    expect(ai.chatWithProvider).not.toHaveBeenCalled();
    const r = await runEditorialImport({ preview: true, country: 'ZX', facts: facts() });
    expect(r.status).toBe('draft');
    expect(
      (await sql`select published_at from editorial_events where id=${r.eventId!}`)[0].published_at,
    ).toBeNull();
  });
  it('serializes concurrent workers, respects the daily limit and rereads the master switch', async () => {
    await sql`update editorial_settings set daily_limit=1 where scope=${config.jobScope}`;
    const results = await Promise.all([
      runEditorialImport({ country: 'ZX', facts: facts() }),
      runEditorialImport({ country: 'ZX', facts: facts() }),
    ]);
    expect(results.filter((r) => r.status === 'published')).toHaveLength(1);
    expect(
      (
        await runEditorialImport({
          country: 'ZX',
          facts: { ...facts(), sourceUrl: 'https://new.example/test' },
        })
      ).reason,
    ).toBe('daily_limit');
    await sql`delete from editorial_events where scope=${config.jobScope}`;
    vi.mocked(ai.chatWithProvider).mockImplementationOnce(async () => {
      await sql`update editorial_settings set enabled=false where scope=${config.jobScope}`;
      return output();
    });
    expect((await runEditorialImport({ country: 'ZX', facts: facts() })).status).toBe('draft');
  });
  it('masks keys, enforces admin auth and saves an adjustable daily limit', async () => {
    const app = await getApp();
    expect((await app.inject({ method: 'GET', url: '/api/admin/editorial' })).statusCode).toBe(401);
    expect(
      (await app.inject({ method: 'GET', url: '/api/admin/editorial', headers: auth(plainToken) }))
        .statusCode,
    ).toBe(403);
    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/editorial',
      headers: auth(token),
    });
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain('test-secret');
    expect(response.body).not.toContain('encrypted_key');
    const save = await app.inject({
      method: 'PATCH',
      url: '/api/admin/editorial/settings',
      headers: auth(token),
      payload: { daily_limit: 8 },
    });
    expect(save.statusCode).toBe(200);
    expect(save.json().daily_limit).toBe(8);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: '/api/admin/editorial/settings',
          headers: auth(token),
          payload: { daily_limit: 0 },
        })
      ).statusCode,
    ).toBe(400);
  });
  it('never publishes unsupported model claims even when structure is valid', async () => {
    vi.mocked(ai.chatWithProvider).mockImplementation(async (_provider, request) =>
      request.messages[0].content.includes('strict factual editor')
        ? { ...output(), json: { approved: false, issues: ['Invented event program'] } }
        : output(),
    );
    expect((await runEditorialImport({ country: 'ZX', facts: facts() })).status).toBe('failed');
    expect(await sql`select id from editorial_events where scope=${config.jobScope}`).toHaveLength(
      0,
    );
  });
  it('honors a lower daily limit changed during generation and keeps the completed text as a draft', async () => {
    await runEditorialImport({ country: 'ZX', facts: facts() });
    vi.mocked(ai.chatWithProvider).mockImplementationOnce(async () => {
      await sql`update editorial_settings set daily_limit=1 where scope=${config.jobScope}`;
      return output();
    });
    const next = {
      ...facts(),
      title: 'Another Science Forum',
      sourceId: 'different',
      sourceUrl: 'https://other.example/new',
      officialUrl: 'https://official.example/new',
    };
    expect((await runEditorialImport({ country: 'ZX', facts: next })).status).toBe('draft');
    expect(
      await sql`select id from editorial_events where scope=${config.jobScope} and status='published'`,
    ).toHaveLength(1);
  });
  it('keeps separate dates with different source identities even when the event title is repeated', async () => {
    await runEditorialImport({ country: 'ZX', facts: facts() });
    const next = {
      ...facts(),
      start: new Date(Date.now() + 15 * 86400_000).toISOString().slice(0, 10),
      sourceId: 'new-date',
      sourceUrl: 'https://other.example/new-date',
      officialUrl: 'https://official.example/new-date',
    };
    expect((await runEditorialImport({ country: 'ZX', facts: next })).status).toBe('published');
  });
  it('refreshes a moved source date without overwriting the editorial text, then hides a confirmed cancellation', async () => {
    const result = await runEditorialImport({ country: 'ZX', facts: facts() });
    const later = new Date(Date.now() + 20 * 86400_000).toISOString().slice(0, 10);
    const html = (cancelled = false) =>
      `<script type="application/ld+json">${JSON.stringify({ '@type': 'Event', name: facts().title, description: 'Research talks', startDate: later, eventStatus: cancelled ? 'https://schema.org/EventCancelled' : 'https://schema.org/EventScheduled', url: facts().officialUrl })}</script>`;
    await sql`update editorial_event_sources set checked_at=now()-interval '2 days' where event_id=${result.eventId!}`;
    await refreshEditorialPublication(async (url) => (url.endsWith('/robots.txt') ? '' : html()));
    const [moved] =
      await sql`select facts,translations,warnings from editorial_events where id=${result.eventId!}`;
    expect(moved.facts.start).toBe(later);
    expect(moved.translations.en.sentences).toEqual(generated.translations.en.sentences);
    expect(moved.warnings).toContain('source_changed');
    await sql`update editorial_event_sources set checked_at=now()-interval '2 days' where event_id=${result.eventId!}`;
    await refreshEditorialPublication(async (url) =>
      url.endsWith('/robots.txt') ? '' : html(true),
    );
    expect(
      (await sql`select status from editorial_events where id=${result.eventId!}`)[0].status,
    ).toBe('disabled');
  });
  it('public SQL roles see only published safe columns and cannot write or read credentials', async () => {
    const result = await runEditorialImport({ country: 'ZX', facts: facts() });
    await sql.begin(async (tx) => {
      await tx`set local role anon`;
      expect(
        await tx`select id,facts from editorial_events where id=${result.eventId!}`,
      ).toHaveLength(1);
    });
    await sql`update editorial_events set status='disabled' where id=${result.eventId!}`;
    await sql.begin(async (tx) => {
      await tx`set local role anon`;
      expect(await tx`select id from editorial_events where id=${result.eventId!}`).toHaveLength(0);
    });
    await expect(
      sql.begin(async (tx) => {
        await tx`set local role anon`;
        await tx`select encrypted_key from editorial_providers`;
      }),
    ).rejects.toThrow();
    await expect(
      sql.begin(async (tx) => {
        await tx`set local role authenticated`;
        await tx`update editorial_events set status='published' where id=${result.eventId!}`;
      }),
    ).rejects.toThrow();
  });
});
