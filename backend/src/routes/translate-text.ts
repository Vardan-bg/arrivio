import type { FastifyInstance } from 'fastify';

import { translateTexts } from '../lib/textTranslate';

const MAX_TEXTS = 20;
const MAX_TEXT_LENGTH = 500;

type Body = { texts?: unknown; from?: unknown; to?: unknown };

/**
 * Ad-hoc text translation for form helpers — e.g. the reverse-geocoded English
 * address, translated into the currently selected content language before it
 * fills the form fields. Uses the dedicated text-translation APIs only (no AI
 * tokens; it is interactive), so a 503 tells the caller to keep the source text.
 */
export async function translateTextRoutes(app: FastifyInstance) {
  app.post<{ Body: Body }>(
    '/api/translate/text',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const texts = Array.isArray(request.body?.texts)
        ? request.body.texts.filter((text): text is string => typeof text === 'string')
        : [];
      const to = typeof request.body?.to === 'string' ? request.body.to.trim() : '';
      const from =
        typeof request.body?.from === 'string' && request.body.from.trim()
          ? request.body.from.trim()
          : 'en';
      if (texts.length === 0) return reply.code(400).send({ error: 'texts_required' });
      if (texts.length > MAX_TEXTS) return reply.code(400).send({ error: 'too_many_texts' });
      if (texts.some((text) => text.length > MAX_TEXT_LENGTH)) {
        return reply.code(400).send({ error: 'text_too_long' });
      }
      if (!to) return reply.code(400).send({ error: 'to_required' });

      try {
        const result = await translateTexts(texts, from, to, request.log);
        if (!result) return reply.code(503).send({ error: 'text_translate_not_configured' });
        return { texts: result.values, provider: result.provider };
      } catch (err) {
        request.log.warn({ err }, 'text translate request failed');
        return reply.code(502).send({ error: 'translate_failed' });
      }
    },
  );
}
