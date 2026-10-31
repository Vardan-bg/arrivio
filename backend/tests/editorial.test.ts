import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from '../src/db';
import { config } from '../src/config';
import * as ai from '../src/lib/ai';
import * as discovery from '../src/lib/editorial-discovery';
import * as editorial from '../src/lib/editorial-import';
import {
  populationQuota,
  halfYearEnd,
  editorialAttemptEstimate,
  editorialEstimate,
  type EditorialFacts,
} from '../src/shared/editorial';
import {
  candidateRejection,
  sameEditorialEdition,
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
  findEditorialDuplicate,
  generateEditorial,
  localizeEditorialFields,
  currentEditorialCycle,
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
      sentences: ['I am curious about this forum for astronomy researchers.'],
      audience: 'I would recommend it to astronomy researchers.',
      why: 'I find this focus on astronomy intriguing.',
    },
    hy: {
      title: 'Orbit Science Forum',
      sentences: ['Աստղագիտության հետազոտողները կհանդիպեն համաժողովում։'],
      audience: 'Աստղագիտությամբ հետաքրքրվող ընթերցողներ',
      why: 'Ինձ հետաքրքիր է այս թեման։',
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
  it('stores a reusable event index instead of an individual event detail page', () => {
    expect(
      discovery.stableEditorialSourceUrl(
        'https://www.london.gov.uk/events/london-new-years-eve-2026',
      ),
    ).toBe('https://www.london.gov.uk/events');
    expect(discovery.stableEditorialSourceUrl('https://example.org/whats-on/one-festival')).toBe(
      'https://example.org/whats-on',
    );
    expect(discovery.stableEditorialSourceUrl('https://www.eventbrite.com/d/usa/events')).toBe(
      'https://www.eventbrite.com/d/usa/events',
    );
    expect(discovery.stableEditorialSourceUrl('https://example.org/')).toBe(
      'https://example.org/',
    );
  });
  it('keeps a named edition across a cross-year reschedule without merging the next edition', () => {
    const previous = { ...facts(), title: '2026 Global Science Forum', start: '2026-12-30' };
    const moved = { ...previous, start: '2027-01-07' };
    expect(sameEditorialEdition(previous, moved)).toBe(true);
    expect(
      identityMarkers(moved).some((marker) => identityMarkers(previous).includes(marker)),
    ).toBe(true);
    expect(sameEditorialEdition(previous, { ...moved, title: '2027 Global Science Forum' })).toBe(
      false,
    );
  });
  it('rejects a timed end before the start, including differing timezone offsets', () => {
    const f = { ...facts(), start: '2027-02-10T12:00:00Z', end: '2027-02-10T09:00:00Z' };
    expect(candidateRejection(f, new Date('2027-01-01'))).toBe('invalid_end_date');
    expect(
      candidateRejection({ ...f, end: '2027-02-10T13:00:00+02:00' }, new Date('2027-01-01')),
    ).toBe('invalid_end_date');
    expect(
      candidateRejection({ ...f, end: '2027-02-10T15:00:00+02:00' }, new Date('2027-01-01')),
    ).toBeNull();
  });
  it('bounds logarithmic quotas and estimates only enabled remaining quotas', () => {
    expect([0, 99999, 100000, 1e6, 1e7, 5e7, 1e8, 1e9].map(populationQuota)).toEqual([
      1, 1, 2, 8, 14, 18, 20, 20,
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
  it('uses clamped six-month windows and automatically recommends a feasible attempt pace', () => {
    expect(halfYearEnd('2026-08-31')).toBe('2027-02-28');
    const pace = editorialAttemptEstimate(
      [{ quota: 20, published_count: 2, enabled: true }],
      2,
      '2027-01-11',
      true,
      '2027-01-01',
    );
    expect(pace.effective).toBe(2);
    expect(
      editorialAttemptEstimate(
        [{ quota: 20, published_count: 0, enabled: true }],
        2,
        '2027-01-03',
        true,
        '2027-01-01',
      ).effective,
    ).toBe(10);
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
  it('groups edition subtitles across sources but preserves different years and races in a season', () => {
    const tour = { ...facts(), title: '2027 Tour de France', start: '2027-07-02' };
    expect(
      sameEditorialEdition(tour, {
        ...tour,
        title: 'Tour de France 2027 – Grand Départ',
        start: '2027-07-03',
        country: 'FR',
      }),
    ).toBe(true);
    expect(sameEditorialEdition(tour, { ...tour, title: '2027 Tour de France, Stage 1' })).toBe(
      true,
    );
    expect(
      sameEditorialEdition(tour, { ...tour, title: '2028 Tour de France', start: '2028-07-02' }),
    ).toBe(false);
    expect(sameEditorialEdition(tour, { ...tour, title: '2027 Giro d’Italia' })).toBe(false);
    expect(candidateRejection({ ...facts(), title: '2027 Tour de France, Stage 1' })).toBe(
      'event_component',
    );
    expect(candidateRejection({ ...facts(), title: 'Opening session', isComponent: true })).toBe(
      'event_component',
    );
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
    const child = parseEventPage(
      `<script type="application/ld+json">${JSON.stringify({ ...raw, superEvent: { ...raw, name: 'Parent forum' } })}</script>`,
      'https://example.org/list',
      'US',
    );
    expect(child.events).toHaveLength(1);
    expect(candidateRejection(child.events[0])).toBe('event_component');
  });
  it('localizes source address and city without overwriting existing translations', async () => {
    const generatedCopy = {
      category: 'conference',
      topic: 'astronomy',
      translations: {
        en: { title: 'Orbit Science Forum', sentences: ['I am curious about this forum.'] },
        hi: {
          title: 'Orbit Science Forum',
          sentences: ['मैं इस मंच पर गौर कर रहा हूँ।'],
          city: 'पहले से',
        },
      },
    };
    const translate = vi.fn(async (texts: string[], _from: string, to: string) => ({
      values: texts.map((value) => `${to}:${value}`),
      provider: 'google' as const,
      model: 'translate-api',
    }));
    await localizeEditorialFields(
      {
        ...facts(),
        address: '38/5 Sarjapur Rd',
        city: 'Bengaluru',
        sourceLanguage: 'en',
      },
      generatedCopy,
      translate,
    );
    expect(generatedCopy.translations.en).toMatchObject({
      title: 'Orbit Science Forum',
      address: '38/5 Sarjapur Rd',
      city: 'Bengaluru',
    });
    expect(generatedCopy.translations.hi).toMatchObject({
      title: 'hi:Orbit Science Forum',
      address: 'hi:38/5 Sarjapur Rd',
      city: 'पहले से',
    });
    expect(translate).toHaveBeenCalledWith(
      ['Orbit Science Forum', '38/5 Sarjapur Rd'],
      'en',
      'hi',
    );
  });
  it('validates description shape and allows price/admission prose without creating internal pricing fields', () => {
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
    ).not.toThrow();
    expect(() =>
      validateEditorial(bad({ title: 'Forum', sentences: ['Бесплатный вход.'] }), ['en']),
    ).not.toThrow();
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
    const localized = validateEditorial(
      {
        ...generated,
        translations: {
          hi: { title: 'मंच', sentences: ['मैं इस मंच पर गौर कर रहा हूँ।.', 'मुझे यह रोचक लगता है।.'] },
        },
      },
      ['hi'],
    );
    expect(localized.translations.hi.sentences).toEqual([
      'मैं इस मंच पर गौर कर रहा हूँ।',
      'मुझे यह रोचक लगता है।',
    ]);
    const located = validateEditorial(
      {
        ...generated,
        translations: {
          hi: {
            title: 'मंच',
            sentences: ['मैं इस मंच पर गौर कर रहा हूँ।'],
            address: '38/5 सरजापुर रोड',
            city: 'बेंगलुरु',
          },
        },
      },
      ['hi'],
    );
    expect(located.translations.hi).toMatchObject({
      address: '38/5 सरजापुर रोड',
      city: 'बेंगलुरु',
    });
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
  async function clearPublications() {
    const removed =
      await sql`delete from editorial_events where scope=${config.jobScope} returning id`;
    if (removed.length)
      await sql`delete from discovery_changes where kind='system' and entity_id in ${sql(removed.map((row) => row.id))}`;
  }
  beforeAll(async () => {
    await sql`delete from editorial_country_attempts where country_code='ZX'`;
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
    await clearPublications();
    await sql`delete from editorial_providers where scope=${config.jobScope}`;
    await sql`delete from editorial_sources where scope=${config.jobScope}`;
    await sql`delete from editorial_decisions where scope=${config.jobScope}`;
    await sql`delete from editorial_country_attempts where scope=${config.jobScope}`;
    await sql`delete from editorial_cycles where scope=${config.jobScope}`;
    await sql`delete from editorial_settings where scope=${config.jobScope}`;
    await editorialSettings();
    await sql`update editorial_countries set quota=20,enabled=true,locales=array['en','hy'] where code='ZX'`;
    await addEditorialProvider({ provider: 'groq', model: 'test', key: 'test-secret-do-not-leak' });
    await sql`update editorial_settings set enabled=true,attempts_per_day=100,auto_pace=false where scope=${config.jobScope}`;
    vi.spyOn(ai, 'chatWithProvider').mockImplementation(async (_provider, request) =>
      request.messages[0].content.includes('strict factual editor')
        ? { ...output(), json: { approved: true, issues: [] } }
        : output(),
    );
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await sql`delete from editorial_runs where scope=${config.jobScope}`;
    await clearPublications();
    await sql`delete from editorial_providers where scope=${config.jobScope}`;
    await sql`delete from editorial_sources where scope=${config.jobScope}`;
    await sql`delete from editorial_decisions where scope=${config.jobScope}`;
    await sql`delete from editorial_country_attempts where scope=${config.jobScope}`;
    await sql`delete from editorial_cycles where scope=${config.jobScope}`;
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
    expect(event.usage.timings).toMatchObject({
      search_ms: 0,
      search_shared: false,
      generation_ms: expect.any(Number),
    });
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
  it('lets an admin publish a past draft with an outdated marker', async () => {
    const result = await runEditorialImport({ preview: true, country: 'ZX', facts: facts() });
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    await sql`update editorial_events set facts = facts || ${sql.json({ start: yesterday, end: yesterday })} where id=${result.eventId!}`;
    const response = await (
      await getApp()
    ).inject({
      method: 'PATCH',
      url: `/api/admin/editorial/events/${result.eventId!}`,
      headers: auth(token),
      payload: { status: 'published' },
    });
    expect(response.statusCode, response.body).toBe(200);
    const [event] =
      await sql`select status,published_at,warnings from editorial_events where id=${result.eventId!}`;
    expect(event.status).toBe('published');
    expect(event.published_at).not.toBeNull();
    expect(event.warnings).toContain('outdated');
  });
  it('writes an event with an empty source description and exposes its timing only to admins', async () => {
    const result = await runEditorialImport({
      country: 'ZX',
      facts: { ...facts(), description: '' },
    });
    expect(result.status).toBe('published');
    const [event] =
      await sql`select warnings,usage from editorial_events where id=${result.eventId!}`;
    expect(event.warnings).toContain('sparse_facts');
    expect(event.usage.timings.generation_ms).toBeGreaterThanOrEqual(0);
    const response = await (
      await getApp()
    ).inject({ method: 'GET', url: '/api/admin/editorial/events', headers: auth(token) });
    expect(response.json().events[0].processing_timings).toEqual(event.usage.timings);
  });
  it('advances to the following non-overlapping six-month window', async () => {
    const first = await currentEditorialCycle('2026-01-31');
    expect(first.ends_on).toBe('2026-07-31');
    const next = await currentEditorialCycle(first.ends_on);
    expect(next.id).not.toBe(first.id);
    expect(next.starts_on).toBe(first.ends_on);
    expect(next.ends_on).toBe('2027-01-31');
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
  it('repairs sparse-source expansion and uses a different configured model for factual review', async () => {
    vi.mocked(ai.chatWithProvider).mockResolvedValueOnce({
      ...output(),
      json: {
        ...generated,
        translations: {
          en: {
            ...generated.translations.en,
            sentences: ['I am curious about this forum.', 'I expect a varied program.'],
            highlights: 'Historic places',
          },
        },
      },
    });
    const provider = {
      id: 'groq',
      label: 'Test',
      baseUrl: 'https://example.org',
      apiKey: 'test',
      model: 'writer',
    };
    const outcome = await generateEditorial(
      { ...facts(), sourceUrl: 'https://www.wikidata.org/wiki/Q123' },
      ['en'],
      [provider, { ...provider, model: 'reviewer' }],
    );
    expect(outcome.generated.translations.en.sentences).toHaveLength(3);
    expect(ai.chatWithProvider).toHaveBeenCalledTimes(3);
    expect(vi.mocked(ai.chatWithProvider).mock.calls[1][1].messages[1].content).toContain(
      '2–3 sentences',
    );
    expect(vi.mocked(ai.chatWithProvider).mock.calls[2][0].model).toBe('reviewer');
    expect(
      JSON.parse(vi.mocked(ai.chatWithProvider).mock.calls[0][1].messages[1].content).sparseSource,
    ).toBe(true);
  });
  it('repairs an impersonal introduction even when a model would approve its facts', async () => {
    vi.mocked(ai.chatWithProvider).mockResolvedValueOnce({
      ...output(),
      json: {
        ...generated,
        translations: {
          ...generated.translations,
          en: {
            ...generated.translations.en,
            sentences: ['The forum brings researchers together.'],
          },
        },
      },
    });
    const result = await runEditorialImport({ country: 'ZX', facts: facts() });
    expect(result.status).toBe('published');
    const calls = vi.mocked(ai.chatWithProvider).mock.calls;
    expect(calls).toHaveLength(3);
    expect(calls[1][1].messages[1].content).toContain('first person');
    expect(calls[0][1].messages[0].content).toContain('VOICE CHECKLIST');
    expect(calls[0][1].messages[0].content).toContain('2–3 sentences TOTAL');
    expect(calls[0][1].messages[0].content).toContain('Translate the official title');
    expect(calls[0][1].messages[0].content).toContain('address and city fields');
    expect(calls[0][1].messages[0].content).toContain('do NOT return separate why');
    expect(calls[0][1].messages[0].content).not.toContain('exactly ONE introduction sentence');
    expect(calls[0][1].messages[0].content).toContain('Bad:');
    expect(calls[0][1].messages[0].content).toContain(
      'Good (only a title, country and date are known)',
    );
  });
  it('gives the bounded repair attempt the specific schema validation failure', async () => {
    vi.mocked(ai.chatWithProvider).mockResolvedValueOnce({
      ...output(),
      json: {
        ...generated,
        translations: { en: { ...generated.translations.en, importance: 'huge' } },
      },
    });
    const provider = {
      id: 'groq',
      label: 'Test',
      baseUrl: 'https://example.org',
      apiKey: 'test',
      model: 'writer',
    };
    const outcome = await generateEditorial(facts(), ['en'], [provider]);
    expect(outcome.generated.translations.en.sentences).toHaveLength(3);
    expect(outcome.generated.translations.en.why).toBeUndefined();
    expect(vi.mocked(ai.chatWithProvider).mock.calls[1][1].messages[1].content).toContain(
      'invalid_importance',
    );
  });
  it('tries another reviewer after an outage without regenerating a valid article', async () => {
    const provider = {
      id: 'groq',
      label: 'Test',
      baseUrl: 'https://example.org',
      apiKey: 'test',
      model: 'writer',
    };
    vi.mocked(ai.chatWithProvider)
      .mockResolvedValueOnce(output())
      .mockRejectedValueOnce(new Error('temporarily unavailable'))
      .mockResolvedValueOnce({ ...output(), json: { approved: true, issues: [] } });
    const result = await generateEditorial(
      facts(),
      ['en'],
      [
        provider,
        { ...provider, model: 'offline-reviewer' },
        { ...provider, model: 'available-reviewer' },
      ],
    );
    expect(result.generated.translations.en.sentences).toHaveLength(3);
    expect(ai.chatWithProvider).toHaveBeenCalledTimes(3);
    expect(vi.mocked(ai.chatWithProvider).mock.calls[2][0].model).toBe('available-reviewer');
  });
  it('serializes concurrent workers, respects the daily limit and rereads the master switch', async () => {
    await sql`update editorial_settings set attempts_per_day=1 where scope=${config.jobScope}`;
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
    ).toBe('attempt_budget');
    await sql`delete from editorial_events where scope=${config.jobScope}`;
    await sql`update editorial_settings set attempts_per_day=100 where scope=${config.jobScope}`;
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
  it('provides protected searchable moderation pages with correct totals even beyond the last row', async () => {
    await runEditorialImport({ country: 'ZX', facts: facts() });
    const app = await getApp();
    const list = await app.inject({
      method: 'GET',
      url: '/api/admin/editorial/events?q=Orbit&status=published&limit=1',
      headers: auth(token),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().total).toBe(1);
    expect(list.json().events).toHaveLength(1);
    const empty = await app.inject({
      method: 'GET',
      url: '/api/admin/editorial/events?q=Orbit&status=published&limit=1&offset=1',
      headers: auth(token),
    });
    expect(empty.json()).toEqual({ events: [], total: 1 });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/admin/editorial/events?status=draft',
          headers: auth(token),
        })
      ).json().total,
    ).toBe(0);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/admin/editorial/events',
          headers: auth(plainToken),
        })
      ).statusCode,
    ).toBe(403);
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
  it('requires generated author context but keeps it optional for subsequent administrator edits', async () => {
    const missing = {
      ...generated,
      translations: {
        ...generated.translations,
        en: { title: 'Orbit Science Forum', sentences: ['A forum about astronomy.'] },
      },
    };
    vi.mocked(ai.chatWithProvider).mockResolvedValue({ ...output(), json: missing });
    expect((await runEditorialImport({ country: 'ZX', facts: facts() })).reason).toBe(
      'editorial_invalid_output',
    );
    expect(await sql`select id from editorial_events where scope=${config.jobScope}`).toHaveLength(
      0,
    );
    expect(validateEditorial(missing, ['en']).translations.en.why).toBeUndefined();
  });
  it('stops generating at the country target and counts the batch as one attempt', async () => {
    await sql`update editorial_countries set quota=1 where code='ZX'`;
    const second = {
      ...facts(),
      title: 'Boreal Jazz Night',
      description: 'A concert featuring a jazz ensemble.',
      sourceId: 'jazz',
      sourceUrl: 'https://music.example/jazz',
      officialUrl: 'https://music.example/jazz',
    };
    vi.spyOn(discovery, 'readEditorialSource').mockResolvedValue([facts(), second]);
    vi.mocked(ai.chatWithProvider).mockImplementation(async (_p, request) => {
      if (request.messages[0].content.includes('strict factual editor'))
        return { ...output(), json: { approved: true, issues: [] } };
      const input = JSON.parse(request.messages[1].content);
      return {
        ...output(),
        json: {
          ...generated,
          translations: {
            en: {
              ...generated.translations.en,
              title: input.facts.title,
              why:
                input.facts.title === 'Boreal Jazz Night'
                  ? 'I would enjoy exploring how this musical gathering brings a different subject into focus.'
                  : generated.translations.en.why,
            },
            hy: {
              ...generated.translations.hy,
              why:
                input.facts.title === 'Boreal Jazz Night'
                  ? 'Երաժշտության այս թեման ինձ հատկապես գրավիչ է թվում։'
                  : generated.translations.hy.why,
            },
          },
        },
      };
    });
    const result = await runEditorialImport({ country: 'ZX' });
    expect(result.accepted).toBe(1);
    expect(
      await sql`select id from editorial_events where scope=${config.jobScope} and status='published'`,
    ).toHaveLength(1);
    expect(ai.chatWithProvider).toHaveBeenCalledTimes(2);
    expect(await sql`select id from editorial_runs where scope=${config.jobScope}`).toHaveLength(1);
    expect((await runEditorialImport({ country: 'ZX' })).reason).toBe('cycle_complete');
    await sql`update editorial_countries set quota=20 where code='ZX'`;
  });
  it('processes twelve eligible candidates without an arbitrary eight-article cutoff', async () => {
    const batch = Array.from({ length: 12 }, (_, i) => ({
      ...facts(),
      title: `Gathering ${String.fromCharCode(65 + i)}`,
      sourceId: String(i),
      sourceUrl: `https://calendar.example/${i}`,
      officialUrl: `https://calendar.example/${i}`,
    }));
    vi.spyOn(discovery, 'readEditorialSource').mockResolvedValue(batch);
    vi.mocked(ai.chatWithProvider).mockImplementation(async (_provider, request) => {
      if (request.messages[0].content.includes('strict factual editor'))
        return { ...output(), json: { approved: true, issues: [] } };
      const input = JSON.parse(request.messages[1].content);
      return {
        ...output(),
        json: {
          ...generated,
          translations: Object.fromEntries(
            input.locales.map((locale: string) => [
              locale,
              {
                ...generated.translations.en,
                title: input.facts.title,
                why: input.facts.title,
              },
            ]),
          ),
        },
      };
    });
    expect((await runEditorialImport({ country: 'ZX' })).accepted).toBe(12);
    const timings =
      await sql`select usage->'timings' as timings from editorial_events where scope=${config.jobScope}`;
    expect(timings.every((row) => row.timings.search_shared === true)).toBe(true);
    expect(ai.chatWithProvider).toHaveBeenCalledTimes(24);
    expect(await sql`select id from editorial_runs where scope=${config.jobScope}`).toHaveLength(1);
    expect(
      await sql`select id from editorial_events where scope=${config.jobScope} and status='published'`,
    ).toHaveLength(12);
  });
  it('runs one explicit admin search while automatic search stays off; draft tests still create only one', async () => {
    await sql`update editorial_settings set enabled=false where scope=${config.jobScope}`;
    const second = {
      ...facts(),
      title: 'Another Fair',
      sourceUrl: 'https://other.example/fair',
      officialUrl: 'https://other.example/fair',
    };
    vi.spyOn(discovery, 'readEditorialSource').mockResolvedValue([facts(), second]);
    expect((await runEditorialImport()).reason).toBe('disabled');
    const preview = await runEditorialImport({ preview: true, country: 'ZX' });
    expect(preview.accepted).toBe(1);
    expect(preview.status).toBe('draft');
    expect(ai.chatWithProvider).toHaveBeenCalledTimes(2);
    vi.mocked(ai.chatWithProvider).mockClear();
    const app = await getApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/editorial/run',
      headers: auth(token),
      payload: { country: 'ZX' },
    });
    expect(response.json().status).toBe('published');
    expect(response.json().accepted).toBe(1);
    expect(
      (await sql`select enabled from editorial_settings where scope=${config.jobScope}`)[0].enabled,
    ).toBe(false);
    expect(ai.chatWithProvider).toHaveBeenCalledTimes(2);
  });
  it('does not try writing another candidate when the single-draft test fails', async () => {
    const read = vi
      .spyOn(discovery, 'readEditorialSource')
      .mockResolvedValue([facts(), { ...facts(), title: 'Another Fair' }]);
    const suggest = vi.spyOn(discovery, 'suggestEditorialSources').mockResolvedValue([]);
    vi.mocked(ai.chatWithProvider).mockRejectedValue(Error('provider_unavailable'));
    expect((await runEditorialImport({ preview: true, country: 'ZX' })).status).toBe('failed');
    expect(read).toHaveBeenCalledTimes(1);
    expect(suggest).not.toHaveBeenCalled();
    // Two bounded repair/provider attempts for the same candidate, never another article.
    expect(ai.chatWithProvider).toHaveBeenCalledTimes(2);
  });
  it('accepts, generates and edits every configured Indian language without truncating to four', async () => {
    const locales = ['en', 'hi', 'bn', 'te', 'mr', 'ta', 'ur', 'gu', 'kn'];
    const app = await getApp();
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: '/api/admin/editorial/countries/ZX',
          headers: auth(token),
          payload: { locales },
        })
      ).statusCode,
    ).toBe(200);
    vi.mocked(ai.chatWithProvider).mockImplementation(async (_provider, request) => {
      if (request.messages[0].content.includes('strict factual editor'))
        return { ...output(), json: { approved: true, issues: [] } };
      const input = JSON.parse(request.messages[1].content);
      return {
        ...output(),
        json: {
          ...generated,
          translations: Object.fromEntries(
            input.locales.map((locale: string) => [locale, generated.translations.en]),
          ),
        },
      };
    });
    const result = await runEditorialImport({ country: 'ZX', preview: true, facts: facts() });
    expect(result.status).toBe('draft');
    const [event] =
      await sql`select translations from editorial_events where id=${result.eventId!}`;
    expect(Object.keys(event.translations).sort()).toEqual([...locales].sort());
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/admin/editorial/events/${result.eventId}`,
          headers: auth(token),
          payload: { translations: event.translations },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: '/api/admin/editorial/countries/ZX',
          headers: auth(token),
          payload: { locales: ['en', 'zz'] },
        })
      ).json().error,
    ).toBe('unsupported_content_languages');
  });
  it('recovers a proposed dead page through its homepage and saves the working address', async () => {
    const read = vi.spyOn(discovery, 'readEditorialSource').mockImplementation(async (source) => {
      if (source.kind === 'wikidata') return [];
      if (source.url === 'https://town.example/obsolete') throw Error('page_unavailable');
      return [facts()];
    });
    vi.spyOn(discovery, 'suggestEditorialSources').mockResolvedValue([
      {
        label: 'Town',
        url: 'https://town.example/obsolete',
        kind: 'html',
        country_code: 'ZX',
        allow_country_fallback: false,
      },
    ]);
    expect((await runEditorialImport({ country: 'ZX' })).accepted).toBe(1);
    expect(read.mock.calls.map(([source]) => source.url)).toContain('https://town.example/');
    expect(
      (
        await sql`select url,allow_country_fallback from editorial_sources where scope=${config.jobScope} and label='Town'`
      )[0],
    ).toMatchObject({ url: 'https://town.example/', allow_country_fallback: false });
  });
  it('scores a newly useful source for the country/language after an empty source', async () => {
    vi.spyOn(discovery, 'readEditorialSource').mockImplementation(async (source) =>
      source.kind === 'wikidata' ? [] : [facts()],
    );
    vi.spyOn(discovery, 'suggestEditorialSources').mockResolvedValue([
      {
        label: 'Local calendar',
        url: 'https://local.example/calendar',
        kind: 'html',
        country_code: 'ZX',
        language_code: 'en',
      },
    ]);
    expect((await runEditorialImport({ country: 'ZX' })).accepted).toBe(1);
    const ranks =
      await sql`select r.score,s.label,r.country_code,r.language_code from editorial_source_scores r join editorial_sources s on s.id=r.source_id where r.scope=${config.jobScope}`;
    expect(ranks.find((r) => r.label === 'Local calendar')?.score).toBe(3);
    expect(ranks.find((r) => r.label !== 'Local calendar')?.score).toBe(-1);
  });
  it('rejects repeated titles even when another source changes date and venue', async () => {
    await runEditorialImport({ country: 'ZX', facts: facts() });
    const next = {
      ...facts(),
      start: new Date(Date.now() + 15 * 86400_000).toISOString().slice(0, 10),
      sourceId: 'new-date',
      sourceUrl: 'https://other.example/new-date',
      officialUrl: 'https://official.example/new-date',
    };
    expect((await runEditorialImport({ country: 'ZX', facts: next })).status).toBe('skipped');
    expect(ai.chatWithProvider).toHaveBeenCalledTimes(2);
  });
  it('never calls a model for a stage, and retains merged source identities without restoring aliases', async () => {
    const component = { ...facts(), title: 'Orbit Science Forum – Session 2', isComponent: true };
    expect((await runEditorialImport({ country: 'ZX', facts: component })).status).toBe('skipped');
    expect(ai.chatWithProvider).not.toHaveBeenCalled();
    const canonical = await runEditorialImport({ country: 'ZX', facts: facts() });
    const [alias] =
      await sql`insert into editorial_events(scope,country_code,facts,category,topic,translations,status,merged_into)
      values(${config.jobScope},'ZX',${sql.json({ ...facts(), title: 'Former duplicate' })},'conference','astronomy',${sql.json(generated.translations)},'disabled',${canonical.eventId!}) returning id`;
    const aliasFacts = { ...facts(), sourceUrl: 'https://former.example/duplicate' };
    for (const marker of identityMarkers(aliasFacts))
      await sql`insert into editorial_identities(scope,marker,event_id) values(${config.jobScope},${marker},${alias.id}) on conflict do nothing`;
    expect(await findEditorialDuplicate(aliasFacts)).toBe(canonical.eventId);
    const app = await getApp();
    const list = await app.inject({
      method: 'GET',
      url: '/api/admin/editorial/events',
      headers: auth(token),
    });
    expect(list.json().total).toBe(1);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: '/api/admin/editorial/events/' + alias.id,
          headers: auth(token),
          payload: { status: 'published' },
        })
      ).statusCode,
    ).toBe(404);
    await expect(
      sql`update editorial_events set status='published',verified=true where id=${alias.id}`,
    ).rejects.toThrow();
  });
  it('never refreshes published facts or text and refuses editing after publication', async () => {
    const result = await runEditorialImport({ country: 'ZX', facts: facts() });
    const [before] =
      await sql`select facts,translations,status from editorial_events where id=${result.eventId!}`;
    await refreshEditorialPublication();
    const [after] =
      await sql`select facts,translations,status from editorial_events where id=${result.eventId!}`;
    expect(after).toEqual(before);
    const app = await getApp();
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: '/api/admin/editorial/events/' + result.eventId,
          headers: auth(token),
          payload: { translations: generated.translations },
        })
      ).statusCode,
    ).toBe(409);
  });
  it('logs the two duplicate resources and makes explicit one-draft overrides idempotent', async () => {
    await runEditorialImport({ country: 'ZX', facts: facts() });
    await runEditorialImport({
      country: 'ZX',
      facts: { ...facts(), sourceUrl: 'https://another.example/same' },
    });
    const [log] =
      await sql`select * from editorial_decisions where scope=${config.jobScope} and outcome='duplicate' limit 1`;
    expect(log.matched_event_id).toBeTruthy();
    expect(log.evidence.matchedUrl).toBe(facts().sourceUrl);
    vi.mocked(ai.chatWithProvider).mockImplementation(async (_p, request) =>
      request.messages[0].content.includes('strict factual editor')
        ? { ...output(), json: { approved: true, issues: [] } }
        : {
            ...output(),
            json: {
              ...generated,
              translations: {
                en: {
                  ...generated.translations.en,
                  why: 'I approach this scientific gathering with a different question about its particular focus.',
                },
                hy: {
                  ...generated.translations.hy,
                  why: 'Այս գիտական հանդիպմանը ես այլ հարցերով եմ մոտենում։',
                },
              },
            },
          },
    );
    const app = await getApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/editorial/decisions/' + log.id + '/draft',
      headers: auth(token),
      payload: { allowDuplicate: true },
    });
    expect(response.json().status).toBe('draft');
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/admin/editorial/decisions/' + log.id + '/draft',
          headers: auth(token),
          payload: { allowDuplicate: true },
        })
      ).statusCode,
    ).toBe(409);
    expect(await sql`select id from editorial_events where scope=${config.jobScope}`).toHaveLength(
      2,
    );
  });
  it('includes editorial articles in indexing and supports per-article and bulk controls', async () => {
    const result = await runEditorialImport({ country: 'ZX', facts: facts() });
    const app = await getApp();
    const list = await app.inject({
      method: 'GET',
      url: '/api/seo/catalog?pageType=editorial',
      headers: auth(token),
    });
    expect(list.json().items.some((item: { id: string }) => item.id === result.eventId)).toBe(true);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: '/api/admin/indexing',
          headers: auth(token),
          payload: { pageType: 'editorial', id: 'all', isIndexable: false },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await sql`select is_indexable from editorial_events where id=${result.eventId!}`)[0]
        .is_indexable,
    ).toBe(false);
    expect(
      (await sql`select indexing_enabled from editorial_settings where scope=${config.jobScope}`)[0]
        .indexing_enabled,
    ).toBe(false);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: '/api/admin/indexing',
          headers: auth(token),
          payload: { pageType: 'editorial', id: result.eventId, isIndexable: true },
        })
      ).statusCode,
    ).toBe(200);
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
  it('recognizes a cross-source named edition postponed across New Year without rewriting it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-01T00:00:00Z'));
    try {
      const original = { ...facts(), title: '2026 Global Science Forum', start: '2026-12-30' };
      const first = await runEditorialImport({ country: 'ZX', facts: original });
      const moved = {
        ...original,
        start: '2027-01-07',
        sourceId: 'another',
        sourceUrl: 'https://other.example/moved',
        officialUrl: 'https://official.example/moved',
      };
      expect((await runEditorialImport({ country: 'ZX', facts: moved })).status).toBe('skipped');
      expect(ai.chatWithProvider).toHaveBeenCalledTimes(2);
      expect(
        (await sql`select facts from editorial_events where id=${first.eventId!}`)[0].facts.start,
      ).toBe(original.start);
      expect(
        await findEditorialDuplicate({ ...moved, title: '2027 Global Science Forum' }),
      ).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  it('does not fetch or re-enable a saved disabled source suggested again by the model', async () => {
    const url = 'https://disabled.example/calendar';
    await sql`insert into editorial_sources(scope,label,url,kind,enabled,country_code) values(${config.jobScope},'Disabled',${url},'html',false,'ZX')`;
    const read = vi.spyOn(discovery, 'readEditorialSource').mockResolvedValue([]);
    vi.spyOn(discovery, 'suggestEditorialSources').mockResolvedValue([
      { label: 'Suggested', url, kind: 'html', country_code: 'ZX' },
    ]);
    expect((await runEditorialImport({ country: 'ZX' })).status).toBe('skipped');
    expect(read.mock.calls.some(([source]) => source.url === url)).toBe(false);
    expect(
      (
        await sql`select enabled from editorial_sources where scope=${config.jobScope} and url=${url}`
      )[0].enabled,
    ).toBe(false);
    expect(ai.chatWithProvider).not.toHaveBeenCalled();
  });
  it('rolls back a publication when recording its accepted audit fails', async () => {
    const name = 'editorial_audit_' + config.jobScope.replace(/\W/g, '').slice(-16);
    const literal = config.jobScope.replace(/'/g, "''");
    await sql.unsafe(
      `alter table editorial_decisions add constraint ${name} check(scope <> '${literal}' or outcome <> 'accepted') not valid`,
    );
    try {
      const result = await runEditorialImport({ country: 'ZX', facts: facts() });
      expect(result.status).toBe('failed');
      expect(
        await sql`select id from editorial_events where scope=${config.jobScope}`,
      ).toHaveLength(0);
      expect(
        await sql`select marker from editorial_identities where scope=${config.jobScope}`,
      ).toHaveLength(0);
      expect(
        (await sql`select accepted_count from editorial_runs where scope=${config.jobScope}`)[0]
          .accepted_count,
      ).toBe(0);
    } finally {
      await sql.unsafe(`alter table editorial_decisions drop constraint ${name}`);
    }
  });
  it('queues public changes but not private draft saves or timestamp-only updates', async () => {
    const result = await runEditorialImport({ preview: true, country: 'ZX', facts: facts() });
    const changes = () =>
      sql`select priority from discovery_changes where entity_id=${result.eventId!}`;
    expect(await changes()).toHaveLength(0);
    const app = await getApp();
    const response = await app.inject({
      method: 'PATCH',
      url: `/api/admin/editorial/events/${result.eventId}`,
      headers: auth(token),
      payload: {
        status: 'published',
        category: 'culture',
        translations: {
          ...generated.translations,
          en: { ...generated.translations.en, title: 'Edited before publication' },
        },
      },
    });
    expect(response.statusCode).toBe(200);
    const [stored] =
      await sql`select category,translations from editorial_events where id=${result.eventId!}`;
    expect(stored.category).toBe('culture');
    expect(stored.translations.en.title).toBe('Edited before publication');
    expect(await changes()).toHaveLength(1);
    await sql`update editorial_events set updated_at=now() where id=${result.eventId!}`;
    expect(await changes()).toHaveLength(1);
    await sql`update editorial_events set is_indexable=false where id=${result.eventId!}`;
    expect((await changes()).filter((row) => row.priority)).toHaveLength(1);
    await sql`update editorial_events set status='disabled' where id=${result.eventId!}`;
    expect((await changes()).filter((row) => row.priority)).toHaveLength(2);
  });
  it('returns a conflict instead of reporting a lost draft save as successful', async () => {
    const result = await runEditorialImport({ preview: true, country: 'ZX', facts: facts() });
    const updateText = editorial.updateEditorialText;
    vi.spyOn(editorial, 'updateEditorialText').mockImplementationOnce(async (...args) => {
      await sql`update editorial_events set status='published',published_at=now() where id=${result.eventId!}`;
      return updateText(...args);
    });
    const response = await (
      await getApp()
    ).inject({
      method: 'PATCH',
      url: `/api/admin/editorial/events/${result.eventId}`,
      headers: auth(token),
      payload: { translations: generated.translations },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error).toBe('article_immutable');
  });
  it('keeps indexing defaults and existing article flags atomic when a bulk update fails', async () => {
    await runEditorialImport({ country: 'ZX', facts: facts() });
    const name = 'editorial_index_' + config.jobScope.replace(/\W/g, '').slice(-16);
    const literal = config.jobScope.replace(/'/g, "''");
    await sql.unsafe(
      `alter table editorial_events add constraint ${name} check(scope <> '${literal}' or is_indexable) not valid`,
    );
    try {
      const response = await (
        await getApp()
      ).inject({
        method: 'PATCH',
        url: '/api/admin/editorial/settings',
        headers: auth(token),
        payload: { indexing_enabled: false },
      });
      expect(response.statusCode).toBe(500);
      expect(
        (
          await sql`select indexing_enabled from editorial_settings where scope=${config.jobScope}`
        )[0].indexing_enabled,
      ).toBe(true);
      expect(
        (await sql`select is_indexable from editorial_events where scope=${config.jobScope}`)[0]
          .is_indexable,
      ).toBe(true);
    } finally {
      await sql.unsafe(`alter table editorial_events drop constraint ${name}`);
    }
  });
});
