/**
 * Public legal policy metadata shared by the app, the web export and the
 * backend. Bump a version whenever the corresponding document changes in a way
 * that needs fresh acceptance (signup records the accepted versions).
 *
 * The legal entity, contact address and governing-law jurisdiction are
 * deployment facts, not product constants: set them in the environment before
 * publishing. `docs/LEGAL_REVIEW.md` lists every claim that needs human review.
 */
export const TERMS_VERSION = '2026-10-31';
export const PRIVACY_VERSION = '2026-10-31';
export const COOKIE_VERSION = '2026-11-04';
export const LEGAL_EFFECTIVE_DATE = '2026-11-04';

function envValue(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : fallback;
}

/** Operator shown in the documents. Replace with the registered entity name. */
export const LEGAL_ENTITY_NAME = envValue(
  typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_LEGAL_ENTITY_NAME : undefined,
  'attnd.io',
);

/** Privacy/support contact. Must be a monitored, deliverable mailbox. */
export const LEGAL_CONTACT_EMAIL = envValue(
  typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_LEGAL_CONTACT_EMAIL : undefined,
  'support@attnd.io',
);

/** Postal/registered address, if one must be published in your jurisdiction. */
export const LEGAL_ENTITY_ADDRESS = envValue(
  typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_LEGAL_ENTITY_ADDRESS : undefined,
  '',
);

/** Governing law named in the Terms. */
export const LEGAL_JURISDICTION = envValue(
  typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_LEGAL_JURISDICTION : undefined,
  'the Republic of Armenia',
);

/** Minimum age stated in the Terms and Registration Policy. */
export const LEGAL_MIN_AGE = 16;

export const LEGAL_DOCUMENTS = [
  'privacy',
  'terms',
  'cookies',
  'registration',
  'subscriptions',
  'account-deletion',
] as const;

export type LegalDocumentId = (typeof LEGAL_DOCUMENTS)[number];

/** Consent versions recorded at signup and shown in the account screen. */
export const POLICY_VERSIONS = {
  terms: TERMS_VERSION,
  privacy: PRIVACY_VERSION,
} as const;

export type PolicyKind = keyof typeof POLICY_VERSIONS;
