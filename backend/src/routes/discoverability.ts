import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { config } from '../config';
import { sql } from '../db';
import { isAdmin } from '../lib/orgs';
import { readDiscoveryEntity } from '../lib/discovery-entity';
import { probeDiscoveryAccess } from '../lib/discovery-access';
import {
  claimDiscoveryPublication,
  completeDiscoveryPublication,
  failDiscoveryPublication,
  deliverDiscoveryIndexNow,
} from '../lib/discovery-publication';
import {
  discoveryAnswers,
  type DiscoveryDocument,
  type DiscoveryKind,
} from '../shared/discoverability';
import {
  citationUrl,
  compareDiscoveryFacts,
  discoveryQueries,
  discoveryMetrics,
  DISCOVERY_SURFACES,
  type DiscoveryObservation,
} from '../shared/discovery-evaluation';
import crawlers from '../shared/discovery-crawlers.json';

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const KINDS = ['organization', 'queue', 'event'];
const sensitive = /(?:manage_?token|recovery_?code|access_?token|api_?key|password)\s*[=:]/i;
type Run = {
  id: string;
  organization_id: string;
  expected_document: DiscoveryDocument;
  queries: { id: string; group: string; text: string }[];
  surfaces: string[];
  reference_domains: string[];
  publication_id: string | null;
};

