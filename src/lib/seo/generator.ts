import { organizationIndexable, queueIndexable, eventIndexable } from '@/lib/seo/eligibility';
import { isRtl } from '@/lib/i18n/languages';
import { OG_IMAGE_SIZE, isOgSized, ogImageUrl } from '@/lib/images/variants';
import {
  localizeByName,
  type PublicEvent,
  type PublicOrganization,
  type PublicQueue,
} from '@/lib/public/entities';
import {
  brandOrganizationJsonLd,
  breadcrumbJsonLd,
  eventJsonLd,
  faqJsonLd,
  organizationJsonLd,
  queueJsonLd,
  softwareApplicationJsonLd,
  webPageJsonLd,
  webSiteJsonLd,
  DEFAULT_OG_IMAGE,
} from '@/lib/seo/jsonld';
import { localizedPath, localizedUrl } from '@/lib/seo/site';
import { normalizeStorageUrl } from '@/lib/storage-url';
import { staticRouteIndexable } from '@/lib/seo/route-indexability';
import type { JsonLd, SeoMeta } from '@/lib/seo/types';
import { discoveryLocales } from '@/lib/discoverability';

const SITE_NAME = 'attnd.io';
const DEFAULT_LOCALE = 'en';

export type SeoEntity =
  | { kind: 'organization'; org: PublicOrganization }
  | { kind: 'queue'; queue: PublicQueue }
  | { kind: 'event'; event: PublicEvent }
  | {
      kind: 'static';
      path: string;
      name: string;
      description: string | null;
      faq?: { question: string; answer: string }[];
      /** Marketing landing pages also emit a SoftwareApplication node. */
      softwareApplication?: { features?: string[] };
      /** Home/About pages also emit a standalone Organization node. */
      brandOrganization?: boolean;
      /**
       * Documents that only exist in English (the legal notices are excluded
       * from machine translation). Every locale serves the same text, so only
       * the /en URL is canonical and there is no hreflang cluster.
       */
      englishOnly?: boolean;
    }
  | { kind: 'category'; path: string; name: string; description: string | null };

export type GenerateSeoInput = {
  entity: SeoEntity;
  /** Requested locale (from the URL segment). */
  locale: string;
  /** All locales the site can render (enabled language codes). */
  availableLocales: string[];
  /** `false` forces noindex even when the static route is normally indexable. */
  indexable?: boolean;
};

/** Path (relative, without locale prefix) the entity is served at. */
export function entityPath(entity: SeoEntity): string {
  switch (entity.kind) {
    case 'organization':
      return `/org/${entity.org.id}`;
    case 'queue':
      return `/queues/${entity.queue.id}`;
    case 'event':
      return `/events/${entity.event.id}`;
    case 'static':
    case 'category':
      return entity.path;
  }
}

function sanitize(text: string | null | undefined): string | null {
  const value = (text ?? '').replace(/\s+/g, ' ').trim();
  return value.length ? value : null;
}

