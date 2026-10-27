import { describe, expect, it } from 'vitest';
import { discoverWikidata } from '../src/lib/editorial-wikidata';
import { candidateRejection, identityMarkers } from '../src/lib/editorial-content';
const statement = (value: unknown) => [{ mainsnak: { datavalue: { value } } }];
const country = {
  code: 'GB',
  name: 'United Kingdom',
  population: 1,
  population_year: 2024,
  quota: 1,
  locales: ['en', 'hy'],
  enabled: true,
  published_count: 0,
};
function reader(precision = 11) {
  const calls: URL[] = [];
  const read = async (value: string) => {
    const url = new URL(value);
    calls.push(url);
    const p = url.searchParams;
    expect(url.hostname).toBe('www.wikidata.org');
    expect(p.get('maxlag')).toBe('5');
    if (p.get('action') === 'wbsearchentities') return JSON.stringify({ search: [{ id: 'Q145' }] });
    if (p.get('action') === 'query')
      return JSON.stringify({ query: { search: [{ title: 'Q99999999' }] } });
    if (p.get('ids') === 'Q145')
      return JSON.stringify({
        entities: { Q145: { id: 'Q145', claims: { P297: statement('GB') } } },
      });
    return JSON.stringify({
      entities: {
        Q99999999: {
          id: 'Q99999999',
          labels: { en: { value: '2027 Science Forum' } },
          descriptions: { en: { value: 'Conference on astronomy' } },
          claims: {
            P17: statement({ id: 'Q145' }),
            P31: statement({ id: 'Q1656682' }),
            P580: statement({ time: '+2027-02-10T00:00:00Z', precision }),
            P856: statement('https://example.org/forum'),
            P18: statement('poster.jpg'),
          },
        },
      },
    });
  };
  return { calls, read };
}
describe('free Wikidata discovery', () => {
  it('uses bounded country-indexed searches and exact-day CC0 facts, with no image, price or coordinates', async () => {
    const { read, calls } = reader();
    const rows = await discoverWikidata(country, new Date('2026-10-27T12:00:00Z'), read);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      title: '2027 Science Forum',
      country: 'GB',
      start: '2027-02-10',
      sourceId: 'Q99999999',
      officialUrl: 'https://example.org/forum',
    });
    expect(rows[0]).not.toHaveProperty('image');
    expect(rows[0]).not.toHaveProperty('latitude');
    const searches = calls.filter((u) => u.searchParams.get('action') === 'query');
    expect(searches).toHaveLength(2);
    expect(searches[0].searchParams.get('srsearch')).toContain('haswbstatement:P17=Q145');
  });
  it('does not turn a year-precision date into a made-up exact day', async () => {
    expect(
      await discoverWikidata(country, new Date('2026-10-27T12:00:00Z'), reader(9).read),
    ).toEqual([]);
  });
  it('links cycling stages to the edition without grouping all races in the World Tour season', async () => {
    const event = (id: string, title: string, type: string, parent: string) => ({
      id,
      labels: { en: { value: title } },
      descriptions: { en: { value: 'An annual cycling race' } },
      claims: {
        P31: statement({ id: type }),
        P17: statement({ id: 'Q145' }),
        P361: statement({ id: parent }),
        P580: statement({ time: '+2027-07-02T00:00:00Z', precision: 11 }),
      },
    });
    const fixtures: Record<string, unknown> = {
      Q145: { id: 'Q145', claims: { P297: statement('GB') } },
      Q130729306: event('Q130729306', '2027 Tour de France', 'Q1656682', 'Q130729288'),
      Q130885677: event('Q130885677', 'Opening competition', 'Q18131152', 'Q130729306'),
      Q18131152: { id: 'Q18131152', claims: { P279: statement({ id: 'Q1656682' }) } },
    };
    const read = async (url: string) => {
      const p = new URL(url).searchParams;
      if (p.get('action') === 'wbsearchentities')
        return JSON.stringify({ search: [{ id: 'Q145' }] });
      if (p.get('action') === 'query')
        return JSON.stringify({
          query: { search: [{ title: 'Q130729306' }, { title: 'Q130885677' }] },
        });
      return JSON.stringify({
        entities: Object.fromEntries(
          (p.get('ids') ?? '')
            .split('|')
            .filter((id) => fixtures[id])
            .map((id) => [id, fixtures[id]]),
        ),
      });
    };
    const rows = await discoverWikidata(country, new Date('2026-10-27'), read);
    const [parent, stage] = rows;
    expect(parent.isComponent).toBeUndefined();
    expect(parent.parentSourceId).toBeUndefined();
    expect(stage.isComponent).toBe(true);
    expect(stage.parentSourceId).toBe('Q130729306');
    expect(candidateRejection(stage, new Date('2026-10-27'))).toBe('event_component');
    expect(identityMarkers(stage).some((m) => identityMarkers(parent).includes(m))).toBe(true);
  });
});
