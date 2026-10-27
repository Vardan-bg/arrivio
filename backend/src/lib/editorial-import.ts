import { discoverWikidata, refreshWikidataFacts } from './editorial-wikidata';
import { randomUUID, createHash } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { sql } from '../db';
import { config } from '../config';
import { BASE_URLS, chatWithProvider, resolveAiProviders, type AiProvider } from './ai';
import { encryptSecret, decryptSecret } from './attendance-secrets';
import {
  candidateRejection,
  candidateWarnings,
  sourceDateIsValid,
  identityMarkers,
  normalizedTitle,
  sameEditorialEdition,
  normalizedUrl,
  parseEventPage,
  EDITORIAL_PROMPT,
  EDITORIAL_VERIFY_PROMPT,
  validateEditorial,
  type GeneratedEditorial,
} from './editorial-content';
import { fetchEditorialPage, robotsAllows } from './editorial-fetch';
import type { EditorialCountry, EditorialEvent, EditorialFacts } from '../shared/editorial';

export type EditorialSettings = {
  enabled: boolean;
  use_system_models: boolean;
  daily_limit: number;
  daily_attempt_limit: number;
};
export type EditorialSource = {
  id: string;
  label: string;
  url: string;
  country_code: string | null;
  enabled: boolean;
  kind: 'jsonld' | 'wikidata';
};
export type EditorialProviderRow = {
  id: string;
  provider: string;
  model: string;
  encrypted_key: string;
  enabled: boolean;
  priority: number;
};
const scope = () => config.jobScope;

export async function editorialSettings(): Promise<EditorialSettings> {
  const inserted =
    await sql`insert into editorial_settings(scope) values(${scope()}) on conflict do nothing returning scope`;
  if (inserted.length)
    await sql`insert into editorial_sources(scope,label,url,kind) values(${scope()},'Wikidata — open event facts','https://www.wikidata.org/w/api.php','wikidata') on conflict do nothing`;
  const [settings] = await sql<
    EditorialSettings[]
  >`select enabled,use_system_models,daily_limit,daily_attempt_limit from editorial_settings where scope=${scope()}`;
  return settings;
}

export async function editorialProviders(settings: EditorialSettings): Promise<AiProvider[]> {
  const rows = await sql<
    EditorialProviderRow[]
  >`select * from editorial_providers where scope=${scope()} and enabled order by priority,id`;
  if (!rows.length)
    return settings.use_system_models ? resolveAiProviders('translate').slice(0, 3) : [];
  return rows
    .flatMap((r) => {
      const key = decryptSecret(r.encrypted_key);
      const baseUrl = BASE_URLS[r.provider];
      return key && baseUrl
        ? [{ id: r.provider, label: r.provider, baseUrl, apiKey: key, model: r.model }]
        : [];
    })
    .slice(0, 3);
}

export async function addEditorialProvider(input: {
  provider: string;
  model: string;
  key: string;
  priority?: number;
}) {
  if (
    !BASE_URLS[input.provider] ||
    !input.model.trim() ||
    input.model.length > 200 ||
    !input.key.trim() ||
    input.key.length > 2000
  )
    throw new Error('invalid_provider');
  const [row] =
    await sql`insert into editorial_providers(scope,provider,model,encrypted_key,priority)
    values(${scope()},${input.provider},${input.model.trim()},${encryptSecret(input.key.trim())},${input.priority ?? 0}) returning id`;
  return row;
}

async function readSource(
  source: EditorialSource,
  country: EditorialCountry,
): Promise<EditorialFacts[]> {
  if (source.kind === 'wikidata') return discoverWikidata(country);
  const robots = await fetchEditorialPage(new URL('/robots.txt', source.url).href, 0, 100_000);
  if (!robotsAllows(robots, source.url)) throw new Error('robots_disallowed');
  const parsed = parseEventPage(
    await fetchEditorialPage(source.url),
    source.url,
    country.code,
    source.country_code === country.code,
  );
  const facts = [...parsed.events];
  for (const link of parsed.links.slice(0, 3)) {
    if (!robotsAllows(robots, link)) continue;
    try {
      facts.push(
        ...parseEventPage(
          await fetchEditorialPage(link),
          link,
          country.code,
          source.country_code === country.code,
        ).events,
      );
    } catch {
      /* continue within page budget */
    }
  }
  return facts;
}

