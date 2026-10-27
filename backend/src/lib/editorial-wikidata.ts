import type { EditorialCountry, EditorialFacts } from '../shared/editorial';
import { fetchEditorialPage } from './editorial-fetch';
import { componentTitle, normalizedUrl } from './editorial-content';

type Statement = { rank?: string; mainsnak?: { datavalue?: { value: unknown } } };
type Entity = {
  id: string;
  labels?: Record<string, { value: string }>;
  descriptions?: Record<string, { value: string }>;
  claims?: Record<string, Statement[]>;
};
const countries = new Map<string, string>();
const eventTypes = new Map<string, boolean>([['Q1656682', true]]);
const values = (e: Entity, p: string) =>
  e.claims?.[p]
    ?.filter((s) => s.rank !== 'deprecated')
    .map((s) => s.mainsnak?.datavalue?.value)
    .filter((v) => v !== undefined) ?? [];
const ids = (e: Entity, p: string) =>
  values(e, p).flatMap((v) =>
    v && typeof v === 'object' && 'id' in v && /^Q\d+$/.test(String(v.id)) ? [String(v.id)] : [],
  );
const label = (e: Entity, locales: string[]) =>
  locales.map((l) => e.labels?.[l]?.value).find(Boolean);
function day(e: Entity, p: string): string | undefined {
  for (const value of values(e, p))
    if (
      value &&
      typeof value === 'object' &&
      'time' in value &&
      'precision' in value &&
      Number(value.precision) >= 11
    ) {
      const text = String(value.time).replace(/^\+/, '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
    }
}

/** Search the text index first, then read a bounded set of entities. No expensive global date scans. */
export async function discoverWikidata(
  country: EditorialCountry,
  now = new Date(),
  read = fetchEditorialPage,
): Promise<EditorialFacts[]> {
  if (!/^[A-Z]{2}$/.test(country.code)) throw new Error('invalid_country');
  const api = async (params: Record<string, string>) => {
    const url = new URL('https://www.wikidata.org/w/api.php');
    for (const [k, v] of Object.entries({ format: 'json', maxlag: '5', ...params }))
      url.searchParams.set(k, v);
    const result = JSON.parse(await read(url.href));
    if (result.error) throw new Error('wikidata_unavailable');
    return result;
  };
  const entities = async (
    entityIds: string[],
    props = 'claims|labels|descriptions',
  ): Promise<Entity[]> => {
    if (!entityIds.length) return [];
    const data = await api({
      action: 'wbgetentities',
      ids: [...new Set(entityIds)].slice(0, 50).join('|'),
      props,
      languages: [...new Set(['en', ...country.locales])].join('|'),
    });
    return Object.values(data.entities ?? {});
  };
  let countryId = countries.get(country.code);
  if (!countryId) {
    const english =
      new Intl.DisplayNames(['en'], { type: 'region' }).of(country.code) ?? country.name;
    const result = await api({
      action: 'wbsearchentities',
      search: english,
      language: 'en',
      limit: '5',
      type: 'item',
    });
    const matches = await entities(
      (result.search ?? []).map((r: { id: string }) => r.id),
      'claims',
    );
    countryId = matches.find((e) => values(e, 'P297').includes(country.code))?.id;
    if (!countryId) return [];
    countries.set(country.code, countryId);
  }
  const result = await api({
    action: 'query',
    list: 'search',
    srnamespace: '0',
    srlimit: '20',
    srsearch: `${now.getUTCFullYear() + 1} haswbstatement:P17=${countryId} -haswbstatement:P31=Q5`,
  });
  const current = await api({
    action: 'query',
    list: 'search',
    srnamespace: '0',
    srlimit: '10',
    srsearch: `${now.getUTCFullYear()} haswbstatement:P17=${countryId} -haswbstatement:P31=Q5`,
  });
  const events = await entities(
    [...(result.query?.search ?? []), ...(current.query?.search ?? [])].map(
      (r: { title: string }) => r.title,
    ),
  );
  // Resolve event classes through at most six small ancestor batches. Unknown types are skipped.
  const ancestors = new Map<string, string[]>();
  const componentTypes = new Set(['Q18131152']); // cycling race stage
  let pending = [...new Set(events.flatMap((e) => ids(e, 'P31')))];
  for (let depth = 0; depth < 6 && pending.length; depth++) {
    const batch = pending.filter((id) => !eventTypes.has(id) && !ancestors.has(id)).slice(0, 50);
    if (!batch.length) break;
    const types = await entities(batch, 'claims|labels');
    pending = [];
    for (const type of types) {
      const parents = ids(type, 'P279');
      ancestors.set(type.id, parents);
      if (/\b(stage|session|heat|leg|round)\b/i.test(type.labels?.en?.value ?? ''))
        componentTypes.add(type.id);
      pending.push(...parents);
    }
  }
  const isEvent = (id: string, seen = new Set<string>()): boolean => {
    if (eventTypes.has(id)) return eventTypes.get(id)!;
    if (seen.has(id)) return false;
    seen.add(id);
    return (ancestors.get(id) ?? []).some((parent) => isEvent(parent, new Set(seen)));
  };
  const valid = events.filter(
    (e) => ids(e, 'P31').some((type) => isEvent(type)) && ids(e, 'P17').includes(countryId!),
  );
  const isComponentType = (id: string, seen = new Set<string>()): boolean => {
    if (componentTypes.has(id)) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return (ancestors.get(id) ?? []).some((parent) => isComponentType(parent, new Set(seen)));
  };
  const venues = await entities(
    valid.flatMap((e) => ids(e, 'P276')),
    'labels',
  );
  const venueNames = new Map(venues.map((e) => [e.id, label(e, ['en', ...country.locales])]));
  const max = new Date(now);
  max.setUTCFullYear(max.getUTCFullYear() + 1);
  return valid.flatMap((e) => {
    const start = day(e, 'P580') ?? day(e, 'P585');
    const title = label(e, ['en', ...country.locales]);
    if (
      !title ||
      !start ||
      start < now.toISOString().slice(0, 10) ||
      start > max.toISOString().slice(0, 10)
    )
      return [];
    const sourceUrl = `https://www.wikidata.org/wiki/${e.id}`;
    const isComponent =
      componentTitle(title) || ids(e, 'P31').some((type) => isComponentType(type));
    // A whole race can itself be part of a season. Only stage/session classes use parent identity.
    const parentSourceId = isComponent ? ids(e, 'P361')[0] : undefined;
    let officialUrl = sourceUrl;
    for (const website of values(e, 'P856'))
      try {
        officialUrl = normalizedUrl(String(website));
        break;
      } catch {
        /* ignore invalid source links */
      }
    const description = ['en', ...country.locales]
      .map((l) => e.descriptions?.[l]?.value)
      .find(Boolean);
    if (!description) return [];
    return [
      {
        title,
        description,
        country: country.code,
        start,
        end: day(e, 'P582'),
        sourceUrl,
        officialUrl,
        sourceId: e.id,
        isComponent: isComponent || undefined,
        parentSourceId,
        parentSourceUrl: parentSourceId
          ? `https://www.wikidata.org/wiki/${parentSourceId}`
          : undefined,
        address: ids(e, 'P276')
          .map((id) => venueNames.get(id))
          .find(Boolean),
      },
    ];
  });
}

export async function refreshWikidataFacts(
  facts: EditorialFacts,
  read = fetchEditorialPage,
): Promise<EditorialFacts | null> {
  if (!facts.sourceId || !/^Q\d+$/.test(facts.sourceId)) return null;
  const url = new URL('https://www.wikidata.org/w/api.php');
  for (const [k, v] of Object.entries({
    action: 'wbgetentities',
    ids: facts.sourceId,
    props: 'claims',
    format: 'json',
    maxlag: '5',
  }))
    url.searchParams.set(k, v);
  const result = JSON.parse(await read(url.href));
  const entity = result.entities?.[facts.sourceId] as Entity | undefined;
  if (!entity) return null;
  const start = day(entity, 'P580') ?? day(entity, 'P585');
  if (!start) return null;
  return { ...facts, start, end: day(entity, 'P582') };
}
