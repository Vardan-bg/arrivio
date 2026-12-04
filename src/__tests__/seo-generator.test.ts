import type { PublicEvent, PublicOrganization, PublicQueue } from '@/lib/public/entities';
import { isOgSized } from '@/lib/images/variants';
import { generateSeo } from '@/lib/seo/generator';
import { SITE_URL } from '@/lib/seo/site';

const AVAILABLE = ['en', 'hy', 'ru'];

function org(overrides: Partial<PublicOrganization> = {}): PublicOrganization {
  return {
    id: 'org-1',
    status: 'confirmed',
    category: 'healthcare',
    latitude: 40.18,
    longitude: 44.51,
    contact_email: null,
    contact_phone: '+37410000000',
    website: null,
    logo_svg: null,
    default_locale: 'en',
    is_indexable: true,
    updated_at: '2026-01-01T00:00:00Z',
    organization_translations: [
      {
        locale: 'en',
        name: 'Bella Dental',
        description: 'A friendly clinic',
        address: '12 Mashtots Ave',
        city: 'Yerevan',
        country: 'Armenia',
        country_code: 'AM',
      },
    ],
    ...overrides,
  };
}

function queue(overrides: Partial<PublicQueue> = {}): PublicQueue {
  return {
    id: 'q-1',
    status: 'active',
    visibility: 'listed',
    category: 'healthcare',
    mode: 'booking',
    latitude: null,
    longitude: null,
    is_paid: true,
    ticket_price: 10,
    currency: 'USD',
    cover_image_url: null,
    organization_id: 'org-1',
    working_hours: null,
    default_locale: 'en',
    is_indexable: true,
    updated_at: '2026-01-01T00:00:00Z',
    organizations: {
      id: 'org-1',
      status: 'confirmed',
      is_indexable: true,
      latitude: null,
      longitude: null,
      default_locale: 'en',
      organization_translations: [
        {
          locale: 'en',
          name: 'Bella Dental',
          description: null,
          address: null,
          city: 'Yerevan',
          country: 'Armenia',
        },
      ],
    },
    queue_translations: [
      { locale: 'en', name: 'Clinic queue', description: null, city: 'Yerevan' },
    ],
    queue_assignments: [],
    ...overrides,
  };
}

function event(overrides: Partial<PublicEvent> = {}): PublicEvent {
  return {
    id: 'e-1',
    queue_id: 'q-1',
    starts_at: '2026-05-01T10:00:00Z',
    ends_at: '2026-05-01T12:00:00Z',
    timezone: 'UTC',
    capacity: 10,
    going_count: 3,
    status: 'active',
    queues: queue({ mode: 'attendance' }),
    ...overrides,
  };
}

/** Only Monday is a valid, enabled day here — the rest must be dropped. */
const HOURS = {
  mon: { enabled: true, start: '09:00', end: '17:00' },
  tue: { enabled: false, start: '09:00', end: '17:00' },
  sat: { enabled: true, start: '9am', end: '13:00' },
  overrides: [{ date: '2026-05-01', closed: true }],
};