export async function findEditorialDuplicate(facts: EditorialFacts): Promise<string | null> {
  const markers = identityMarkers(facts);
  const [match] = await sql<
    { event_id: string }[]
  >`select coalesce(e.merged_into,e.id) as event_id from editorial_identities i join editorial_events e on e.id=i.event_id where i.scope=${scope()} and marker=any(${markers}) limit 1`;
  if (match) return match.event_id;
  // Same official title in another source, including a move of date/venue within one edition.
  const rows = await sql<
    { id: string; facts: EditorialFacts; translations: EditorialEvent['translations'] }[]
  >`select id,facts,translations from editorial_events where scope=${scope()} and merged_into is null
    and left(facts->>'start',4)=${facts.start.slice(0, 4)}`;
  for (const row of rows) {
    if (
      [row.facts.title, ...Object.values(row.translations).map((t) => t.title)].some((title) =>
        sameEditorialEdition(facts, { ...row.facts, title }),
      )
    )
      return row.id;
  }
  return null;
}

async function recordSource(eventId: string, facts: EditorialFacts) {
  await sql`insert into editorial_event_sources(event_id,url,source_id,raw_facts)
    values(${eventId},${normalizedUrl(facts.sourceUrl)},${facts.sourceId ?? null},${sql.json(facts as never)})
    on conflict(event_id,url) do update set checked_at=now(),raw_facts=excluded.raw_facts`;
  for (const marker of identityMarkers(facts))
    await sql`insert into editorial_identities(scope,marker,event_id)
    values(${scope()},${marker},${eventId}) on conflict do nothing`;
}

export async function generateEditorial(
  facts: EditorialFacts,
  locales: string[],
  providers: AiProvider[],
) {
  let phase = 'editorial_provider_unavailable';
  let rejectedAssertions: string[] = [];
  const sparseSource =
    facts.sourceUrl.startsWith('https://www.wikidata.org/') &&
    facts.description.split(/\s+/).length < 25;
  for (const provider of providers) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        phase = 'editorial_provider_unavailable';
        const result = await chatWithProvider(provider, {
          json: true,
          timeoutMs: 45_000,
          maxTokens: 2500,
          temperature: 0.2,
          messages: [
            { role: 'system', content: EDITORIAL_PROMPT },
            {
              role: 'user',
              content: JSON.stringify({
                facts,
                locales,
                sparseSource,
                rejectedAssertions,
                observationalAside:
                  parseInt(
                    createHash('sha256').update(facts.sourceUrl).digest('hex').slice(0, 4),
                    16,
                  ) %
                    100 <
                  35,
              }),
            },
          ],
        });
        phase = 'editorial_invalid_output';
        const generated = validateEditorial(result.json, locales);
        // A short open-data label is not enough evidence for route/program highlights.
        if (
          sparseSource &&
          Object.values(generated.translations).some(
            (text) => text.sentences.length !== 1 || text.highlights,
          )
        ) {
          rejectedAssertions = [
            'Sparse source: write exactly ONE factual sentence per language, paraphrasing only the supplied description. Omit highlights. Do not infer a route, program or landscapes from the country. Keep the separate first-person author opinion.',
          ];
          throw new Error('sparse_source_expansion');
        }
        if (
          Object.values(generated.translations).some(
            (text) => !text.why?.trim() || !text.audience?.trim(),
          )
        ) {
          rejectedAssertions = [
            'Always add a short first-person author opinion in why and an audience suggestion in every requested language. These are editorial judgments, not source facts.',
          ];
          throw new Error('missing_editorial_context');
        }
        phase = 'editorial_verifier_unavailable';
        const reviewer =
          providers.find((p) => p.id !== provider.id || p.model !== provider.model) ?? provider;
        const review = await chatWithProvider(reviewer, {
          json: true,
          timeoutMs: 45_000,
          maxTokens: 1000,
          temperature: 0,
          messages: [
            { role: 'system', content: EDITORIAL_VERIFY_PROMPT },
            { role: 'user', content: JSON.stringify({ facts, candidate: generated }) },
          ],
        });
        const verdict = review.json as { approved?: unknown; issues?: unknown };
        if (
          verdict?.approved !== true ||
          !Array.isArray(verdict.issues) ||
          verdict.issues.length !== 0
        ) {
          rejectedAssertions = Array.isArray(verdict?.issues)
            ? verdict.issues
                .filter((s): s is string => typeof s === 'string')
                .slice(0, 5)
                .map((s) => s.slice(0, 250))
            : [];
          phase = 'editorial_unsupported_claims';
          throw new Error('unsupported_claims');
        }
        return {
          generated,
          provider: result.provider,
          model: result.model,
          usage: { generation: result.usage, verification: review.usage },
        };
      } catch (error) {
        if (
          phase === 'editorial_invalid_output' &&
          error instanceof Error &&
          /^(invalid_category|invalid_translation|invalid_sentences|invalid_importance|invalid_field|disallowed_content)$/.test(
            error.message,
          )
        ) {
          rejectedAssertions = [
            `Fix the JSON validation failure: ${error.message}. Use the exact requested locales, enum values and field types. Every intro array entry must contain only one sentence. Always include audience and first-person why.`,
          ];
        }
        /* never expose provider response bodies or keys in run logs */
      }
    }
  }
  throw new Error(phase);
}

