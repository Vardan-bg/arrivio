import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import {
  getLanguageResource,
  listLanguageResources,
  publishAll,
  publishLanguage,
  saveLanguageResource,
  unpublishLanguage,
} from '../lib/locales';
import { isAdmin } from '../lib/orgs';
import {
  deleteLocaleTranslationCache,
  saveLocaleTranslationCache,
} from '../lib/translationCache';
import { AI_LOCALES_PURPOSE } from '../lib/aiJobs';
import {
  flattenLocale,
  isTranslatableLeaf,
  partialLocale,
  pathKey,
  pathString,
  placeholdersMatch,
  readEnglishLocale,
  scriptIssue,
  type LocaleJson,
} from '../lib/translate';

/** Write one leaf (dot-path segments) into a cloned locale JSON draft. */
function setLeafValue(node: LocaleJson, path: string[], value: string): void {
  let current: Record<string, unknown> = node;
  for (let index = 0; index < path.length - 1; index++) {
    const segment = path[index];
    const child = current[segment];
    if (typeof child !== 'object' || child === null || Array.isArray(child)) {
      current[segment] = {};
    }
    current = current[segment] as Record<string, unknown>;
  }
  current[path[path.length - 1]] = value;
}

/** Remove one leaf from a cloned locale JSON draft, pruning empty parents. */
function deleteLeafValue(node: LocaleJson, path: string[]): boolean {
  const stack: Record<string, unknown>[] = [node];
  let current: Record<string, unknown> = node;
  for (let index = 0; index < path.length - 1; index++) {
    const child = current[path[index]];
    if (typeof child !== 'object' || child === null || Array.isArray(child)) return false;
    current = child as Record<string, unknown>;
    stack.push(current);
  }
  if (typeof current[path[path.length - 1]] !== 'string') return false;
  delete current[path[path.length - 1]];
  for (let index = stack.length - 1; index > 0; index--) {
    const child = stack[index];
    if (Object.keys(child).length > 0) break;
    delete stack[index - 1][path[index - 1]];
  }
  return true;
}

type SourceLeaves = ReturnType<typeof sourceTranslatableLeaves>;

function sourceTranslatableLeaves() {
  return flattenLocale(readEnglishLocale()).filter(isTranslatableLeaf);
}

/** Draft coverage of one language against the English source (single source of
 *  truth for both the manager row and the Fix dialog, so their counts can
 *  never disagree). */
function coverageOf(sourceLeaves: SourceLeaves, data: unknown) {
  const values =
    data && typeof data === 'object' && !Array.isArray(data)
      ? new Map(
          flattenLocale(data as LocaleJson).map((leaf) => [pathKey(leaf.path), leaf.value]),
        )
      : new Map<string, unknown>();
  return {
    values,
    translated: sourceLeaves.filter(
      (leaf) => typeof values.get(pathKey(leaf.path)) === 'string',
    ).length,
    total: sourceLeaves.length,
  };
}

/**
 * Admin-only UI locale publishing. The generated locale JSON is saved to PG
 * (draft, source of truth), then published as a versioned public object in the
 * `locales` Storage bucket + a refreshed manifest (delivery). The app and the
 * static SEO export both read from Storage.
 */
