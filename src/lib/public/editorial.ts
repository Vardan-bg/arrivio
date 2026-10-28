import { restGet, restGetAll } from './rest';
import { seoDataId } from '@/lib/seo/data-id';
import type { EditorialEvent } from '@/lib/editorial';

export const EDITORIAL_SELECT =
  'id,country_code,facts,category,topic,translations,status,published_at,updated_at,is_indexable';
const cache = new Map<string, EditorialEvent>();
let pages: Promise<EditorialEvent[]> | null = null;
export function primeEditorialPages(): Promise<EditorialEvent[]> {
  return (pages ??= restGetAll<EditorialEvent>('editorial_events', {
    select: EDITORIAL_SELECT,
    status: 'eq.published',
  }).then((rows) => {
    for (const row of rows) cache.set(row.id, row);
    return rows;
  }));
}
export function initialEditorial(id: string): EditorialEvent | null {
  if (typeof document !== 'undefined') {
    const text = document.getElementById(seoDataId(`editorial:${id}`))?.textContent;
    if (text)
      try {
        return JSON.parse(text) as EditorialEvent;
      } catch {
        /* fetch below */
      }
  }
  return cache.get(id) ?? null;
}
export function initialEditorialFeed(locale: string, page = 'home'): EditorialEvent[] {
  if (typeof document !== 'undefined') {
    const text = document.getElementById(seoDataId(`editorial-${page}:${locale}`))?.textContent;
    if (text)
      try {
        return JSON.parse(text) as EditorialEvent[];
      } catch {
        /* use cache */
      }
  }
  return (
    [...cache.values()]
      .filter((e) => e.facts.start.slice(0, 10) >= new Date().toISOString().slice(0, 10))
      // Priming paginates by ID; select the newest publications before truncating.
      .sort(
        (a, b) =>
          (Date.parse(b.published_at ?? '') || 0) - (Date.parse(a.published_at ?? '') || 0) ||
          a.id.localeCompare(b.id),
      )
      .slice(0, 6)
  );
}
export async function getEditorial(id: string): Promise<EditorialEvent | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const rows = await restGet<EditorialEvent[]>('editorial_events', {
    select: EDITORIAL_SELECT,
    id: `eq.${id}`,
    status: 'eq.published',
    limit: '1',
  });
  return rows[0] ?? null;
}
export async function listEditorial(
  filters: {
    country?: string;
    category?: string;
    topic?: string;
    locale?: string;
    city?: string;
    from?: string;
    to?: string;
    offset?: number;
    limit?: number;
  } = {},
): Promise<EditorialEvent[]> {
  return restGet<EditorialEvent[]>('editorial_events', {
    select: EDITORIAL_SELECT,
    status: 'eq.published',
    order: 'published_at.desc',
    limit: String(filters.limit ?? 50),
    offset: String(filters.offset ?? 0),
    country_code: filters.country ? `eq.${filters.country}` : undefined,
    category: filters.category ? `eq.${filters.category}` : undefined,
    topic: filters.topic && !filters.locale ? `eq.${filters.topic}` : undefined,
    ...(filters.topic && filters.locale
      ? {
          or: `(translations->${/^[a-z-]+$/i.test(filters.locale) ? filters.locale : 'en'}->>topic.ilike.*${filters.topic.replace(/[^\p{L}\p{N}\s-]/gu, '')}*,translations->en->>topic.ilike.*${filters.topic.replace(/[^\p{L}\p{N}\s-]/gu, '')}*)`,
        }
      : {}),
    'facts->>city': filters.city
      ? `ilike.*${filters.city.replace(/[^\p{L}\p{N}\s-]/gu, '')}*`
      : undefined,
    'facts->>start': `gte.${filters.from || new Date().toISOString().slice(0, 10)}`,
    ...(filters.to
      ? {
          and: `(facts->>start.lt.${new Date(Date.parse(`${filters.to}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10)})`,
        }
      : {}),
  });
}