export type EditorialRunResult = { status: string; reason?: string; eventId?: string };
/** One persisted run creates at most ONE event, including manual previews in any language. */
export async function runEditorialImport(
  options: { preview?: boolean; country?: string; facts?: EditorialFacts } = {},
): Promise<EditorialRunResult> {
  const connection = await sql.reserve();
  const lock = `editorial:${scope()}`;
  const [locked] = await connection`select pg_try_advisory_lock(hashtext(${lock})) as acquired`;
  if (!locked.acquired) {
    connection.release();
    return { status: 'idle', reason: 'busy' };
  }
  let runId: string | null = null;
  try {
    const settings = await editorialSettings();
    if (!options.preview && !settings.enabled) return { status: 'idle', reason: 'disabled' };
    const providers = await editorialProviders(settings);
    if (!providers.length) return { status: 'idle', reason: 'ai_not_configured' };
    const [budget] = await sql<{ attempts: number; published: number }[]>`select
      (select count(*)::int from editorial_runs where scope=${scope()} and started_at >= date_trunc('day',now() at time zone 'UTC') at time zone 'UTC') as attempts,
      (select count(*)::int from editorial_events where scope=${scope()} and merged_into is null and published_at >= date_trunc('day',now() at time zone 'UTC') at time zone 'UTC') as published`;
    if (budget.attempts >= settings.daily_attempt_limit)
      return { status: 'idle', reason: 'attempt_budget' };
    if (!options.preview && budget.published >= settings.daily_limit)
      return { status: 'idle', reason: 'daily_limit' };
    const [country] = await sql<
      EditorialCountry[]
    >`select c.*,(select count(*)::int from editorial_events e where e.scope=${scope()} and e.country_code=c.code and e.published_at is not null and e.merged_into is null) as published_count
      from editorial_countries c where c.enabled and (${options.country ?? null}::text is null or c.code=${options.country ?? null})
      and (select count(*) from editorial_events e where e.scope=${scope()} and e.country_code=c.code and e.published_at is not null and e.merged_into is null)<c.quota
      order by c.last_attempted_at asc nulls first,c.code limit 1`;
    if (!country) return { status: 'idle', reason: 'cycle_complete' };
    runId = randomUUID();
    await sql`insert into editorial_runs(id,scope,country_code,preview) values(${runId},${scope()},${country.code},${options.preview ?? false})`;
    await sql`update editorial_countries set last_attempted_at=now() where code=${country.code}`;
    // Recover interrupted work; no candidate stays leased forever after process death.
    await sql`update editorial_runs set status='failed',reason='interrupted',finished_at=now() where scope=${scope()} and status='running' and started_at<now()-interval '15 minutes'`;
    const sources = await sql<
      EditorialSource[]
    >`select * from editorial_sources where scope=${scope()} and enabled
      and (country_code is null or country_code=${country.code}) order by country_code nulls first,id limit 5`;
    const candidates: EditorialFacts[] = options.facts ? [options.facts] : [];
    let sourceFailed = false;
    if (!candidates.length)
      for (const source of sources) {
        try {
          candidates.push(...(await readSource(source, country)));
          await sql`update editorial_sources set last_checked_at=now(),last_result='ok' where id=${source.id}`;
        } catch {
          sourceFailed = true;
          await sql`update editorial_sources set last_checked_at=now(),last_result='source_unavailable_or_disallowed' where id=${source.id}`;
        }
        // International sources first; local sources only if no usable unique candidate exists.
        let usable = false;
        for (const facts of candidates)
          if (!candidateRejection(facts) && !(await findEditorialDuplicate(facts))) {
            usable = true;
            break;
          }
        if (usable) break;
      }
    for (const facts of candidates) {
      if (facts.country !== country.code || candidateRejection(facts)) continue;
      const duplicate = await findEditorialDuplicate(facts);
      if (duplicate) {
        await recordSource(duplicate, facts);
        continue;
      }
      const locales = [...new Set(['en', ...country.locales])].slice(0, 4);
      const outcome = await generateEditorial(facts, locales, providers);
      // Re-read controls after network work so disabling the bot takes effect before publication.
      let publish = false;
      const warnings = [
        ...candidateWarnings(facts),
        ...(facts.sourceUrl.includes('wikidata.org/') ? ['single_open_data_source'] : []),
      ];
      const id = randomUUID();
      await sql.begin(async (tx) => {
        const [latest] = await tx<
          EditorialSettings[]
        >`select enabled,use_system_models,daily_limit,daily_attempt_limit from editorial_settings where scope=${scope()} for update`;
        const [currentCountry] = await tx<
          { enabled: boolean; quota: number }[]
        >`select enabled,quota from editorial_countries where code=${country.code} for update`;
        const [counts] = await tx<{ daily: number; total: number }[]>`select
          (select count(*)::int from editorial_events where scope=${scope()} and merged_into is null and published_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC') as daily,
          (select count(*)::int from editorial_events where scope=${scope()} and country_code=${country.code} and published_at is not null and merged_into is null) as total`;
        publish =
          !options.preview &&
          latest.enabled &&
          currentCountry?.enabled === true &&
          counts.daily < latest.daily_limit &&
          counts.total < currentCountry.quota;
        await tx`insert into editorial_events(id,scope,country_code,facts,category,topic,translations,status,warnings,provider,model,usage,verified,published_at)
          values(${id},${scope()},${country.code},${tx.json({ ...facts, description: '' } as never)},${outcome.generated.category},${outcome.generated.topic},
          ${tx.json(outcome.generated.translations as never)},${publish ? 'published' : 'draft'},${warnings},${outcome.provider},${outcome.model},${tx.json(outcome.usage as never)},true,${publish ? new Date() : null})`;
        for (const marker of identityMarkers(facts))
          await tx`insert into editorial_identities(scope,marker,event_id) values(${scope()},${marker},${id})`;
        await tx`insert into editorial_event_sources(event_id,url,source_id,raw_facts)
          values(${id},${normalizedUrl(facts.sourceUrl)},${facts.sourceId ?? null},${tx.json(facts as never)})`;
      });
      await sql`update editorial_runs set status=${publish ? 'published' : 'draft'},event_id=${id},finished_at=now() where id=${runId}`;
      return { status: publish ? 'published' : 'draft', eventId: id };
    }
    const reason = sourceFailed ? 'sources_unavailable' : 'no_eligible_unique_events';
    await sql`update editorial_runs set status='skipped',reason=${reason},finished_at=now() where id=${runId}`;
    return { status: 'skipped', reason };
  } catch (error) {
    const reason =
      error instanceof Error && /^editorial_[a-z_]+$/.test(error.message)
        ? error.message
        : 'storage_failed';
    if (runId)
      await sql`update editorial_runs set status='failed',reason=${reason},finished_at=now() where id=${runId}`;
    return { status: 'failed', reason };
  } finally {
    await connection`select pg_advisory_unlock(hashtext(${lock}))`;
    connection.release();
  }
}