export async function localeRoutes(app: FastifyInstance) {
  /** Draft state for every stored language (drives the admin panel). */
  app.get(
    '/api/admin/language-resources',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      return { resources: await listLanguageResources() };
    },
  );

  /** One stored draft including its data, plus the Fix-dialog view of it:
   *  missing keys with their English source, manually pinned entries (with
   *  their source for editing), the coverage counts and the still-unresolved
   *  rejected candidates from the latest translation job — all computed here
   *  against the English source so the dialog and the manager row always show
   *  the same numbers. */
  app.get<{ Params: { code: string } }>(
    '/api/admin/language-resources/:code',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const resource = await getLanguageResource(request.params.code);
      const sourceLeaves = sourceTranslatableLeaves();
      const noDraft = {
        resource: null,
        missing: sourceLeaves.map((leaf) => ({ key: pathString(leaf.path), source: leaf.value })),
        manual: [],
        failed: [],
        translated: 0,
        total: sourceLeaves.length,
      };
      if (!resource) {
        // No draft yet is a normal case for the Fix dialog: everything is
        // missing, the first fix creates a sparse draft.
        return noDraft;
      }
      const { values, translated, total } = coverageOf(sourceLeaves, resource.data);
      const missing = sourceLeaves
        .filter((leaf) => typeof values.get(pathKey(leaf.path)) !== 'string')
        .map((leaf) => ({ key: pathString(leaf.path), source: leaf.value }));
      const missingKeys = new Set(missing.map((entry) => entry.key));
      const manualRows = await sql<{ context_key: string }[]>`
        select context_key from locale_translation_cache
        where locale = ${request.params.code} and provider = 'manual'
        order by context_key`;
      const manual = manualRows
        .map((row) => {
          const leaf = sourceLeaves.find((candidate) => pathString(candidate.path) === row.context_key);
          const value = leaf ? values.get(pathKey(leaf.path)) : undefined;
          return typeof value === 'string' && leaf
            ? { key: row.context_key, value, source: leaf.value }
            : null;
        })
        .filter((entry): entry is { key: string; value: string; source: string } => entry !== null);
      // Rejected candidates from the latest locale job: offered in the Fix
      // dialog as the editable starting point instead of being discarded.
      // Filtered to keys that are still missing — once a value is saved the
      // entry leaves this list and shows up under `manual` instead. The
      // per-locale checkpoint row is authoritative while/failed; the job
      // result carries the failures of a completed partial run.
      const [job] = await sql<{ id: string; result: unknown }[]>`
        select id, result #> array['progress','failures',${request.params.code}] as result
        from ai_jobs
        where purpose = ${AI_LOCALES_PURPOSE} and input->'locales' ? ${request.params.code}
        order by created_at desc limit 1`;
      let stored = (job?.result ?? {}) as Record<string, unknown>;
      if (job?.id) {
        const [localeCheckpoint] = await sql<{ failures: unknown }[]>`
          select checkpoint -> 'failures' as failures
          from ai_job_checkpoints where job_id = ${job.id} and locale = ${request.params.code}`;
        if (
          localeCheckpoint?.failures &&
          typeof localeCheckpoint.failures === 'object' &&
          !Array.isArray(localeCheckpoint.failures)
        ) {
          stored = localeCheckpoint.failures as Record<string, unknown>;
        }
      }
      const failed = Object.entries(stored)
        .filter(([key]) => missingKeys.has(key))
        .map(([key, failure]) => ({
          key,
          issue: typeof (failure as { issue?: unknown }).issue === 'string'
            ? (failure as { issue: string }).issue
            : 'rejected',
          previous:
            typeof (failure as { previous?: unknown }).previous === 'string'
              ? (failure as { previous: string }).previous
              : null,
        }))
        .sort((a, b) => a.key.localeCompare(b.key))
        .slice(0, 200);
      return { resource, missing, manual, failed, translated, total };
    },
  );

  app.put<{ Params: { code: string }; Body: { resources?: unknown } }>(
    '/api/admin/language-resources/:code',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const { code } = request.params;
      const resources = request.body?.resources;
      if (!resources || typeof resources !== 'object' || Array.isArray(resources)) {
        return reply.code(400).send({ error: 'resources_required' });
      }
      const [lang] = await sql<{ code: string }[]>`
        select code from languages where code = ${code}`;
      if (!lang) return reply.code(404).send({ error: 'unknown_language' });

      const version = await saveLanguageResource(code, resources, request.userId);
      return { ok: true, version };
    },
  );

  /**
   * Manual fix of one untranslated UI string, straight from the diagnostics
   * panel. Placeholder integrity is enforced against the English source; a
   * script/latin-leak finding is reported as `overridable` and the admin
   * confirms with `allowIssues: true` (heuristic guards false-positive on
   * brand terms the static allowlist does not know yet). Writes the value
   * into the PG draft (bumping its content-hash version) and records it in
   * `locale_translation_cache` with provider 'manual' so the next generation
   * takes it without any provider call. Publishing is untouched — the fix
   * reaches the app on "Publish".
   */
  app.put<{
    Params: { code: string };
    Body: { key?: unknown; value?: unknown; allowIssues?: unknown };
  }>(
    '/api/admin/language-resources/:code/entry',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const { code } = request.params;
      const key = typeof request.body?.key === 'string' ? request.body.key.trim() : '';
      const value = typeof request.body?.value === 'string' ? request.body.value : '';
      const allowIssues = request.body?.allowIssues === true;
      if (!key || key.length > 300) return reply.code(400).send({ error: 'key_required' });
      if (!value.trim()) return reply.code(400).send({ error: 'value_required' });
      const [lang] = await sql<{ code: string }[]>`
        select code from languages where code = ${code}`;
      if (!lang) return reply.code(404).send({ error: 'unknown_language' });

      const source = readEnglishLocale();
      const leaf = flattenLocale(source)
        .filter(isTranslatableLeaf)
        .find((candidate) => pathString(candidate.path) === key);
      if (!leaf) return reply.code(400).send({ error: 'unknown_key' });

      // Placeholder integrity is a hard fail (i18next breaks at runtime). A
      // script/latin-leak finding is a heuristic an admin may override — the
      // dialog re-sends with allowIssues after showing the warning. Manual
      // cache rows skip the script check on load, so the override sticks.
      if (!placeholdersMatch(leaf.value, value)) {
        return reply.code(400).send({ error: 'invalid_translation', issue: 'changed placeholders' });
      }
      const issue = scriptIssue(value, code, leaf.value);
      if (issue && !allowIssues) {
        return reply.code(400).send({ error: 'invalid_translation', issue, overridable: true });
      }

      const existing = await getLanguageResource(code);
      const hasDraft =
        existing?.data && typeof existing.data === 'object' && !Array.isArray(existing.data);
      const draft: LocaleJson = hasDraft
        ? structuredClone(existing!.data as LocaleJson)
        : // No draft yet: a sparse one-key draft, so the admin counts only
          // what is actually translated (a full English clone would).
          partialLocale(source, new Map([[pathKey(leaf.path), value]]));
      if (hasDraft) setLeafValue(draft, leaf.path, value);
      await saveLanguageResource(code, draft, request.userId);
      await saveLocaleTranslationCache(
        code,
        [{ key: pathString(leaf.path), source: leaf.value, translated: value }],
        'manual',
        null,
      );

      const coverage = coverageOf(sourceTranslatableLeaves(), draft);
      return { ok: true, translated: coverage.translated, total: coverage.total };
    },
  );

  /**
   * Un-fix one manually pinned string: removes the leaf from the PG draft and
   * purges its `locale_translation_cache` row(s) — without the purge the next
   * generation would reuse the manual value from the cache and never
   * re-translate the string. The key then reappears in the Fix dialog's
   * missing list. Idempotent: absent draft leaf / cache row is not an error.
   */
  app.delete<{ Params: { code: string }; Body: { key?: unknown } }>(
    '/api/admin/language-resources/:code/entry',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const { code } = request.params;
      const key = typeof request.body?.key === 'string' ? request.body.key.trim() : '';
      if (!key || key.length > 300) return reply.code(400).send({ error: 'key_required' });
      const [lang] = await sql<{ code: string }[]>`
        select code from languages where code = ${code}`;
      if (!lang) return reply.code(404).send({ error: 'unknown_language' });

      const sourceLeaves = sourceTranslatableLeaves();
      const leaf = sourceLeaves.find((candidate) => pathString(candidate.path) === key);
      if (!leaf) return reply.code(400).send({ error: 'unknown_key' });

      const existing = await getLanguageResource(code);
      let draft: unknown = existing?.data;
      if (draft && typeof draft === 'object' && !Array.isArray(draft)) {
        const next = structuredClone(draft as LocaleJson);
        if (deleteLeafValue(next, leaf.path)) {
          draft = next;
          await saveLanguageResource(code, next, request.userId);
        }
      }
      await deleteLocaleTranslationCache(code, key);

      const coverage = coverageOf(sourceLeaves, draft);
      return { ok: true, translated: coverage.translated, total: coverage.total };
    },
  );

  app.post<{ Params: { code: string } }>(
    '/api/admin/language-resources/:code/publish',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const [language] = await sql<{ enabled: boolean }[]>`
        select enabled from languages where code = ${request.params.code}`;
      if (!language) return reply.code(404).send({ error: 'unknown_language' });
      if (!language.enabled) return reply.code(409).send({ error: 'language_disabled' });
      try {
        await publishLanguage(request.params.code);
      } catch (err) {
        request.log.error(err);
        return reply.code(502).send({ error: 'publish_failed' });
      }
      return { ok: true };
    },
  );

  app.post<{ Params: { code: string } }>(
    '/api/admin/language-resources/:code/unpublish',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      try {
        await unpublishLanguage(request.params.code);
      } catch (err) {
        request.log.error(err);
        return reply.code(502).send({ error: 'unpublish_failed' });
      }
      return { ok: true };
    },
  );

  app.post<{ Body: { codes?: unknown } }>(
    '/api/admin/language-resources/publish-all',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const raw = request.body?.codes;
      const codes = Array.isArray(raw)
        ? raw.filter((code): code is string => typeof code === 'string' && code.trim() !== '')
        : undefined;
      try {
        const published = await publishAll(codes);
        return { ok: true, codes: published };
      } catch (err) {
        request.log.error(err);
        return reply.code(502).send({ error: 'publish_failed' });
      }
    },
  );
}
