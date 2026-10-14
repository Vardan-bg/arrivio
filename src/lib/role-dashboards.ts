import type { UserRole } from '@/contexts/auth';
import { lhref, pathInArea } from '@/lib/i18n/href';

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

/**
 * Where a sign-out returns the visitor: the sign-in of the area they were in.
 * The area comes from the current route, not from the account's roles — a
 * multi-role account standing on the public/user pages must land on the home
 * page, never on the owner/operator entry point (that is what the persisted
 * `activeView` used to do).
 */
export function signOutLanding(pathname: string): string {
  if (pathInArea(pathname, 'owner') || pathInArea(pathname, 'organizations')) {
    return lhref('/owner/sign-in');
  }
  if (pathInArea(pathname, 'operator')) return lhref('/operator/sign-in');
  return lhref('/');
}