let timer: ReturnType<typeof setInterval> | null = null;
let active = false;
export function startEditorialScheduler(log: FastifyBaseLogger) {
  if (timer) return;
  // Real publication windows, spread across the UTC day. Never backdate SEO timestamps.
  timer = setInterval(() => {
    if (active) return;
    active = true;
    void (async () => {
      try {
        const settings = await editorialSettings();
        if (!settings.enabled) return;
        await refreshEditorialPublication();
        const [today] = await sql<
          { count: number }[]
        >`select count(*)::int as count from editorial_events where scope=${scope()} and merged_into is null and published_at>=(date_trunc('day',now() at time zone 'UTC') at time zone 'UTC')`;
        if (new Date().getUTCHours() < 12 && today.count >= Math.ceil(settings.daily_limit / 2))
          return;
        const result = await runEditorialImport();
        if (result.status !== 'idle')
          log.info({ status: result.status, reason: result.reason }, 'editorial import pass');
      } catch {
        log.warn('editorial scheduler unavailable');
      } finally {
        active = false;
      }
    })();
  }, 5 * 60_000);
  timer.unref();
}
export function stopEditorialScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}

/** Recheck one due future publication per pass without regenerating or overwriting admin text. */
export async function refreshEditorialPublication(read = fetchEditorialPage): Promise<void> {
  const [event] = await sql<
    (EditorialEvent & { scope: string })[]
  >`select e.id,e.scope,e.country_code,e.facts,e.translations,e.status from editorial_events e
    where e.scope=${scope()} and e.status='published' and e.facts->>'start'>=${new Date().toISOString().slice(0, 10)}
    and exists(select 1 from editorial_event_sources s where s.event_id=e.id and s.checked_at<now()-interval '1 day')
    order by e.facts->>'start' limit 1`;
  if (!event) return;
  let facts: EditorialFacts | null = null;
  try {
    if (event.facts.sourceUrl.startsWith('https://www.wikidata.org/wiki/'))
      facts = await refreshWikidataFacts(event.facts, read);
    else {
      const robots = await read(new URL('/robots.txt', event.facts.sourceUrl).href);
      if (!robotsAllows(robots, event.facts.sourceUrl)) throw new Error('robots_disallowed');
      facts =
        parseEventPage(
          await read(event.facts.sourceUrl),
          event.facts.sourceUrl,
          event.country_code,
          true,
        ).events.find((f) => normalizedTitle(f.title) === normalizedTitle(event.facts.title)) ??
        null;
    }
    if (!facts) throw new Error('recheck_unavailable');
    if (!sourceDateIsValid(facts.start) || (facts.end && !sourceDateIsValid(facts.end)))
      throw new Error('invalid_source_date');
    if (facts.start !== event.facts.start || facts.end !== event.facts.end || facts.cancelled) {
      await sql`update editorial_events set facts=${sql.json({ ...facts, description: '' } as never)},
        status=case when ${facts.cancelled ?? false} then 'disabled' else status end,
        warnings=array(select distinct unnest(warnings||array['source_changed'])),updated_at=now() where id=${event.id}`;
      await recordSource(event.id, facts);
    }
    await sql`update editorial_event_sources set checked_at=now() where event_id=${event.id}`;
  } catch {
    await sql`update editorial_events set warnings=array(select distinct unnest(warnings||array['recheck_unavailable'])) where id=${event.id}`;
    await sql`update editorial_event_sources set checked_at=now() where event_id=${event.id}`;
  }
}

