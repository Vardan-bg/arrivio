import type { LegalDocumentId } from '@/lib/legal';

export type LegalDocumentMeta = {
  id: LegalDocumentId;
  path: string;
  titleKey: string;
  summaryKey: string;
  sectionCount: number;
};

/**
 * The legal pages are rendered from the same English source through i18n keys,
 * so the translation pipeline can localize them and every locale links to the
 * same canonical section structure. English is authoritative when a translated
 * copy differs; the Terms say so.
 */
export const LEGAL_DOC_META: Record<LegalDocumentId, LegalDocumentMeta> = {
  privacy: {
    id: 'privacy',
    path: '/legal/privacy',
    titleKey: 'legal.docs.privacy.title',
    summaryKey: 'legal.docs.privacy.summary',
    sectionCount: 12,
  },
  terms: {
    id: 'terms',
    path: '/legal/terms',
    titleKey: 'legal.docs.terms.title',
    summaryKey: 'legal.docs.terms.summary',
    sectionCount: 13,
  },
  cookies: {
    id: 'cookies',
    path: '/legal/cookies',
    titleKey: 'legal.docs.cookies.title',
    summaryKey: 'legal.docs.cookies.summary',
    sectionCount: 8,
  },
  registration: {
    id: 'registration',
    path: '/legal/registration',
    titleKey: 'legal.docs.registration.title',
    summaryKey: 'legal.docs.registration.summary',
    sectionCount: 10,
  },
  subscriptions: {
    id: 'subscriptions',
    path: '/legal/subscriptions',
    titleKey: 'legal.docs.subscriptions.title',
    summaryKey: 'legal.docs.subscriptions.summary',
    sectionCount: 11,
  },
  'account-deletion': {
    id: 'account-deletion',
    path: '/legal/account-deletion',
    titleKey: 'legal.docs.account-deletion.title',
    summaryKey: 'legal.docs.account-deletion.summary',
    sectionCount: 8,
  },
};

export function legalSectionKey(
  id: LegalDocumentId,
  index: number,
  field: 'heading' | 'body',
): string {
  return `legal.docs.${id}.sections.s${index}.${field}`;
}