function clamp(text: string | null, max: number): string | null {
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function formatDate(iso: string, locale: string, timeZone?: string | null): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      ...(timeZone ? { timeZone } : {}),
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

/** Locales an entity actually has pages in: default + locales with text, only
 *  those the site actually exports (so hreflang never points at a missing page). */
function entityLocales(
  defaultLocale: string,
  translations: { locale: string; name: string | null; description: string | null }[],
  available: string[],
): string[] {
  return discoveryLocales(defaultLocale, translations).filter((code) => available.includes(code));
}

/** Prefer the requested locale, then the entity default, then any exported one. */
function canonicalLocale(locales: string[], requested: string, fallback: string): string {
  if (locales.includes(requested)) return requested;
  if (locales.includes(fallback)) return fallback;
  return locales[0] ?? fallback;
}

function buildAlternates(
  locales: string[],
  path: string,
  defaultLocale: string,
): SeoMeta['alternates'] {
  const alternates = locales.map((code) => ({ hreflang: code, href: localizedUrl(code, path) }));
  // x-default points at the default-language URL when we have one.
  if (locales.includes(defaultLocale)) {
    alternates.push({ hreflang: 'x-default', href: localizedUrl(defaultLocale, path) });
  }
  return alternates;
}

/**
 * Deterministically derive all SEO metadata for a page from real entity data and
 * translations. No manual titles/descriptions/JSON-LD anywhere.
 */
export function generateSeo({
  entity,
  locale,
  availableLocales,
  indexable: indexableOverride,
}: GenerateSeoInput): SeoMeta {
  const path = entityPath(entity);
  // English-only documents are canonical on /en and declare English content
  // language even when served under a translated locale path.
  const englishOnly = entity.kind === 'static' && entity.englishOnly === true;
  const contentLocale = englishOnly ? DEFAULT_LOCALE : locale;
  const dir: 'ltr' | 'rtl' = isRtl(contentLocale) ? 'rtl' : 'ltr';
  const siteLocales = availableLocales.length > 0 ? availableLocales : [DEFAULT_LOCALE];

  let title: string;
  let description: string | null;
  let canonical: string;
  let alternates: SeoMeta['alternates'];
  let indexable = true;
  const jsonLd: JsonLd[] = [];

  switch (entity.kind) {
    case 'organization': {
      const t = localizeByName(
        entity.org.organization_translations,
        locale,
        entity.org.default_locale,
      );
      title = `${t.name} · ${SITE_NAME}`;
      description = clamp(
        sanitize(t.description) ?? `${t.name}${t.city ? ` — ${t.city}` : ''} on ${SITE_NAME}`,
        300,
      );
      const locales = entityLocales(
        entity.org.default_locale,
        entity.org.organization_translations,
        siteLocales,
      );
      canonical = localizedUrl(canonicalLocale(locales, locale, entity.org.default_locale), path);
      alternates = buildAlternates(locales, path, entity.org.default_locale);
      indexable = organizationIndexable(entity.org) && locales.includes(locale);
      jsonLd.push(organizationJsonLd(entity.org, t, locale));
      jsonLd.push(
        breadcrumbJsonLd(
          [
            { name: SITE_NAME, path: '/' },
            { name: t.name, path },
          ],
          locale,
        ),
      );
      break;
    }
    case 'queue': {
      const t = localizeByName(
        entity.queue.queue_translations,
        locale,
        entity.queue.default_locale,
      );
      title = `${t.name} · ${SITE_NAME}`;
      description = clamp(
        sanitize(t.description) ?? `${t.name}${t.city ? ` — ${t.city}` : ''} on ${SITE_NAME}`,
        300,
      );
      const locales = entityLocales(
        entity.queue.default_locale,
        entity.queue.queue_translations,
        siteLocales,
      );
      canonical = localizedUrl(canonicalLocale(locales, locale, entity.queue.default_locale), path);
      alternates = buildAlternates(locales, path, entity.queue.default_locale);
      indexable = queueIndexable(entity.queue) && locales.includes(locale);
      const org = entity.queue.organizations;
      const orgText = org
        ? localizeByName(org.organization_translations, locale, org.default_locale)
        : null;
      jsonLd.push(queueJsonLd(entity.queue, t, orgText, locale));
      jsonLd.push(
        breadcrumbJsonLd(
          [
            { name: SITE_NAME, path: '/' },
            { name: t.name, path },
          ],
          locale,
        ),
      );
      break;
    }
    case 'event': {
      const q = entity.event.queues;
      const qText = q ? localizeByName(q.queue_translations, locale, q.default_locale) : null;
      const name = qText?.name || SITE_NAME;
      const date = formatDate(entity.event.starts_at, locale, entity.event.timezone);
      title = `${name} · ${date} · ${SITE_NAME}`;
      description = clamp(sanitize(qText?.description) ?? `${name} — ${date} on ${SITE_NAME}`, 300);
      const defaultLocale = q?.default_locale ?? DEFAULT_LOCALE;
      const locales = q
        ? entityLocales(defaultLocale, q.queue_translations, siteLocales)
        : siteLocales;
      canonical = localizedUrl(canonicalLocale(locales, locale, defaultLocale), path);
      alternates = buildAlternates(locales, path, defaultLocale);
      indexable = eventIndexable(entity.event) && locales.includes(locale);
      const org = q?.organizations;
      const orgText = org
        ? localizeByName(org.organization_translations, locale, org.default_locale)
        : null;
      jsonLd.push(
        eventJsonLd(entity.event, name, qText?.description ?? null, qText, orgText, locale),
      );
      jsonLd.push(
        breadcrumbJsonLd(
          [
            { name: SITE_NAME, path: '/' },
            { name, path },
          ],
          locale,
        ),
      );
      break;
    }
    case 'category':
    case 'static': {
      title = `${entity.name} · ${SITE_NAME}`;
      description = clamp(sanitize(entity.description) ?? `${entity.name} on ${SITE_NAME}`, 300);
      if (entity.kind === 'static' && entity.englishOnly) {
        // One English document served at every locale path: consolidate all
        // copies on /en and advertise no hreflang alternates.
        canonical = localizedUrl(DEFAULT_LOCALE, path);
        alternates = [];
        indexable = staticRouteIndexable(path);
      } else {
        // A fallback load can request a runtime-only locale that has no exported
        // page. Canonicalize to a build locale; the shell/SEO layer marks it
        // noindex until the next export.
        canonical = localizedUrl(canonicalLocale(siteLocales, locale, DEFAULT_LOCALE), path);
        alternates = buildAlternates(siteLocales, path, DEFAULT_LOCALE);
        indexable = staticRouteIndexable(path) && siteLocales.includes(locale);
      }
      const pageType =
        entity.kind === 'category'
          ? 'CollectionPage'
          : path.startsWith('/features')
            ? 'AboutPage'
            : 'WebPage';
      jsonLd.push(webPageJsonLd(path, entity.name, description, contentLocale, pageType));
      if (path === '/') jsonLd.push(webSiteJsonLd(contentLocale));
      if (entity.kind === 'static' && entity.brandOrganization) {
        jsonLd.push(brandOrganizationJsonLd(contentLocale));
      }
      if (entity.kind === 'static' && entity.softwareApplication) {
        jsonLd.push(
          softwareApplicationJsonLd({
            name: entity.name,
            description,
            locale: contentLocale,
            path,
            features: entity.softwareApplication.features,
          }),
        );
      }
      if (entity.kind === 'static' && entity.faq?.length) {
        jsonLd.push(faqJsonLd(entity.faq, contentLocale));
      }
      jsonLd.push(
        breadcrumbJsonLd(
          [
            { name: SITE_NAME, path: '/' },
            { name: entity.name, path },
          ],
          contentLocale,
        ),
      );
      break;
    }
  }

  const ogImage = ogImageFor(entity);
  return {
    title,
    description,
    canonical,
    alternates,
    robots:
      indexableOverride !== false && indexable && siteLocales.includes(locale)
        ? 'index,follow'
        : 'noindex,follow',
    locale: contentLocale,
    dir,
    og: {
      title,
      description,
      url: canonical,
      type: 'website',
      siteName: SITE_NAME,
      image: ogImage.url,
      ...(ogImage.width ? { imageWidth: ogImage.width, imageHeight: ogImage.height } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      image: ogImage.url,
    },
    jsonLd,
  };
}

type OgImage = { url: string; width?: number; height?: number };

/** Cover-derived image when the entity has one; brand card otherwise. */
function ogImageFor(entity: SeoEntity): OgImage {
  const raw =
    entity.kind === 'queue'
      ? entity.queue.cover_image_url
      : entity.kind === 'event'
        ? entity.event.queues?.cover_image_url
        : null;
  const cover = ogImageUrl(normalizeStorageUrl(raw));
  // Storage covers are resized by Supabase's render endpoint, so their size is
  // known; an external cover keeps its own (unknown) size.
  if (cover) return isOgSized(cover) ? { url: cover, ...OG_IMAGE_SIZE } : { url: cover };
  return { url: DEFAULT_OG_IMAGE, ...OG_IMAGE_SIZE };
}

export { localizedPath };