describe('generateSeo', () => {
  it('preserves cancellation and reschedule history without static availability claims', () => {
    const cancelled = generateSeo({
      entity: { kind: 'event', event: event({ status: 'cancelled' }) },
      locale: 'en',
      availableLocales: AVAILABLE,
    }).jsonLd[0];
    expect(cancelled.eventStatus).toBe('https://schema.org/EventCancelled');
    expect(cancelled.remainingAttendeeCapacity).toBeUndefined();
    expect((cancelled.offers as Record<string, unknown>).availability).toBeUndefined();
    expect((cancelled.offers as Record<string, unknown>).name).toBe('Registration');
    const moved = generateSeo({
      entity: { kind: 'event', event: event({ previous_starts_at: '2026-04-01T10:00:00Z' }) },
      locale: 'en',
      availableLocales: AVAILABLE,
    }).jsonLd[0];
    expect(moved.eventStatus).toBe('https://schema.org/EventRescheduled');
    expect(moved.previousStartDate).toBe('2026-04-01T10:00:00Z');
  });
  it('derives title, description, canonical and hreflang for an org', () => {
    const meta = generateSeo({
      entity: { kind: 'organization', org: org() },
      locale: 'en',
      availableLocales: AVAILABLE,
    });
    expect(meta.title).toBe('Bella Dental · attnd.io');
    expect(meta.description).toBe('A friendly clinic');
    expect(meta.canonical).toBe(`${SITE_URL}/en/org/org-1`);
    expect(meta.robots).toBe('index,follow');
    expect(meta.alternates.map((a) => a.hreflang)).toEqual(['en', 'x-default']);
    expect(meta.jsonLd[0]['@type']).toBe('Organization');
  });

  it('uses a translation and advertises its locale', () => {
    const meta = generateSeo({
      entity: {
        kind: 'organization',
        org: org({
          organization_translations: [{ locale: 'hy', name: 'Բելլա', description: 'Հարմարավետ' }],
        }),
      },
      locale: 'hy',
      availableLocales: AVAILABLE,
    });
    expect(meta.title).toBe('Բելլա · attnd.io');
    expect(meta.canonical).toBe(`${SITE_URL}/hy/org/org-1`);
    expect(meta.alternates.map((a) => a.hreflang).sort()).toEqual(['en', 'hy', 'x-default']);
  });

  it('emits noindex when the entity is not indexable', () => {
    const meta = generateSeo({
      entity: { kind: 'organization', org: org({ is_indexable: false }) },
      locale: 'en',
      availableLocales: AVAILABLE,
    });
    expect(meta.robots).toBe('noindex,follow');
  });

  it('canonicalizes an untranslated locale to the default', () => {
    const meta = generateSeo({
      entity: { kind: 'organization', org: org() },
      locale: 'hy',
      availableLocales: AVAILABLE,
    });
    expect(meta.canonical).toBe(`${SITE_URL}/en/org/org-1`);
    expect(meta.alternates.map((a) => a.hreflang)).not.toContain('hy');
  });

  it('builds a Service node for a queue and marks RTL', () => {
    const meta = generateSeo({
      entity: { kind: 'queue', queue: queue() },
      locale: 'ar',
      availableLocales: [...AVAILABLE, 'ar'],
    });
    expect(meta.dir).toBe('rtl');
    expect(meta.jsonLd[0]['@type']).toBe('Service');
    // Paid queue → an Offer with the price.
    expect((meta.jsonLd[0].offers as { price: number }).price).toBe(10);
    // No cover → brand OG card fallback.
    expect(meta.og.image).toBe(`${SITE_URL}/og-default.png`);
    expect(meta.twitter.card).toBe('summary_large_image');
  });

  it('declares OG image dimensions only when they are known', () => {
    const brand = generateSeo({
      entity: { kind: 'organization', org: org() },
      locale: 'en',
      availableLocales: AVAILABLE,
    });
    // Brand card is a real 1200x630 asset.
    expect(brand.og.imageWidth).toBe(1200);
    expect(brand.og.imageHeight).toBe(630);

    // An external cover keeps its own size, so nothing is declared.
    const external = generateSeo({
      entity: { kind: 'queue', queue: queue({ cover_image_url: 'https://cdn.example.com/c.jpg' }) },
      locale: 'en',
      availableLocales: AVAILABLE,
    });
    expect(external.og.image).toBe('https://cdn.example.com/c.jpg');
    expect(external.og.imageWidth).toBeUndefined();
    expect(external.og.imageHeight).toBeUndefined();

    // Storage covers are resized by Supabase's render endpoint → known size.
    expect(isOgSized(`${SITE_URL}/og-default.png`)).toBe(false);
    expect(
      isOgSized('https://p.supabase.co/storage/v1/render/image/public/queue-covers/a.jpg?w=1'),
    ).toBe(true);
  });

  it('declares structured-data image dimensions when Storage resizes the cover', () => {
    const original = process.env.EXPO_PUBLIC_SUPABASE_URL;
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://proj.supabase.co';
    try {
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fresh = require('@/lib/seo/generator') as typeof import('@/lib/seo/generator');
        const meta = fresh.generateSeo({
          entity: {
            kind: 'queue',
            queue: queue({
              cover_image_url:
                'https://proj.supabase.co/storage/v1/object/public/queue-covers/u/1.jpg',
            }),
          },
          locale: 'en',
          availableLocales: AVAILABLE,
        });
        const image = meta.jsonLd[0].image as { url: string; width?: number; height?: number };
        expect(image.url).toBe(
          'https://proj.supabase.co/storage/v1/render/image/public/queue-covers/u/1.jpg?width=1200&height=630&resize=cover',
        );
        expect(image.width).toBe(1200);
        expect(image.height).toBe(630);
      });
    } finally {
      process.env.EXPO_PUBLIC_SUPABASE_URL = original;
    }

    // An external cover is not resized, so its own size stays unknown.
    const external = generateSeo({
      entity: { kind: 'queue', queue: queue({ cover_image_url: 'https://cdn.example.com/c.jpg' }) },
      locale: 'en',
      availableLocales: AVAILABLE,
    });
    const image = external.jsonLd[0].image as { url: string; width?: number };
    expect(image.url).toBe('https://cdn.example.com/c.jpg');
    expect(image.width).toBeUndefined();
  });

  it('emits opening hours for a queue (hoursAvailable) and an event place', () => {
    const q = generateSeo({
      entity: { kind: 'queue', queue: queue({ working_hours: HOURS }) },
      locale: 'en',
      availableLocales: AVAILABLE,
    });
    const specs = q.jsonLd[0].hoursAvailable as unknown as { dayOfWeek: string }[];
    expect(specs).toEqual([
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: 'https://schema.org/Monday',
        opens: '09:00',
        closes: '17:00',
      },
    ]);

    // Event → the Place location carries the venue's hours (Place is the only
    // type schema.org allows `openingHoursSpecification` on).
    const e = generateSeo({
      entity: { kind: 'event', event: event({ queues: queue({ working_hours: HOURS }) }) },
      locale: 'en',
      availableLocales: AVAILABLE,
    });
    const place = e.jsonLd[0].location as { openingHoursSpecification?: unknown[] };
    expect(place.openingHoursSpecification).toHaveLength(1);

    // No hours at all → no empty array emitted.
    const none = generateSeo({
      entity: { kind: 'queue', queue: queue() },
      locale: 'en',
      availableLocales: AVAILABLE,
    });
    expect(none.jsonLd[0].hoursAvailable).toBeUndefined();
  });

  it('emits FAQPage only when the page supplies FAQ entries', () => {
    const withFaq = generateSeo({
      entity: {
        kind: 'static',
        path: '/features',
        name: 'Subscription features',
        description: 'Desc',
        faq: [{ question: 'Is attnd.io free?', answer: 'Yes.' }],
      },
      locale: 'en',
      availableLocales: AVAILABLE,
    });
    const faq = withFaq.jsonLd.find((n) => n['@type'] === 'FAQPage');
    expect(faq).toBeDefined();
    expect((faq?.mainEntity as { name: string; acceptedAnswer: { text: string } }[])[0]).toEqual({
      '@type': 'Question',
      name: 'Is attnd.io free?',
      acceptedAnswer: { '@type': 'Answer', text: 'Yes.' },
    });

    const without = generateSeo({
      entity: { kind: 'static', path: '/browse', name: 'Browse', description: null },
      locale: 'en',
      availableLocales: AVAILABLE,
    });
    expect(without.jsonLd.some((n) => n['@type'] === 'FAQPage')).toBe(false);
  });

  it('canonicalizes English-only documents to /en and drops hreflang', () => {
    const meta = generateSeo({
      entity: {
        kind: 'static',
        path: '/legal/privacy',
        name: 'Privacy Policy',
        description: 'Desc',
        englishOnly: true,
      },
      locale: 'hy',
      availableLocales: AVAILABLE,
    });
    expect(meta.canonical).toBe(`${SITE_URL}/en/legal/privacy`);
    expect(meta.alternates).toEqual([]);
    expect(meta.robots).toBe('index,follow');
    expect(meta.locale).toBe('en');
  });

  it('forces noindex for an empty or temporary page', () => {
    const meta = generateSeo({
      entity: {
        kind: 'static',
        path: '/queue-management',
        name: 'Queue management',
        description: 'Desc',
      },
      locale: 'en',
      availableLocales: AVAILABLE,
      indexable: false,
    });
    expect(meta.robots).toBe('noindex,follow');
  });

  it('emits WebSite + WebPage nodes for static pages', () => {
    const meta = generateSeo({
      entity: {
        kind: 'static',
        path: '/',
        name: 'Book local services & events',
        description: 'Desc',
      },
      locale: 'en',
      availableLocales: AVAILABLE,
    });
    const types = meta.jsonLd.map((n) => n['@type']);
    expect(types).toContain('WebPage');
    expect(types).toContain('WebSite');
    expect(meta.og.image).toBe(`${SITE_URL}/og-default.png`);
    // The brand card is a real 1200x630 asset, so its node declares the size too.
    const page = meta.jsonLd.find((n) => n['@type'] === 'WebPage');
    expect(page?.primaryImageOfPage).toEqual({
      '@type': 'ImageObject',
      url: `${SITE_URL}/og-default.png`,
      width: 1200,
      height: 630,
    });
    const site = meta.jsonLd.find((n) => n['@type'] === 'WebSite');
    const publisher = site?.publisher as { logo: { width?: number; height?: number } };
    expect(publisher.logo.width).toBe(1200);
    expect(publisher.logo.height).toBe(630);
  });

  it('emits a CollectionPage for a category', () => {
    const meta = generateSeo({
      entity: { kind: 'category', path: '/browse/food', name: 'Food & Drink', description: null },
      locale: 'en',
      availableLocales: AVAILABLE,
    });
    expect(meta.jsonLd[0]['@type']).toBe('CollectionPage');
  });

  it('canonicalizes a runtime-only static locale and hides it from index/hreflang', () => {
    const meta = generateSeo({
      entity: { kind: 'static', path: '/', name: 'Home', description: null },
      locale: 'de',
      availableLocales: AVAILABLE,
    });
    expect(meta.canonical).toBe(`${SITE_URL}/en/`);
    expect(meta.robots).toBe('noindex,follow');
    expect(meta.alternates.map((a) => a.hreflang)).not.toContain('de');
  });

  it('emits SoftwareApplication and FAQPage for a marketing landing page', () => {
    const faq = [{ question: 'Is there a free plan?', answer: 'Yes.' }];
    const meta = generateSeo({
      entity: {
        kind: 'static',
        path: '/queue-management',
        name: 'Free queue management app',
        description: 'Run a live queue.',
        faq,
        softwareApplication: { features: ['Live queue dashboard'] },
      },
      locale: 'en',
      availableLocales: AVAILABLE,
    });
    expect(meta.canonical).toBe(`${SITE_URL}/en/queue-management`);
    const types = meta.jsonLd.map((node) => node['@type']);
    expect(types).toContain('SoftwareApplication');
    expect(types).toContain('FAQPage');
    const app = meta.jsonLd.find((node) => node['@type'] === 'SoftwareApplication');
    expect(app?.applicationCategory).toBe('BusinessApplication');
    expect(app?.offers).toMatchObject({ price: 0 });
    expect(app?.featureList).toEqual(['Live queue dashboard']);
  });
});

