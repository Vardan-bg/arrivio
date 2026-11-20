export type SolutionIndustry =
  | 'healthcare'
  | 'beauty'
  | 'restaurants'
  | 'retail'
  | 'government';

export type SolutionPage = {
  slug: SolutionIndustry;
  path: string;
  labelKey: string;
  /** Short one-line summary used by the hub cards and nav. */
  summaryKey: string;
};

/**
 * Industry landing pages. Keep one page per real search intent: each slug is a
 * separate indexable URL, so category queries have a page to land on.
 */
export const SOLUTION_PAGES: SolutionPage[] = [
  {
    slug: 'healthcare',
    path: '/solutions/healthcare',
    labelKey: 'marketing.solutions.healthcare.label',
    summaryKey: 'marketing.solutions.healthcare.summary',
  },
  {
    slug: 'beauty',
    path: '/solutions/beauty',
    labelKey: 'marketing.solutions.beauty.label',
    summaryKey: 'marketing.solutions.beauty.summary',
  },
  {
    slug: 'restaurants',
    path: '/solutions/restaurants',
    labelKey: 'marketing.solutions.restaurants.label',
    summaryKey: 'marketing.solutions.restaurants.summary',
  },
  {
    slug: 'retail',
    path: '/solutions/retail',
    labelKey: 'marketing.solutions.retail.label',
    summaryKey: 'marketing.solutions.retail.summary',
  },
  {
    slug: 'government',
    path: '/solutions/government',
    labelKey: 'marketing.solutions.government.label',
    summaryKey: 'marketing.solutions.government.summary',
  },
];

export function isSolutionIndustry(value: string): value is SolutionIndustry {
  return SOLUTION_PAGES.some((page) => page.slug === value);
}
