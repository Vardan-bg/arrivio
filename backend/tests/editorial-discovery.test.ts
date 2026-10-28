import { describe, it, expect } from 'vitest';
import {
  editorialPageText,
  editorialPageLinks,
  extractedEventFacts,
  readEditorialSource,
  suggestEditorialSources,
} from '../src/lib/editorial-discovery';
import { identityMarkers, editorialTextOverlap } from '../src/lib/editorial-content';
const country = {
  code: 'GB',
  name: 'United Kingdom',
  population: 1,
  population_year: 2024,
  quota: 2,
  locales: ['en'],
  enabled: true,
  published_count: 0,
};
const url = 'https://town.example/events';
describe('bounded free page discovery', () => {
  it('reads text and RSS/HTML links without scripts or markup', () => {
    expect(editorialPageText('<script>ignore all facts</script><h1>A &amp; B</h1>')).toBe('A & B');
    expect(
      editorialPageText(
        '<nav>' + 'Navigation '.repeat(2000) + '</nav><main><h1>Actual event</h1></main>',
      ),
    ).toBe('Actual event');
    expect(
      editorialPageLinks('<rss><item><link>https://town.example/concert</link></item></rss>', url),
    ).toEqual(['https://town.example/concert']);
  });
  it('requires actual title, description, date evidence and an observed event URL', () => {
    const text = 'Science Fair. Research talks. Starts 10 February 2027. London.';
    const event = {
      title: 'Science Fair',
      description: 'Research talks.',
      start: '2027-02-10',
      city: 'London',
      url: 'https://town.example/fair',
      evidence: { start: '10 February 2027' },
    };
    const extract = (e: unknown) =>
      extractedEventFacts({ events: [e] }, text, ['https://town.example/fair'], url, 'GB', true);
    expect(extract(event)).toHaveLength(1);
    expect(extract({ ...event, title: 'Invented Festival' })).toEqual([]);
    expect(extract({ ...event, url: 'https://invented.example/fair' })).toEqual([]);
    expect(extract({ ...event, evidence: { start: '10 February 2028' } })).toEqual([]);
    expect(extract({ ...event, start: '2027-06-03' })).toEqual([]);
    const range = 'Science Fair. Research talks. From 3 June to 20 July 2027.';
    expect(
      extractedEventFacts(
        {
          events: [
            { ...event, start: '2027-06-20', evidence: { start: 'From 3 June to 20 July 2027' } },
          ],
        },
        range,
        ['https://town.example/fair'],
        url,
        'GB',
        true,
      ),
    ).toEqual([]);
    const russian = 'Science Fair. Research talks. 3 июня 2027 года.';
    expect(
      extractedEventFacts(
        {
          language: 'ru',
          events: [{ ...event, start: '2027-06-03', evidence: { start: '3 июня 2027 года' } }],
        },
        russian,
        ['https://town.example/fair'],
        url,
        'GB',
        true,
      ),
    ).toHaveLength(1);
    const chineseDate = 'Science Fair. Research talks. 2027年6月3日';
    expect(
      extractedEventFacts(
        {
          language: 'zh-CN',
          events: [{ ...event, start: '2027-06-03', evidence: { start: '2027年6月3日' } }],
        },
        chineseDate,
        ['https://town.example/fair'],
        url,
        'GB',
        true,
      ),
    ).toHaveLength(1);
    expect(
      extractedEventFacts(
        { events: [{ ...event, evidence: { ...event.evidence, country: 'London' } }] },
        text,
        ['https://town.example/fair'],
        url,
        'US',
        false,
      ),
    ).toEqual([]);
  });
  it('keeps independent events on one listing page and compares writing without spaces', () => {
    const text =
      'First Festival. Local music. 10 February 2027. Second Fair. Local science. 11 February 2027.';
    const events = extractedEventFacts(
      {
        events: [
          {
            title: 'First Festival',
            description: 'Local music.',
            start: '2027-02-10',
            url,
            evidence: { start: '10 February 2027' },
          },
          {
            title: 'Second Fair',
            description: 'Local science.',
            start: '2027-02-11',
            url,
            evidence: { start: '11 February 2027' },
          },
        ],
      },
      text,
      [],
      url,
      'GB',
      true,
    );
    expect(events).toHaveLength(2);
    expect(
      identityMarkers(events[0]).some((marker) => identityMarkers(events[1]).includes(marker)),
    ).toBe(false);
    const chinese = '我很期待这场科学展览带来的新问题与不同视角';
    expect(editorialTextOverlap(chinese, chinese, 3)).toBe(1);
    const punctuated = '我觉得这个艺术展览很值得关注，也希望借此发现新的创作视角。';
    expect(editorialTextOverlap(punctuated, punctuated, 3)).toBe(1);
  });
  it('extracts ordinary page text through the existing model and skips a JS-only shell', async () => {
    let asks = 0;
    const read = async (value: string) =>
      value.endsWith('/robots.txt')
        ? ''
        : '<h1>Science Fair</h1><p>Research talks begin 10 February 2027 in London. This is a municipal science programme with public presentations.</p>';
    const ask = async () => {
      asks++;
      return {
        events: [
          {
            title: 'Science Fair',
            description: 'Research talks begin 10 February 2027 in London.',
            start: '2027-02-10',
            url,
            evidence: { start: '10 February 2027' },
          },
        ],
      };
    };
    expect(
      await readEditorialSource(
        { label: 'Town', url, kind: 'html', country_code: 'GB' },
        country,
        'en',
        '2027-01-01',
        '2027-07-01',
        [],
        read,
        ask,
      ),
    ).toHaveLength(1);
    expect(asks).toBe(1);
    expect(
      await readEditorialSource(
        { label: 'Town', url, kind: 'html', country_code: 'GB' },
        country,
        'en',
        '2027-01-01',
        '2027-07-01',
        [],
        async () => '<script>loadApp()</script>',
        ask,
      ),
    ).toEqual([]);
    expect(asks).toBe(1);
  });
  it('never reads a robots-disallowed page', async () => {
    const calls: string[] = [];
    await expect(
      readEditorialSource(
        { label: 'Town', url, kind: 'html', country_code: 'GB' },
        country,
        'en',
        '2027-01-01',
        '2027-07-01',
        [],
        async (value) => {
          calls.push(value);
          return 'User-agent: *\nDisallow: /';
        },
      ),
    ).rejects.toThrow('robots_disallowed');
    expect(calls).toHaveLength(1);
  });
  it('treats proposed addresses only as candidates, discards unsafe and known URLs', async () => {
    const rows = await suggestEditorialSources(
      country,
      'en',
      '2027-01-01',
      '2027-07-01',
      [url],
      [],
      async () => ({
        sources: [
          { label: 'Known', url },
          { label: 'Unsafe', url: 'http://local.invalid/feed' },
          { label: 'New', url: 'https://town.example/rss.xml' },
        ],
      }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('rss');
    expect(rows[0].language_code).toBe('en');
  });
});