describe('lifecycle restrictions preserve localized SEO metadata', () => {
  it.each(['draft', 'pending', 'rejected'])(
    'noindexes %s organizations and their queues/events',
    (status) => {
      const organization = org({ status });
      const q = queue({ organizations: { ...queue().organizations!, status } });
      for (const entity of [
        { kind: 'organization' as const, org: organization },
        { kind: 'queue' as const, queue: q },
        { kind: 'event' as const, event: event({ queues: q }) },
      ]) {
        const meta = generateSeo({ entity, locale: 'en', availableLocales: AVAILABLE });
        expect(meta.robots).toBe('noindex,follow');
        expect(meta.title).toContain('attnd.io');
        expect(meta.jsonLd.length).toBeGreaterThan(0);
        expect(meta.canonical).toContain('/en/');
      }
    },
  );
  it.each([
    { status: 'paused' },
    { status: 'closed' },
    { visibility: 'unlisted' },
    { is_indexable: false },
    { organizations: { ...queue().organizations!, is_indexable: false } },
  ])('noindexes ineligible queues and their event pages: %p', (overrides) => {
    const q = queue(overrides);
    expect(
      generateSeo({
        entity: { kind: 'queue', queue: q },
        locale: 'en',
        availableLocales: AVAILABLE,
      }).robots,
    ).toBe('noindex,follow');
    expect(
      generateSeo({
        entity: { kind: 'event', event: event({ queues: q }) },
        locale: 'en',
        availableLocales: AVAILABLE,
      }).robots,
    ).toBe('noindex,follow');
  });
});
