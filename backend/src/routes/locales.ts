import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import {
  deleteLanguageTerm,
  listLanguageTerms,
  upsertLanguageTerm,
} from '../lib/language-terms';
import {
  getLanguageResource,
  listLanguageResources,
  publishAll,
  publishLanguage,
  saveLanguageResource,
  unpublishLanguage,
} from '../lib/locales';
import { isAdmin } from '../lib/orgs';
import { saveLocaleTranslationCache } from '../lib/translationCache';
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

  /** One stored draft including its data (download). */
  app.get<{ Params: { code: string } }>(
    '/api/admin/language-resources/:code',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const resource = await getLanguageResource(request.params.code);
      if (!resource) return reply.code(404).send({ error: 'not_found' });
      return { resource };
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
   * panel. Validates against the English source with the same guards as the
   * translation cache, writes the value into the PG draft (bumping its
   * content-hash version), and records it in `locale_translation_cache` with
   * provider 'manual' so the next generation takes it without any provider
   * call. Publishing is untouched — the fix reaches the app on "Publish".
   */
  app.put<{ Params: { code: string }; Body: { key?: unknown; value?: unknown } }>(
    '/api/admin/language-resources/:code/entry',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const { code } = request.params;
      const key = typeof request.body?.key === 'string' ? request.body.key.trim() : '';
      const value = typeof request.body?.value === 'string' ? request.body.value : '';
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

      // Same guards the cache applies on load, so a stored manual value is
      // always accepted by the next generation instead of re-failing.
      const issue = !placeholdersMatch(leaf.value, value)
        ? 'changed placeholders'
        : scriptIssue(value, code, leaf.value);
      if (issue) return reply.code(400).send({ error: 'invalid_translation', issue });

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

      const values = new Map(
        flattenLocale(draft).map((candidate) => [pathKey(candidate.path), candidate.value]),
      );
      const sourceLeaves = flattenLocale(source).filter(isTranslatableLeaf);
      return {
        ok: true,
        translated: sourceLeaves.filter(
          (candidate) => typeof values.get(pathKey(candidate.path)) === 'string',
        ).length,
        total: sourceLeaves.length,
      };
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

  /** Admin-curated terminology injected into future locale generations. */
  app.get<{ Querystring: { code?: string } }>(
    '/api/admin/language-terms',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      return { terms: await listLanguageTerms(request.query.code?.trim() || undefined) };
    },
  );

  app.put<{ Params: { code: string }; Body: { source?: unknown; translation?: unknown } }>(
    '/api/admin/language-terms/:code',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const { code } = request.params;
      const source = typeof request.body?.source === 'string' ? request.body.source.trim() : '';
      const translation =
        typeof request.body?.translation === 'string' ? request.body.translation.trim() : '';
      if (!source || !translation || source.length > 200 || translation.length > 200) {
        return reply.code(400).send({ error: 'term_invalid' });
      }
      const [lang] = await sql<{ code: string }[]>`
        select code from languages where code = ${code}`;
      if (!lang) return reply.code(404).send({ error: 'unknown_language' });
      await upsertLanguageTerm(code, source, translation);
      return { ok: true };
    },
  );

  app.delete<{ Params: { code: string }; Body: { source?: unknown } }>(
    '/api/admin/language-terms/:code',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const source = typeof request.body?.source === 'string' ? request.body.source.trim() : '';
      if (!source) return reply.code(400).send({ error: 'term_invalid' });
      const removed = await deleteLanguageTerm(request.params.code, source);
      if (!removed) return reply.code(404).send({ error: 'not_found' });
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