export async function discoverabilityRoutes(app: FastifyInstance) {
  const allowed = async (organizationId: string, userId: string) => {
    const [org] = await sql`select owner_id from organizations where id=${organizationId}`;
    return org?.owner_id === userId || (await isAdmin(userId));
  };
  const observations = async (run: Run) => {
    const rows =
      await sql`select query_id as "queryId",surface,product_version as "productVersion",observed_at as "observedAt",outcome,answer_text as "answerText",citations,brand_mentioned as "brandMentioned",fact_checks as "factChecks" from discovery_observations where run_id=${run.id} order by recorded_at`;
    const result = rows as unknown as (DiscoveryObservation & { queryId: string })[];
    return {
      observations: rows,
      metrics: discoveryMetrics(
        result,
        run.queries.length * run.surfaces.length,
        new URL(run.expected_document.url).origin,
        run.reference_domains,
        run.expected_document.url,
      ),
      bySurface: Object.fromEntries(
        run.surfaces.map((surface) => [
          surface,
          discoveryMetrics(
            result.filter((row) => row.surface === surface),
            run.queries.length,
            new URL(run.expected_document.url).origin,
            run.reference_domains,
            run.expected_document.url,
          ),
        ]),
      ),
      byGroup: Object.fromEntries(
        ['branded', 'discovery', 'extraction'].map((group) => {
          const ids = new Set(
            run.queries.filter((query) => query.group === group).map((query) => query.id),
          );
          return [
            group,
            discoveryMetrics(
              result.filter((row) => ids.has(row.queryId)),
              ids.size * run.surfaces.length,
              new URL(run.expected_document.url).origin,
              run.reference_domains,
              run.expected_document.url,
            ),
          ];
        }),
      ),
    };
  };

  app.get<{ Params: { kind: string; id: string }; Querystring: { locale?: string } }>(
    '/api/discoverability/:kind/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { kind, id } = request.params,
        locale = request.query.locale ?? 'en';
      if (
        !KINDS.includes(kind) ||
        !UUID.test(id) ||
        !/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(locale)
      )
        return reply.code(400).send({ error: 'invalid_page' });
      const record = await readDiscoveryEntity(
        kind as DiscoveryKind,
        id,
        locale,
        config.discovery.siteUrl || config.appWebUrl,
      );
      if (!record) return reply.code(404).send({ error: 'not_found' });
      if (record.ownerId !== request.userId && !(await isAdmin(request.userId)))
        return reply.code(403).send({ error: 'forbidden' });
      const [latest] =
        await sql`select id,verified_at,manifest from discovery_publications where status='deployed' order by verified_at desc limit 1`;
      const published = latest?.manifest?.pages?.find(
        (page: { document?: DiscoveryDocument }) =>
          page.document?.kind === kind &&
          page.document.id === id &&
          page.document.locale === locale,
      );
      const [pending] =
        await sql`select count(*)::int as count from discovery_changes where processed_at is null and (organization_id=${record.organizationId} or kind='system')`;
      const runs = record.organizationId
        ? await sql`select id,created_at as "createdAt",publication_id as "publicationId" from discovery_runs where organization_id=${record.organizationId} and kind=${kind} and entity_id=${id} and locale=${locale} order by created_at desc limit 20`
        : [];
      const [attempt] =
        await sql`select status from discovery_publications order by created_at desc limit 1`;
      const channelChecks = latest
        ? await sql`select provider_id,access,checked_at from discovery_channel_checks where publication_id=${latest.id}`
        : [];
      const related: { kind: string; id: string; title: string }[] =
        kind === 'queue'
          ? await sql<
              { kind: string; id: string; title: string }[]
            >`select 'event' as kind,id,starts_at::text as title from attendance_occurrences where queue_id=${id} and ends_at>now() order by starts_at limit 30`
          : [];
      if (record.organizationId && kind !== 'organization')
        related.unshift({ kind: 'organization', id: record.organizationId, title: 'organization' });
      return {
        document: record.document,
        answers: discoveryAnswers(record.document),
        publication: {
          state: !config.discovery.enabled
            ? 'not_configured'
            : published &&
                !pending.count &&
                JSON.stringify(published.document) === JSON.stringify(record.document)
              ? 'deployed'
              : attempt?.status === 'failed'
                ? 'failed'
                : attempt?.status === 'building'
                  ? 'building'
                  : 'pending',
          verifiedAt: published ? latest?.verified_at : null,
          id: published ? latest?.id : null,
        },
        channels: crawlers.providers.map((provider) => ({
          ...provider,
          access:
            channelChecks.find((check) => check.provider_id === provider.id)?.access ??
            'unverified',
          checkedAt:
            channelChecks.find((check) => check.provider_id === provider.id)?.checked_at ?? null,
          verifiedCrawlObserved: false,
        })),
        runs,
        related,
      };
    },
  );

  app.post<{
    Params: { kind: string; id: string };
    Body: {
      locale?: string;
      surfaces?: string[];
      referenceDomains?: string[];
      previousRunId?: string;
      discoveryTopic?: string;
    };
  }>(
    '/api/discoverability/:kind/:id/runs',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { kind, id } = request.params,
        body = request.body ?? {},
        locale = body.locale ?? 'en';
      if (
        !KINDS.includes(kind) ||
        !UUID.test(id) ||
        !/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(locale)
      )
        return reply.code(400).send({ error: 'invalid_page' });
      const record = await readDiscoveryEntity(
        kind as DiscoveryKind,
        id,
        locale,
        config.discovery.siteUrl || config.appWebUrl,
      );
      if (!record || !record.organizationId) return reply.code(404).send({ error: 'not_found' });
      if (record.ownerId !== request.userId && !(await isAdmin(request.userId)))
        return reply.code(403).send({ error: 'forbidden' });
      if (!record.document.eligible) return reply.code(409).send({ error: 'page_not_ready' });
      const surfaces = body.surfaces ?? ['chatgpt-search', 'claude-search', 'perplexity'];
      const references = body.referenceDomains ?? [];
      if (
        (body.discoveryTopic !== undefined &&
          (typeof body.discoveryTopic !== 'string' ||
            body.discoveryTopic.length > 180 ||
            /[\r\n<>]/.test(body.discoveryTopic))) ||
        !Array.isArray(surfaces) ||
        !surfaces.length ||
        surfaces.length > 7 ||
        new Set(surfaces).size !== surfaces.length ||
        surfaces.some((surface) => !(DISCOVERY_SURFACES as readonly string[]).includes(surface)) ||
        !Array.isArray(references) ||
        references.length > 20 ||
        references.some(
          (domain) => typeof domain !== 'string' || !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(domain),
        )
      )
        return reply.code(400).send({ error: 'invalid_sample' });
      const [publication] =
        await sql`select id,manifest from discovery_publications where status='deployed' order by verified_at desc limit 1`;
      const publishedDocument = publication?.manifest?.pages?.find(
        (page: { document?: DiscoveryDocument }) => page.document?.url === record.document.url,
      )?.document;
      const expectedDocument = publishedDocument ?? record.document;
      let queries = discoveryQueries(expectedDocument, body.discoveryTopic);
      if (body.previousRunId) {
        if (!UUID.test(body.previousRunId))
          return reply.code(400).send({ error: 'invalid_previous_run' });
        const [previous] = await sql<
          Run[]
        >`select * from discovery_runs where id=${body.previousRunId}`;
        if (
          !previous ||
          previous.organization_id !== record.organizationId ||
          previous.expected_document.id !== id ||
          previous.expected_document.kind !== kind ||
          previous.expected_document.locale !== locale
        )
          return reply.code(400).send({ error: 'invalid_previous_run' });
        queries = previous.queries as ReturnType<typeof discoveryQueries>;
        if (
          JSON.stringify(previous.surfaces) !== JSON.stringify(surfaces) ||
          JSON.stringify(previous.reference_domains) !== JSON.stringify(references)
        )
          return reply.code(400).send({ error: 'sample_must_match' });
      }
      if (queries.some((query) => sensitive.test(query.text)))
        return reply.code(400).send({ error: 'sensitive_content' });
      const [run] =
        await sql`insert into discovery_runs(organization_id,kind,entity_id,locale,created_by,previous_run_id,publication_id,expected_document,queries,surfaces,reference_domains)
      values(${record.organizationId},${kind},${id},${locale},${request.userId},${body.previousRunId ?? null},${publishedDocument ? publication.id : null},${sql.json(expectedDocument)},${sql.json(queries)},${surfaces},${references.map((domain) => domain.toLowerCase())}) returning *`;
      return { run, source: publishedDocument ? 'verified-publication' : 'unpublished-snapshot' };
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/discoverability/runs/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!UUID.test(request.params.id)) return reply.code(400).send({ error: 'invalid_run' });
      const [run] = await sql<Run[]>`select * from discovery_runs where id=${request.params.id}`;
      if (!run) return reply.code(404).send({ error: 'not_found' });
      if (!(await allowed(run.organization_id, request.userId)))
        return reply.code(403).send({ error: 'forbidden' });
      return { run, ...(await observations(run)) };
    },
  );

  app.post<{
    Params: { id: string };
    Body: {
      queryId?: string;
      surface?: string;
      productVersion?: string;
      observedAt?: string;
      outcome?: string;
      answerText?: string;
      citations?: string[];
      brandMentioned?: boolean;
      assertedFacts?: { key: string; value: string }[];
    };
  }>(
    '/api/discoverability/runs/:id/observations',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!UUID.test(request.params.id)) return reply.code(400).send({ error: 'invalid_run' });
      const [run] = await sql<Run[]>`select * from discovery_runs where id=${request.params.id}`;
      if (!run) return reply.code(404).send({ error: 'not_found' });
      if (!(await allowed(run.organization_id, request.userId)))
        return reply.code(403).send({ error: 'forbidden' });
      const body = request.body ?? {},
        outcome = body.outcome ?? 'answer';
      if (
        !run.queries.some((query) => query.id === body.queryId) ||
        !run.surfaces.includes(body.surface ?? '') ||
        !['answer', 'unavailable', 'error'].includes(outcome) ||
        typeof body.observedAt !== 'string' ||
        !Number.isFinite(Date.parse(body.observedAt)) ||
        Date.parse(body.observedAt) > Date.now() + 60_000 ||
        (body.answerText !== undefined &&
          (typeof body.answerText !== 'string' || body.answerText.length > 20_000)) ||
        (body.productVersion !== undefined &&
          (typeof body.productVersion !== 'string' || body.productVersion.length > 100))
      )
        return reply.code(400).send({ error: 'invalid_observation' });
      const citations = body.citations ?? [],
        asserted = body.assertedFacts ?? [];
      if (
        !Array.isArray(citations) ||
        citations.length > 50 ||
        citations.some(
          (url) => typeof url !== 'string' || url.length > 2048 || !citationUrl(url),
        ) ||
        !Array.isArray(asserted) ||
        asserted.length > 20 ||
        new Set(asserted.map((fact) => fact?.key)).size !== asserted.length ||
        asserted.some(
          (fact) =>
            !fact ||
            typeof fact.key !== 'string' ||
            typeof fact.value !== 'string' ||
            fact.value.length > 2000,
        ) ||
        (body.brandMentioned !== undefined && typeof body.brandMentioned !== 'boolean')
      )
        return reply.code(400).send({ error: 'invalid_observation' });
      if (sensitive.test(JSON.stringify(body)))
        return reply.code(400).send({ error: 'sensitive_content' });
      if (
        outcome !== 'answer' &&
        (body.answerText ||
          citations.length ||
          asserted.length ||
          body.brandMentioned !== undefined)
      )
        return reply.code(400).send({ error: 'invalid_observation' });
      let checks;
      try {
        checks = compareDiscoveryFacts(run.expected_document, asserted);
      } catch {
        return reply.code(400).send({ error: 'unknown_fact' });
      }
      const inserted =
        await sql`insert into discovery_observations(run_id,query_id,surface,product_version,observed_at,outcome,answer_text,citations,brand_mentioned,fact_checks)
      values(${run.id},${body.queryId!},${body.surface!},${body.productVersion ?? null},${body.observedAt!},${outcome},${body.answerText ?? null},${[...new Set(citations.map((url) => citationUrl(url)!))]},${body.brandMentioned ?? null},${sql.json(checks)}) on conflict do nothing returning id`;
      if (!inserted.length) return reply.code(409).send({ error: 'observation_already_recorded' });
      return { id: inserted[0].id, ...(await observations(run)) };
    },
  );

  app.get('/api/admin/discoverability', { preHandler: app.requireAuth }, async (request, reply) => {
    if (!(await isAdmin(request.userId))) return reply.code(403).send({ error: 'forbidden' });
    const publications =
      await sql`select id,status,last_action as action,created_at as "createdAt",verified_at as "verifiedAt",error_code as "errorCode" from discovery_publications order by created_at desc limit 20`;
    const [queue] =
      await sql`select count(*)::int as pending,min(created_at) as "oldestAt",count(*) filter(where priority)::int as urgent from discovery_changes where processed_at is null`;
    const [delivery] =
      await sql`select count(*) filter(where sent_at is null)::int as pending,count(*) filter(where sent_at is not null)::int as accepted from discovery_indexnow`;
    const checks =
      await sql`select provider_id as "providerId",access,checked_at as "checkedAt",method from discovery_channel_checks where publication_id=(select id from discovery_publications where status='deployed' order by verified_at desc limit 1) order by checked_at desc limit 30`;
    return {
      configured: config.discovery.enabled,
      crawlers,
      publications,
      queue,
      indexNow: delivery,
      checks,
    };
  });

  app.post(
    '/api/admin/discoverability/probe',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) return reply.code(403).send({ error: 'forbidden' });
      if (!config.discovery.enabled || !config.discovery.siteUrl)
        return reply.code(409).send({ error: 'publication_not_configured' });
      try {
        return { checks: await probeDiscoveryAccess(config.discovery.siteUrl) };
      } catch {
        return reply.code(409).send({ error: 'probe_unavailable' });
      }
    },
  );

  app.post<{
    Params: { action: string };
    Body: { id?: string; reconcile?: boolean; force?: boolean };
  }>('/api/internal/discoverability/:action', async (request, reply) => {
    const received = request.headers.authorization?.replace(/^Bearer /, '') ?? '',
      secret = config.discovery.workerToken;
    if (
      !secret ||
      Buffer.byteLength(received) !== Buffer.byteLength(secret) ||
      !timingSafeEqual(Buffer.from(received), Buffer.from(secret))
    )
      return reply.code(401).send({ error: 'unauthorized' });
    if (!config.discovery.enabled || !config.discovery.siteUrl)
      return reply.code(503).send({ error: 'publication_not_configured' });
    const { action } = request.params;
    if (action === 'claim')
      return {
        publication: await claimDiscoveryPublication(
          request.body?.reconcile === true,
          request.body?.force === true,
        ),
      };
    if (action === 'notify')
      return deliverDiscoveryIndexNow(config.discovery.siteUrl, config.discovery.indexNowKey);
    const id = request.body?.id;
    if (!id || !UUID.test(id)) return reply.code(400).send({ error: 'invalid_publication' });
    if (action === 'fail') {
      await failDiscoveryPublication(id);
      return { status: 'failed' };
    }
    if (action === 'complete' || action === 'rollback') {
      try {
        return await completeDiscoveryPublication(
          id,
          config.discovery.siteUrl,
          fetch,
          action === 'rollback' ? 'rollback' : 'publish',
        );
      } catch {
        return reply.code(409).send({ error: 'publication_verification_failed' });
      }
    }
    return reply.code(404).send({ error: 'not_found' });
  });
}
