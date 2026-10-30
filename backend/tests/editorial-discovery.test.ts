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
  it('extracts known title/date facts from a short page without requiring a description', async () => {
    const rows = await readEditorialSource(
      { label: 'Town', url, kind: 'html', country_code: 'GB' },
      country,
      'en',
      '2027-01-01',
      '2027-07-01',
      [],
      async (value) =>
        value.endsWith('/robots.txt') ? '' : '<h1>Science Fair</h1><p>10 February 2027</p>',
      async () => ({
        events: [
          { title: 'Science Fair', start: '2027-02-10', evidence: { start: '10 February 2027' } },
        ],
      }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      title: 'Science Fair',
      description: '',
      start: '2027-02-10',
      country: 'GB',
    });
  });
  it('resolves relative listing links using the final redirected directory URL', async () => {
    const visits: string[] = [];
    const child = 'https://town.example/calendar/events/fair';
    const rows = await readEditorialSource(
      { label: 'Town', url: 'https://town.example/calendar', kind: 'html', country_code: 'GB' },
      country,
      'en',
      '2027-01-01',
      '2027-07-01',
      [],
      async (value, _redirects, _maxBytes, _allowUrl, finalUrl) => {
        visits.push(value);
        if (value.endsWith('/robots.txt')) return '';
        if (value.endsWith('/calendar')) {
          finalUrl?.('https://town.example/calendar/');
          return (
            '<script type="application/ld+json">' +
            JSON.stringify({
              '@type': 'ItemList',
              itemListElement: [
                { '@type': 'ListItem', url: 'blob:https://town.example/invalid' },
                { '@type': 'ListItem', url: 'events/fair' },
              ],
            }) +
            '</script>'
          );
        }
        return (
          '<script type="application/ld+json">' +
          JSON.stringify({
            '@type': 'Event',
            name: 'Future Fair',
            description: 'Local science talks.',
            startDate: '2027-02-10',
          }) +
          '</script>'
        );
      },
      async () => ({ events: [] }),
    );
    expect(visits).toContain(child);
    expect(visits).not.toContain('https://town.example/events/fair');
    expect(rows.map((row) => row.title)).toEqual(['Future Fair']);
  });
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
  it.each([false, true])(
    'reads future HTML despite stale structured data (child page: %s)',
    async (child) => {
      const childUrl = 'https://town.example/events/fair';
      const pageUrl = child ? childUrl : url;
      const stale =
        '<script type="application/ld+json">' +
        JSON.stringify({
          '@type': 'Event',
          name: 'Old Fair',
          description: 'Old programme.',
          startDate: '2025-02-10',
        }) +
        '</script>';
      const html =
        stale +
        '<h1>Science Fair</h1><p>Research talks begin 10 February 2027 in London. A municipal programme with exhibitions and presentations for the community.</p>';
      let asks = 0;
      const events = await readEditorialSource(
        { label: 'Town', url, kind: 'html', country_code: 'GB' },
        country,
        'en',
        '2027-01-01',
        '2027-07-01',
        [],
        async (value) => {
          if (value.endsWith('/robots.txt')) return '';
          return child && value === url ? `<a href="${childUrl}">Calendar</a>` : html;
        },
        async () => {
          asks++;
          return {
            events: [
              {
                title: 'Science Fair',
                description: 'Research talks begin 10 February 2027 in London.',
                start: '2027-02-10',
                url: pageUrl,
                evidence: { start: '10 February 2027' },
              },
            ],
          };
        },
      );
      expect(events.map((event) => event.title)).toEqual(['Science Fair']);
      // Short parent pages are inspected too; only source-grounded output survives.
      expect(asks).toBe(child ? 2 : 1);
    },
  );
  it.each([false, true])(
    'tries distinct observed links and reaches the second useful page (first unavailable: %s)',
    async (unavailable) => {
      const first = 'https://town.example/events/first',
        second = 'https://town.example/events/second';
      const reads: string[] = [];
      const listing =
        '<script type="application/ld+json">' +
        JSON.stringify({
          '@type': 'ItemList',
          itemListElement: [first, second].map((link) => ({ '@type': 'ListItem', url: link })),
        }) +
        `</script><p>${'Upcoming municipal calendars and local programmes. '.repeat(4)}</p><a href="${first}">First</a><a href="${second}">Second</a>`;
      const events = await readEditorialSource(
        { label: 'Town', url, kind: 'html', country_code: 'GB' },
        country,
        'en',
        '2027-01-01',
        '2027-07-01',
        [],
        async (value) => {
          reads.push(value);
          if (value.endsWith('/robots.txt')) return '';
          if (value === url) return listing;
          if (value === first) {
            if (unavailable) throw Error('unavailable');
            return '<p>No current events.</p>';
          }
          return (
            '<script type="application/ld+json">' +
            JSON.stringify({
              '@type': 'Event',
              name: 'Future Fair',
              description: 'Local science talks.',
              startDate: '2027-02-10',
            }) +
            '</script>'
          );
        },
        async () => ({ events: [], followLinks: [url, first, first] }),
      );
      expect(events.map((event) => event.title)).toEqual(['Future Fair']);
      expect(reads.filter((value) => value === first)).toHaveLength(1);
      expect(reads.filter((value) => value === second)).toHaveLength(1);
      expect(reads.filter((value) => value === url)).toHaveLength(1);
    },
  );
  it('retains twelve grounded extracted candidates for the country target check', () => {
    const raw = Array.from({ length: 12 }, (_, i) => ({
      title: `Festival ${i + 1}`,
      description: 'Local music.',
      start: `2027-02-${String(i + 1).padStart(2, '0')}`,
      url,
      evidence: { start: `2027-02-${String(i + 1).padStart(2, '0')}` },
    }));
    const text = raw
      .map((event) => `${event.title}. ${event.description} ${event.start}.`)
      .join(' ');
    expect(extractedEventFacts({ events: raw }, text, [], url, 'GB', true)).toHaveLength(12);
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
