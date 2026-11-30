export const ADMIN_SECTIONS = [
  'overview',
  'health',
  'users',
  'queues',
  'orgs',
  'editorial',
  'indexing',
  'languages',
  'discovery',
  'promotions',
  'pricing',
  'support',
  'ai',
] as const;
export type AdminSection = (typeof ADMIN_SECTIONS)[number];
export function adminSectionPath(section: AdminSection): string {
  return section === 'overview' ? '/admin' : '/admin/' + section;
}
export function isAdminSection(value: unknown): value is AdminSection {
  return typeof value === 'string' && ADMIN_SECTIONS.includes(value as AdminSection);
}
