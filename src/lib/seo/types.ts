export type PageType = 'organization' | 'queue' | 'event' | 'category' | 'static';

export type JsonLd = Record<string, unknown>;

/** Common allowlisted text consumed by the static Markdown/llms publisher.
 * Entity discovery audit payloads remain a separate, backward-compatible API.
 */
export type PublicMarkdownDocument = {
  schemaVersion: 1;
  kind: 'organization' | 'queue' | 'event' | 'editorial';
  url: string;
  locale: string;
  sourceLocale: string;
  title: string;
  eligible: boolean;
  facts: { key: string; value: string }[];
};

export type SeoAlternate = { hreflang: string; href: string };

/**
 * The full, derived SEO payload for one page in one locale. Pure data — no
 * React — so the same object drives static `<Head>`, server `generateMetadata`,
 * sitemap generation and tests.
 */
export type SeoMeta = {
  title: string;
  description: string | null;
  canonical: string;
  alternates: SeoAlternate[];
  /** 'index,follow' or 'noindex,follow' (indexing flag; never blocks crawling). */
  robots: string;
  locale: string;
  dir: 'ltr' | 'rtl';
  og: {
    title: string;
    description: string | null;
    url: string;
    type: string;
    siteName: string;
    image?: string;
    /** Only set when the dimensions are actually known (brand card, or a
     *  Storage-resized cover) — chat apps use them to lay out the preview. */
    imageWidth?: number;
    imageHeight?: number;
  };
  twitter: {
    card: 'summary' | 'summary_large_image';
    title: string;
    description: string | null;
    image?: string;
  };
  jsonLd: JsonLd[];
};
