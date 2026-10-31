import en from '@/i18n/locales/en.json';
import {
  COOKIE_VERSION,
  LEGAL_DOCUMENTS,
  LEGAL_EFFECTIVE_DATE,
  LEGAL_ENTITY_NAME,
  LEGAL_MIN_AGE,
  PRIVACY_VERSION,
  TERMS_VERSION,
} from '@/lib/legal';
import { LEGAL_DOC_META, legalSectionKey } from '@/lib/legal/documents';

function lookup(path: string): unknown {
  return path.split('.').reduce<any>((node, part) => node?.[part], en);
}

describe('legal documents', () => {
  it('has a title, summary and every declared section in English', () => {
    for (const id of LEGAL_DOCUMENTS) {
      const meta = LEGAL_DOC_META[id];
      expect(typeof lookup(meta.titleKey)).toBe('string');
      expect(typeof lookup(meta.summaryKey)).toBe('string');
      for (let index = 1; index <= meta.sectionCount; index += 1) {
        const heading = lookup(legalSectionKey(id, index, 'heading'));
        const body = lookup(legalSectionKey(id, index, 'body'));
        expect(typeof heading).toBe('string');
        expect((heading as string).trim()).not.toBe('');
        expect(typeof body).toBe('string');
        expect((body as string).trim().length).toBeGreaterThan(80);
      }
    }
  });

  it('keeps one canonical path per document and versioned consent', () => {
    const paths = LEGAL_DOCUMENTS.map((id) => LEGAL_DOC_META[id].path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(TERMS_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(PRIVACY_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(COOKIE_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(LEGAL_EFFECTIVE_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(LEGAL_ENTITY_NAME.length).toBeGreaterThan(0);
    expect(LEGAL_MIN_AGE).toBeGreaterThanOrEqual(13);
  });

  it('does not leave unresolved english keys in policy bodies', () => {
    for (const id of LEGAL_DOCUMENTS) {
      const meta = LEGAL_DOC_META[id];
      for (let index = 1; index <= meta.sectionCount; index += 1) {
        const body = lookup(legalSectionKey(id, index, 'body')) as string;
        expect(body).not.toMatch(/^legal\.docs\./);
        expect(body).not.toContain('undefined');
      }
    }
  });
});
