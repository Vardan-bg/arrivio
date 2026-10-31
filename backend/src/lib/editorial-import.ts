import {
  readEditorialSource,
  suggestEditorialSources,
  type DiscoverySource,
} from './editorial-discovery';
import {
  halfYearEnd,
  editorialAttemptEstimate,
  editorialNarrativeSentences,
} from '../shared/editorial';
import { randomUUID, createHash } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import type { TransactionSql } from 'postgres';
import { sql } from '../db';
import { config } from '../config';
import { BASE_URLS, chatWithProvider, resolveAiProviders, type AiProvider } from './ai';
import { encryptSecret, decryptSecret } from './attendance-secrets';
import { translateTexts } from './textTranslate';
import { reportHeartbeat } from './heartbeat';
import {
  candidateRejection,
  candidateWarnings,
  editorialTextOverlap,
  identityMarkers,
  sameEditorialEdition,
  namedEditorialYear,
  normalizedUrl,
  EDITORIAL_PROMPT,
  EDITORIAL_VERIFY_PROMPT,
  validateEditorial,
  type GeneratedEditorial,
} from './editorial-content';
import type { EditorialCountry, EditorialEvent, EditorialFacts } from '../shared/editorial';

export type EditorialSettings = {
  enabled: boolean;
  use_system_models: boolean;
  daily_limit: number;
  daily_attempt_limit: number;
  attempts_per_day: number;
  auto_pace: boolean;
  indexing_enabled: boolean;
};
export type EditorialSource = {
  id: string;
  label: string;
  url: string;
  country_code: string | null;
  enabled: boolean;
  kind: DiscoverySource['kind'];
  language_code?: string | null;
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
  >`select enabled,use_system_models,daily_limit,daily_attempt_limit,attempts_per_day,auto_pace,indexing_enabled from editorial_settings where scope=${scope()}`;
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

export async function explainEditorialDuplicate(
  facts: EditorialFacts,
): Promise<{ eventId: string; rule: string; evidence: Record<string, unknown> } | null> {
  const markers = identityMarkers(facts);
  const [match] = await sql<
    { event_id: string }[]
  >`select coalesce(e.merged_into,e.id) as event_id from editorial_identities i join editorial_events e on e.id=i.event_id where i.scope=${scope()} and marker=any(${markers}) limit 1`;
  if (match) {
    const [known] = await sql<
      { facts: EditorialFacts }[]
    >`select facts from editorial_events where id=${match.event_id}`;
    return {
      eventId: match.event_id,
      rule: 'source_identity',
      evidence: {
        matchedTitle: known.facts.title,
        matchedUrl: known.facts.sourceUrl,
        matchedStart: known.facts.start,
        markers: markers.length,
      },
    };
  }
  // Same official title in another source, including a move of date/venue within one edition.
  const start = Date.parse(facts.start),
    namedYear = namedEditorialYear(facts);
  const rows = await sql<
    { id: string; facts: EditorialFacts; translations: EditorialEvent['translations'] }[]
  >`select id,facts,translations from editorial_events where scope=${scope()} and merged_into is null
    and (left(facts->>'start',4)=${facts.start.slice(0, 4)}
      or left(facts->>'start',10) between ${new Date(start - 90 * 86400_000).toISOString().slice(0, 10)} and ${new Date(start + 90 * 86400_000).toISOString().slice(0, 10)}
      or (${namedYear ?? null}::text is not null and facts->>'title' ~ ${`(^|[^0-9])${namedYear ?? '0000'}([^0-9]|$)`}))`;
  for (const row of rows) {
    if (
      [row.facts.title, ...Object.values(row.translations).map((t) => t.title)].some((title) =>
        sameEditorialEdition(facts, { ...row.facts, title }),
      )
    )
      return {
        eventId: row.id,
        rule: 'edition_title',
        evidence: {
          matchedTitle: row.facts.title,
          matchedUrl: row.facts.sourceUrl,
          matchedStart: row.facts.start,
          titleOverlap: editorialTextOverlap(facts.title, row.facts.title, 2),
        },
      };
  }
  return null;
}

export async function findEditorialDuplicate(facts: EditorialFacts): Promise<string | null> {
  return (await explainEditorialDuplicate(facts))?.eventId ?? null;
}

async function recordSource(eventId: string, facts: EditorialFacts) {
  await sql`insert into editorial_event_sources(event_id,url,source_id,raw_facts)
    values(${eventId},${normalizedUrl(facts.sourceUrl)},${facts.sourceId ?? null},${sql.json(facts as never)})
    on conflict(event_id,url) do nothing`;
  for (const marker of identityMarkers(facts))
    await sql`insert into editorial_identities(scope,marker,event_id)
    values(${scope()},${marker},${eventId}) on conflict do nothing`;
}

/** Keep the source title in the source language and fill translated titles/locations per locale. */
export async function localizeEditorialFields(
  facts: EditorialFacts,
  generated: GeneratedEditorial,
  translate: typeof translateTexts = translateTexts,
): Promise<void> {
  const sourceLanguage = facts.sourceLanguage ?? 'en';
  for (const [locale, text] of Object.entries(generated.translations)) {
    if (locale === sourceLanguage) {
      text.title = facts.title.trim();
      for (const field of ['address', 'city'] as const) {
        if (facts[field]?.trim() && !text[field]?.trim()) text[field] = facts[field]!.trim();
      }
      continue;
    }
    const missing: ('title' | 'address' | 'city')[] = [];
    if (facts.title.trim() && text.title.trim() === facts.title.trim()) missing.push('title');
    for (const field of ['address', 'city'] as const) {
      if (facts[field]?.trim() && !text[field]?.trim()) missing.push(field);
    }
    if (!missing.length) continue;
    try {
      const translated = await translate(
        missing.map((field) => facts[field]!.trim()),
        sourceLanguage,
        locale,
      );
      if (translated?.values.length === missing.length)
        missing.forEach((field, index) => {
          const value = translated.values[index]?.trim();
          if (value) text[field] = value;
        });
    } catch {
      /* Display falls back to the source facts if translation is unavailable. */
    }
  }
}

export async function generateEditorial(
  facts: EditorialFacts,
  locales: string[],
  providers: AiProvider[],
) {
  const recent = await sql<
    { translations: EditorialEvent['translations'] }[]
  >`select translations from editorial_events where scope=${scope()} and status='published' order by published_at desc limit 20`;
  let phase = 'editorial_provider_unavailable';
  let rejectedAssertions: string[] = [];
  const sparseSource = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(
    facts.description,
  )
    ? Array.from(facts.description).length < 80
    : facts.description.split(/\s+/).length < 25;
  for (const provider of providers) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        phase = 'editorial_provider_unavailable';
        const result = await chatWithProvider(provider, {
          json: true,
          timeoutMs: 45_000,
          maxTokens: Math.max(2500, locales.length * 600),
          temperature: 0.2,
          messages: [
            { role: 'system', content: EDITORIAL_PROMPT },
            {
              role: 'user',
              content: JSON.stringify({
                facts,
                locales,
                sparseSource,
                recentOpenings: Object.fromEntries(
                  locales.map((locale) => [
                    locale,
                    recent
                      .slice(0, 4)
                      .map((row) => row.translations[locale]?.sentences[0])
                      .filter(Boolean),
                  ]),
                ),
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
        // English is always generated; do not rely on a model's own style verdict alone.
        if (!/\b(?:I|me|my|mine)\b/i.test(generated.translations.en?.sentences[0] ?? '')) {
          rejectedAssertions = [
            'Rewrite the introduction itself in the first person. In English use I or my naturally (for example I am curious about). Do not leave an impersonal introduction and put the first person only in why. Preserve the known facts and apply the same author voice naturally to every translation.',
          ];
          throw new Error('missing_first_person_introduction');
        }
        // A short open-data label is not enough evidence for route/program highlights.
        if (sparseSource && Object.values(generated.translations).some((text) => text.highlights)) {
          rejectedAssertions = [
            'Sparse source: write a complete first-person paragraph of 2–3 sentences using only the known title, country, date and any supplied description, plus your personal reflection or recommendation. Omit highlights. Do not infer a route, program or landscapes.',
          ];
          throw new Error('sparse_source_expansion');
        }
        for (const [locale, text] of Object.entries(generated.translations)) {
          const narrative = editorialNarrativeSentences(text, locale);
          if (narrative.length < 2) {
            rejectedAssertions = [
              'Write 2–3 sentences TOTAL for the complete description: a first-person introduction and a personal reflection or reader recommendation. Put the whole paragraph in sentences; do not return only a date announcement. Sparse facts still allow a personal reaction without inventing details.',
            ];
            throw new Error('missing_editorial_context');
          }
          text.sentences = narrative;
          // Accept legacy model responses, but store one complete narrative for new articles.
          delete text.why;
          delete text.audience;
          delete text.highlights;
        }
        await localizeEditorialFields(facts, generated);
        const copyOverlap = sparseSource
          ? 0
          : Math.max(
              ...Object.values(generated.translations).map((text) =>
                editorialTextOverlap(text.sentences.join(' '), facts.description),
              ),
            );
        const repeatedOpinion = Object.entries(generated.translations).some(([locale, text]) =>
          recent.some(
            (row) =>
              editorialTextOverlap(
                text.sentences[1] ?? '',
                row.translations[locale]?.why ?? row.translations[locale]?.sentences[1] ?? '',
                3,
              ) >= 0.8,
          ),
        );
        if (copyOverlap >= 0.8 || repeatedOpinion) {
          rejectedAssertions = [
            'Rewrite copied/repeated phrasing. Preserve every verified fact, but use your own concise wording and a different first-person author observation. Do not invent details to become different.',
          ];
          throw new Error('repeated_editorial_wording');
        }
        phase = 'editorial_verifier_unavailable';
        const others = providers.filter((p) => p.id !== provider.id || p.model !== provider.model);
        let review: Awaited<ReturnType<typeof chatWithProvider>> | undefined;
        for (const reviewer of (others.length ? others : [provider]).slice(0, 2)) {
          try {
            review = await chatWithProvider(reviewer, {
              json: true,
              timeoutMs: 45_000,
              maxTokens: 1000,
              temperature: 0,
              messages: [
                { role: 'system', content: EDITORIAL_VERIFY_PROMPT },
                { role: 'user', content: JSON.stringify({ facts, candidate: generated }) },
              ],
            });
            break;
          } catch {
            /* A provider outage can try another reviewer; a negative verdict cannot. */
          }
        }
        if (!review) throw new Error('review_unavailable');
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
          usage: {
            generation: result.usage,
            verification: review.usage,
            verificationProvider: review.provider,
            verificationModel: review.model,
          },
          quality: { sourcePhraseOverlap: copyOverlap, comparedRecentArticles: recent.length },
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
            `Fix the JSON validation failure: ${error.message}. Use the exact requested locales, enum values and field types. Return the WHOLE description as 2–3 first-person sentences, one sentence per array entry, including the personal reflection/recommendation.`,
          ];
        }
        /* never expose provider response bodies or keys in run logs */
      }
    }
  }
  throw new Error(phase);
}

export type EditorialCycle = { id: string; starts_on: string; ends_on: string };
export async function currentEditorialCycle(
  today = new Date().toISOString().slice(0, 10),
): Promise<EditorialCycle> {
  const [last] = await sql<
    EditorialCycle[]
  >`select id,starts_on::text,ends_on::text from editorial_cycles where scope=${scope()} order by starts_on desc limit 1`;
  if (last && last.ends_on > today) return last;
  let start = last?.ends_on ?? today;
  while (halfYearEnd(start) <= today) start = halfYearEnd(start);
  await sql`insert into editorial_cycles(scope,starts_on,ends_on) values(${scope()},${start},${halfYearEnd(start)}) on conflict do nothing`;
  const [cycle] = await sql<
    EditorialCycle[]
  >`select id,starts_on::text,ends_on::text from editorial_cycles where scope=${scope()} and starts_on=${start}::date`;
  return cycle;
}
export async function editorialCountries(cycleId: string): Promise<EditorialCountry[]> {
  return sql<
    EditorialCountry[]
  >`select c.*,(select count(*)::int from editorial_events e where e.scope=${scope()} and e.cycle_id=${cycleId} and e.country_code=c.code and e.published_at is not null and e.merged_into is null) as published_count from editorial_countries c order by c.name`;
}
export async function editorialPace(settings: EditorialSettings, cycle: EditorialCycle) {
  return editorialAttemptEstimate(
    await editorialCountries(cycle.id),
    settings.attempts_per_day,
    cycle.ends_on,
    settings.auto_pace,
  );
}
async function decision(
  runId: string,
  facts: EditorialFacts,
  language: string,
  outcome: string,
  reason: string,
  extra: { matched?: string; eventId?: string; evidence?: Record<string, unknown> } = {},
  db: typeof sql | TransactionSql = sql,
) {
  const [row] =
    await db`insert into editorial_decisions(scope,run_id,country_code,language_code,facts,outcome,reason,matched_event_id,event_id,evidence)
    values(${scope()},${runId},${facts.country},${language},${db.json(facts as never)},${outcome},${reason},${extra.matched ?? null},${extra.eventId ?? null},${db.json((extra.evidence ?? {}) as never)}) returning id`;
  return row.id as string;
}
async function scoreSource(sourceId: string, country: string, language: string, success: boolean) {
  await sql`insert into editorial_source_scores(scope,source_id,country_code,language_code,score,successes,failures,last_attempted_at)
    values(${scope()},${sourceId},${country},${language},${success ? 3 : -1},${success ? 1 : 0},${success ? 0 : 1},now())
    on conflict(scope,source_id,country_code,language_code) do update set score=greatest(-20,least(20,editorial_source_scores.score+${success ? 3 : -1})),successes=editorial_source_scores.successes+${success ? 1 : 0},failures=editorial_source_scores.failures+${success ? 0 : 1},last_attempted_at=now()`;
}
export type EditorialRunResult = {
  status: string;
  reason?: string;
  eventId?: string;
  eventIds?: string[];
  accepted?: number;
};
/** One attempt discovers a bounded batch. Manual previews always create at most one article. */
export async function runEditorialImport(
  options: {
    preview?: boolean;
    country?: string;
    facts?: EditorialFacts;
    allowDuplicate?: boolean;
    decisionId?: string;
    manual?: boolean;
    /** Optional bound for a deliberate manual batch; previews still stop after one candidate. */
    maxArticles?: number;
  } = {},
): Promise<EditorialRunResult> {
  const conn = await sql.reserve(),
    lock = `editorial:${scope()}`;
  const [held] = await conn`select pg_try_advisory_lock(hashtext(${lock})) as acquired`;
  if (!held.acquired) {
    conn.release();
    return { status: 'idle', reason: 'busy' };
  }
  let runId: string | null = null;
  try {
    if (options.decisionId) {
      const [reviewed] =
        await sql`select event_id from editorial_decisions where id=${options.decisionId} and scope=${scope()}`;
      if (reviewed?.event_id)
        return { status: 'draft', eventId: reviewed.event_id, reason: 'already_has_article' };
    }
    const settings = await editorialSettings();
    if (!options.preview && !options.manual && !settings.enabled)
      return { status: 'idle', reason: 'disabled' };
    const providers = await editorialProviders(settings);
    if (!providers.length) return { status: 'idle', reason: 'ai_not_configured' };
    const cycle = await currentEditorialCycle(),
      pace = await editorialPace(settings, cycle);
    const [daily] = await sql<
      { n: number }[]
    >`select count(*)::int as n from editorial_runs where scope=${scope()} and started_at>=(date_trunc('day',now() at time zone 'UTC') at time zone 'UTC')`;
    if (daily.n >= pace.effective) return { status: 'idle', reason: 'attempt_budget' };
    const progress = await editorialCountries(cycle.id);
    const countries = progress.filter(
      (c) =>
        c.enabled &&
        (!options.country || c.code === options.country) &&
        (c.published_count < c.quota || options.allowDuplicate),
    );
    if (!countries.length) return { status: 'idle', reason: 'cycle_complete' };
    const attempted = await sql<
      { country_code: string; language_code: string; last_attempted_at: Date }[]
    >`select country_code,language_code,last_attempted_at from editorial_country_attempts where scope=${scope()} and cycle_id=${cycle.id}`;
    const last = (code: string, language?: string) =>
      Math.max(
        0,
        ...attempted
          .filter((a) => a.country_code === code && (!language || a.language_code === language))
          .map((a) => new Date(a.last_attempted_at).getTime()),
      );
    countries.sort((a, b) => last(a.code) - last(b.code) || a.code.localeCompare(b.code));
    const country = countries[0];
    const available = new Set(
      (await sql<{ code: string }[]>`select code from languages where enabled`).map((l) => l.code),
    );
    const locales = [...new Set(['en', ...country.locales])].filter(
      (l) => l === 'en' || available.has(l),
    );
    const language = [...locales].sort((a, b) => last(country.code, a) - last(country.code, b))[0];
    runId = randomUUID();
    await sql`insert into editorial_runs(id,scope,country_code,language_code,cycle_id,preview) values(${runId},${scope()},${country.code},${language},${cycle.id},${options.preview ?? false})`;
    await sql`insert into editorial_country_attempts(scope,cycle_id,country_code,language_code) values(${scope()},${cycle.id},${country.code},${language}) on conflict(scope,cycle_id,country_code,language_code) do update set last_attempted_at=now()`;
    await sql`update editorial_runs set status='failed',reason='interrupted',finished_at=now() where scope=${scope()} and status='running' and started_at<now()-interval '20 minutes'`;
    const eventIds: string[] = [];
    let searchMs = 0;
    // Stop paying for new copy once this country's target is filled.
    // Existing publications, including any earlier overshoot, are retained.
    const maxEvents = options.preview
      ? 1
      : Math.min(country.quota - country.published_count, options.maxArticles ?? Infinity);
    let checked = 0,
      generationCandidates = 0,
      sourceFailed = false;
    let generationFailure: string | null = null;
    const exhausted = () =>
      checked >= 24 ||
      eventIds.length >= maxEvents ||
      (options.preview === true && generationCandidates >= 1);
    const processFacts = async (facts: EditorialFacts): Promise<boolean> => {
      if (exhausted()) return false;
      checked++;
      const rejection =
        facts.country !== country.code
          ? 'wrong_country'
          : candidateRejection(facts, new Date(), cycle.ends_on);
      if (rejection) {
        await decision(runId!, facts, language, 'skipped', rejection);
        return false;
      }
      const duplicate = await explainEditorialDuplicate(facts);
      if (duplicate && !options.allowDuplicate) {
        await recordSource(duplicate.eventId, facts);
        await decision(runId!, facts, language, 'duplicate', duplicate.rule, {
          matched: duplicate.eventId,
          evidence: duplicate.evidence,
        });
        return false;
      }
      try {
        generationCandidates++;
        const writingStarted = performance.now();
        const outcome = await generateEditorial(facts, locales, providers);
        const timings = {
          search_ms: Math.round(searchMs),
          generation_ms: Math.round(performance.now() - writingStarted),
          search_shared: false,
        };
        const id = randomUUID();
        let publish = false;
        await sql.begin(async (tx) => {
          const [latest] = await tx<
            EditorialSettings[]
          >`select * from editorial_settings where scope=${scope()} for update`;
          const [current] = await tx<
            { enabled: boolean; quota: number }[]
          >`select enabled,quota from editorial_countries where code=${country.code} for update`;
          publish =
            !options.preview && (options.manual === true || latest.enabled) && current.enabled;
          await tx`insert into editorial_events(id,scope,country_code,cycle_id,facts,category,topic,translations,status,warnings,provider,model,usage,verified,published_at,is_indexable)
            values(${id},${scope()},${country.code},${cycle.id},${tx.json({ ...facts, description: '' } as never)},${outcome.generated.category},${outcome.generated.topic},${tx.json(outcome.generated.translations as never)},${publish ? 'published' : 'draft'},${[...candidateWarnings(facts), ...(duplicate ? ['manual_duplicate_override'] : [])]},${outcome.provider},${outcome.model},${tx.json({ ...outcome.usage, timings } as never)},true,${publish ? new Date() : null},${latest.indexing_enabled})`;
          for (const marker of identityMarkers(facts))
            await tx`insert into editorial_identities(scope,marker,event_id) values(${scope()},${marker},${id}) on conflict do nothing`;
          await tx`insert into editorial_event_sources(event_id,url,source_id,raw_facts) values(${id},${normalizedUrl(facts.sourceUrl)},${facts.sourceId ?? null},${tx.json(facts as never)})`;
          if (options.decisionId)
            await tx`update editorial_decisions set event_id=${id} where id=${options.decisionId} and scope=${scope()} and event_id is null`;
          // Publication, accepted audit and durable progress must commit together.
          if (eventIds.length) {
            // Only successful articles share the search cost, not rejected candidates in a listing.
            await tx`update editorial_events set usage=jsonb_set(usage,'{timings,search_shared}','true') where id=any(${[...eventIds, id]})`;
          }
          await decision(
            runId!,
            facts,
            language,
            'accepted',
            duplicate ? 'manual_override' : publish ? 'published' : 'draft',
            {
              eventId: id,
              matched: duplicate?.eventId,
              evidence: { ...outcome.quality, reviewedDecision: options.decisionId ?? null },
            },
            tx,
          );
          await tx`update editorial_runs set accepted_count=${eventIds.length + 1},event_id=coalesce(event_id,${id}) where id=${runId!}`;
        });
        eventIds.push(id);
        return true;
      } catch (error) {
        const reason =
          error instanceof Error && /^editorial_[a-z_]+$/.test(error.message)
            ? error.message
            : 'generation_failed';
        generationFailure = reason;
        await decision(runId!, facts, language, 'failed', reason);
        return true;
      }
    };
    if (options.facts) await processFacts(options.facts);
    else {
      const savedSources = await sql<
        { url: string; enabled: boolean }[]
      >`select url,enabled from editorial_sources where scope=${scope()}`;
      const disabledSources = new Set(
        savedSources.filter((source) => !source.enabled).map((source) => normalizedUrl(source.url)),
      );
      const sources = await sql<
        EditorialSource[]
      >`select s.* from editorial_sources s left join editorial_source_scores r on r.source_id=s.id and r.scope=${scope()} and r.country_code=${country.code} and r.language_code=${language}
        where s.scope=${scope()} and s.enabled and (s.country_code is null or s.country_code=${country.code} or r.source_id is not null) and (s.language_code is null or s.language_code=${language} or s.country_code=${country.code} or r.source_id is not null)
        order by coalesce(r.score,0) desc,r.last_attempted_at asc nulls first,s.country_code nulls first,s.id limit 3`;
      const trySource = async (source: DiscoverySource): Promise<boolean> => {
        if (disabledSources.has(normalizedUrl(source.url))) return false;
        let usable = false;
        try {
          const readSource = async (candidate: DiscoverySource) => {
            const started = performance.now();
            try {
              return await readEditorialSource(
                candidate,
                country,
                language,
                cycle.starts_on,
                cycle.ends_on,
                providers,
              );
            } finally {
              searchMs += performance.now() - started;
            }
          };
          const homepage = new URL('/', source.url).href;
          let batch: EditorialFacts[];
          try {
            batch = await readSource(source);
          } catch (error) {
            if (source.id || normalizedUrl(source.url) === homepage) throw error;
            batch = [];
          }
          // A model may remember the site but guess an obsolete page path.
          // Try its homepage once; the reader follows only observed same-site links.
          if (
            !source.id &&
            !batch.length &&
            normalizedUrl(source.url) !== homepage &&
            !disabledSources.has(normalizedUrl(homepage))
          ) {
            const fallback: DiscoverySource = { ...source, url: homepage, kind: 'html' };
            batch = await readSource(fallback);
            if (batch.length) Object.assign(source, fallback);
          }
          for (const facts of batch) {
            usable = (await processFacts(facts)) || usable;
            if (exhausted()) break;
          }
          if (!source.id && usable) {
            const [saved] =
              await sql`insert into editorial_sources(scope,label,url,kind,country_code,language_code,allow_country_fallback) values(${scope()},${source.label},${source.url},${source.kind},${country.code},${language},false) on conflict(scope,url) do update set enabled=editorial_sources.enabled returning id`;
            source.id = saved.id;
          }
          if (source.id)
            await sql`update editorial_sources set last_checked_at=now(),last_result=${usable ? 'eligible_events' : 'no_unique_events'} where id=${source.id}`;
        } catch {
          sourceFailed = true;
          if (source.id)
            await sql`update editorial_sources set last_checked_at=now(),last_result='source_unavailable_or_disallowed' where id=${source.id}`;
        }
        if (source.id) await scoreSource(source.id, country.code, language, usable);
        return usable;
      };
      for (const source of sources) {
        await trySource(source);
        if (eventIds.length || exhausted()) break;
      }
      if (!eventIds.length && !exhausted()) {
        try {
          const started = performance.now();
          const suggestions = await suggestEditorialSources(
            country,
            language,
            cycle.starts_on,
            cycle.ends_on,
            savedSources.map((s) => s.url),
            providers,
          ).finally(() => {
            searchMs += performance.now() - started;
          });
          for (const source of suggestions) {
            await trySource(source);
            if (eventIds.length || exhausted()) break;
          }
        } catch {
          sourceFailed = true;
        }
      }
    }
    const [published] = await sql<
      { n: number }[]
    >`select count(*)::int as n from editorial_events where id=any(${eventIds}) and status='published'`;
    const status = eventIds.length
      ? published.n
        ? 'published'
        : 'draft'
      : generationFailure
        ? 'failed'
        : 'skipped';
    const reason = eventIds.length
      ? null
      : generationFailure
        ? generationFailure
        : sourceFailed
          ? 'sources_unavailable'
          : 'no_eligible_unique_events';
    await sql`update editorial_runs set status=${status},reason=${reason},event_id=${eventIds[0] ?? null},accepted_count=${eventIds.length},finished_at=now() where id=${runId}`;
    return {
      status,
      ...(reason ? { reason } : {}),
      eventId: eventIds[0],
      eventIds,
      accepted: eventIds.length,
    };
  } catch (error) {
    const reason =
      error instanceof Error && /^editorial_[a-z_]+$/.test(error.message)
        ? error.message
        : 'storage_failed';
    if (runId)
      await sql`update editorial_runs set status='failed',reason=${reason},finished_at=now() where id=${runId}`;
    return { status: 'failed', reason };
  } finally {
    await conn`select pg_advisory_unlock(hashtext(${lock}))`;
    conn.release();
  }
}
let timer: ReturnType<typeof setInterval> | null = null,
  active = false;
export function startEditorialScheduler(log: FastifyBaseLogger) {
  if (timer) return;
  timer = setInterval(() => {
    if (active) return;
    active = true;
    void (async () => {
      let failed = false;
      try {
        const settings = await editorialSettings();
        if (!settings.enabled) return;
        const cycle = await currentEditorialCycle(),
          pace = await editorialPace(settings, cycle);
        const [used] = await sql<
          { n: number }[]
        >`select count(*)::int as n from editorial_runs where scope=${scope()} and started_at>=(date_trunc('day',now() at time zone 'UTC') at time zone 'UTC')`;
        const fraction = (new Date().getUTCHours() * 60 + new Date().getUTCMinutes() + 5) / 1440;
        if (used.n >= Math.max(1, Math.ceil(pace.effective * fraction))) return;
        const result = await runEditorialImport();
        if (result.status !== 'idle')
          log.info(
            { status: result.status, reason: result.reason, accepted: result.accepted },
            'editorial discovery attempt',
          );
      } catch {
        failed = true;
        log.warn('editorial discovery unavailable');
      } finally {
        reportHeartbeat('editorial', failed ? 'fail' : 'ok');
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
/** Kept as a compatibility no-op: published articles are immutable source snapshots. */
export async function refreshEditorialPublication(): Promise<void> {}
export async function publishEditorialDraft(
  id: string,
  changes?: {
    translations?: Record<string, unknown>;
    category?: string;
    topic?: string;
  },
): Promise<string | null> {
  const conn = await sql.reserve(),
    lock = `editorial:${scope()}`;
  const [held] = await conn`select pg_try_advisory_lock(hashtext(${lock})) as acquired`;
  if (!held.acquired) {
    conn.release();
    return 'busy';
  }
  try {
    return await sql.begin(async (tx) => {
      const [event] = await tx<
        (EditorialEvent & { verified: boolean; cycle_id: string })[]
      >`select * from editorial_events where id=${id} and scope=${scope()} and status in ('draft','disabled') and published_at is null and merged_into is null for update`;
      if (!event) return 'not_a_draft';
      if (!event.verified) return 'quality_review_required';
      const [source] = await tx<
        { raw_facts: EditorialFacts }[]
      >`select raw_facts from editorial_event_sources where event_id=${id} limit 1`;
      const cycle = await currentEditorialCycle();
      const rejection =
        event.cycle_id !== cycle.id || !source
          ? 'ineligible'
          : candidateRejection(
              { ...source.raw_facts, ...event.facts, description: source.raw_facts.description },
              new Date(),
              cycle.ends_on,
            );
      // An admin may deliberately publish an event whose date has passed; it stays marked outdated.
      if (rejection && rejection !== 'past') return 'ineligible';
      const outdated = rejection === 'past';
      const [country] =
        await tx`select enabled from editorial_countries where code=${event.country_code} for update`;
      if (!country?.enabled) return 'cycle_complete';
      const translations = changes?.translations ?? event.translations;
      const generated = validateEditorial(
        {
          translations,
          category: changes?.category ?? event.category,
          topic: changes?.topic ?? event.topic,
        },
        Object.keys(translations),
      );
      if (!generated.translations.en) throw new Error('english_required');
      // Hold the row until the visible edits and publication commit together.
      await tx`update editorial_events set translations=${tx.json(generated.translations as never)},category=${generated.category},topic=${generated.topic},status='published',published_at=now(),updated_at=now(),
        warnings=case when ${outdated} and not ('outdated'=any(warnings)) then array_append(warnings,'outdated') else warnings end
        where id=${id}`;
      return null;
    });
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
  >`update editorial_events set translations=${sql.json(generated.translations as never)},category=${category},topic=${topic},updated_at=now() where id=${id} and scope=${scope()} and published_at is null and merged_into is null returning id`;
}