/** Admin previews can be published explicitly; automated generation never overwrites their text. */
export async function publishEditorialDraft(id: string): Promise<string | null> {
  const conn = await sql.reserve();
  const lock = `editorial:${scope()}`;
  const [held] = await conn`select pg_try_advisory_lock(hashtext(${lock})) as acquired`;
  if (!held.acquired) {
    conn.release();
    return 'busy';
  }
  try {
    const settings = await editorialSettings();
    if (!settings.enabled) return 'disabled';
    const [row] = await sql<
      (EditorialEvent & { verified: boolean })[]
    >`select id,country_code,facts,translations,verified from editorial_events where id=${id} and scope=${scope()} and status='draft'`;
    if (!row) return 'not_a_draft';
    if (!row.verified) return 'quality_review_required';
    // Stored public facts omit the source description; validate eligibility using the private snapshot.
    const [source] = await sql<
      { raw_facts: EditorialFacts }[]
    >`select raw_facts from editorial_event_sources where event_id=${id} limit 1`;
    if (!source || candidateRejection(source.raw_facts)) return 'ineligible';
    const [daily] = await sql<
      { n: number }[]
    >`select count(*)::int as n from editorial_events where scope=${scope()} and merged_into is null and published_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'`;
    if (daily.n >= settings.daily_limit) return 'daily_limit';
    const [country] = await sql<
      { quota: number; n: number }[]
    >`select quota,(select count(*)::int from editorial_events where scope=${scope()} and country_code=${row.country_code} and published_at is not null and merged_into is null) as n from editorial_countries where code=${row.country_code} and enabled`;
    if (!country || country.n >= country.quota) return 'cycle_complete';
    await sql`update editorial_events set status='published',published_at=now(),updated_at=now() where id=${id}`;
    return null;
  } finally {
    await conn`select pg_advisory_unlock(hashtext(${lock}))`;
    conn.release();
  }
}

export async function updateEditorialText(
  id: string,
  translations: Record<string, unknown>,
  category: string,
  topic: string,
) {
  const generated: GeneratedEditorial = validateEditorial(
    { category, topic, translations },
    Object.keys(translations),
  );
  if (!generated.translations.en) throw new Error('english_required');
  return sql<
    EditorialEvent[]
  >`update editorial_events set translations=${sql.json(generated.translations as never)},category=${category},topic=${topic},updated_at=now()
    where id=${id} and scope=${scope()} and merged_into is null returning id`;
}
