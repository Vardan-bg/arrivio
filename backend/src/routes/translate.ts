import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import { isAdmin } from '../lib/orgs';
import { readEnglishLocale, translateLocale } from '../lib/translate';

const MAX_LOCALES = 20;

/**
 * Admin-only: translate the English UI locale file into the selected languages.
 * The result is returned as `{ files: { <locale>: <json> } }` for the admin to
 * download and drop into `src/i18n/locales/`.
 */
export async function translateRoutes(app: FastifyInstance) {
  app.post<{ Body: { locales?: unknown } }>(
    '/api/admin/translate-locales',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const raw = request.body?.locales;
      const locales = Array.isArray(raw)
        ? [...new Set(raw.filter((l): l is string => typeof l === 'string' && l.trim() !== '').map((l) => l.trim()))]
        : [];
      if (locales.length === 0) {
        return reply.code(400).send({ error: 'locales_required' });
      }
      if (locales.length > MAX_LOCALES) {
        return reply.code(400).send({ error: 'too_many_locales' });
      }

      let source;
      try {
        source = readEnglishLocale();
      } catch (err) {
        request.log.error(err);
        return reply.code(500).send({ error: 'source_locale_unavailable' });
      }

      const names = await sql<{ code: string; english_name: string }[]>`
        select code, english_name from languages where code in ${sql(locales)}`;
      const nameMap = new Map(names.map((n) => [n.code, n.english_name]));

      const files: Record<string, unknown> = {};
      try {
        for (const locale of locales) {
          files[locale] = await translateLocale(source, locale, nameMap.get(locale) ?? locale);
        }
      } catch (err) {
        request.log.error(err);
        return reply.code(502).send({ error: 'translation_failed' });
      }
      return { files };
    },
  );
}
