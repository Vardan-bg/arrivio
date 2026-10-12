import type { UserRole } from '@/contexts/auth';
import { lhref } from '@/lib/i18n/href';

/**
 * Landing route for a role switch. A function, never a module-level map:
 * `lhref` reads the active locale when it runs, so a map built at import time
 * freezes the default locale and every role switch lands on `/en/...` — which
 * also flips the whole UI to English, because the `[locale]` layout treats the
 * URL segment as the app language.
 */
export function dashboardForRole(role: UserRole): string {
  switch (role) {
    case 'owner':
      return `${lhref('')}/owner`;
    case 'operator':
      return `${lhref('')}/operator`;
    case 'reviewer':
      return `${lhref('')}/admin/orgs`;
    default:
      return lhref('/');
  }
}
