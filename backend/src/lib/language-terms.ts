import { sql } from '../db';

export type LanguageTerm = {
  code: string;
  source: string;
  translation: string;
  updatedAt: Date;
};

/**
 * Admin-curated terminology for UI locale generation. Some English UI words
 * (push, hash, fallback, ...) are repeatedly left untranslated by both AI
 * models and the dedicated text APIs; the approved rendering is a product
 * decision. Rows here are injected into the locale-translation prompt as
 * mandatory terminology for every future generation of that language.
 */

export async function listLanguageTerms(code?: string): Promise<LanguageTerm[]> {
  if (code) {
    return sql<LanguageTerm[]>`
      select code, source, translation, updated_at as "updatedAt"
      from language_terms where code = ${code} order by source`;
  }
  return sql<LanguageTerm[]>`
    select code, source, translation, updated_at as "updatedAt"
    from language_terms order by code, source`;
}

export async function upsertLanguageTerm(
  code: string,
  source: string,
  translation: string,
): Promise<void> {
  await sql`
    insert into language_terms (code, source, translation)
    values (${code}, ${source}, ${translation})
    on conflict (code, source)
    do update set translation = excluded.translation, updated_at = now()`;
}

/** True when a row was removed. */
export async function deleteLanguageTerm(code: string, source: string): Promise<boolean> {
  const rows = await sql`
    delete from language_terms where code = ${code} and source = ${source}
    returning source`;
  return rows.length > 0;
}

type TermPair = { source: string; translation: string };

/** All terms of one language, for the translation worker's prompt injection. */
export async function termsForLocale(code: string): Promise<TermPair[]> {
  return sql<TermPair[]>`
    select source, translation from language_terms where code = ${code} order by source`;
}
