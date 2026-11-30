import en from '@/i18n/locales/en.json';
import {
  BEST_ARTICLES,
  bestArticle,
  bestLink,
  bestShape,
  orderedKeys,
  type BestArticleMeta,
} from '@/lib/marketing/best';

function tableRows(article: BestArticleMeta): string[][] {
  const shape = bestShape(article.slug);
  if (!shape) return [];
  return orderedKeys(shape.sections).flatMap((sectionIndex) => {
    const table = shape.sections[sectionIndex].table;
    if (!table) return [];
    return orderedKeys(table.rows).map((rowIndex) =>
      orderedKeys(table.rows[rowIndex]).map((cellIndex) => table.rows[rowIndex][cellIndex]),
    );
  });
}

function tableRow(article: BestArticleMeta, tool: string): string[] | undefined {
  return tableRows(article).find((cells) => cells[0] === tool);
}

describe('best of 2027 marketing articles', () => {
  it('ships every article with a resolvable English source shape', () => {
    for (const article of BEST_ARTICLES) {
      expect(bestArticle(article.slug)).toEqual(article);
      expect(bestShape(article.slug)).not.toBeNull();
    }
  });

  it('presents queueapp.us as a live vendor, not an offline historical entry', () => {
    for (const article of BEST_ARTICLES) {
      const row = tableRow(article, 'queueapp.us');
      expect(row).toBeDefined();
      expect(row?.[1]).not.toMatch(/offline|historical/i);
      expect(row?.[2]).not.toMatch(/not available|domain offline/i);
    }

    expect(JSON.stringify(en.best)).not.toMatch(
      /offline|historical reference|not running|does not resolve/i,
    );
  });

  it('advertises attnd.io pricing as a free plan with paid tiers', () => {
    for (const article of BEST_ARTICLES) {
      expect(tableRow(article, 'attnd.io')?.[2]).toBe('Free plan; paid tiers');
    }
  });

  it('links every vendor name in a comparison table', () => {
    for (const article of BEST_ARTICLES) {
      const shape = bestShape(article.slug);
      for (const sectionIndex of orderedKeys(shape?.sections)) {
        const table = shape?.sections[sectionIndex].table;
        for (const rowIndex of orderedKeys(table?.rows)) {
          expect(
            bestLink(article.slug, `sections.${sectionIndex}.table.rows.${rowIndex}.0`),
          ).toBeTruthy();
        }
      }
    }
  });

  it('explains that the app is optional for guests and visitors', () => {
    const installFaqs = BEST_ARTICLES.flatMap((article) => {
      const shape = bestShape(article.slug);
      return orderedKeys(shape?.faqs)
        .map((index) => shape!.faqs[index])
        .filter((faq) => /install an app/i.test(faq.question));
    });

    expect(installFaqs.length).toBeGreaterThan(0);
    for (const faq of installFaqs) {
      expect(faq.answer).toMatch(/browser/i);
      expect(faq.answer).toMatch(/optional/i);
    }
  });
});
