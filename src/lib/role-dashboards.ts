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
 * The view a route belongs to. `user` is the fallback: the user area is
 * everything that is not an owner/operator/reviewer/monitor route. Used to keep
 * `activeView` in step with where the visitor actually is — opening the user
 * home (`/en`) as an owner must show the user view, not the persisted one.
 */
export function roleForPath(pathname: string): UserRole {
  if (
    pathInArea(pathname, 'owner') ||
    pathInArea(pathname, 'organizations') ||
    pathInArea(pathname, 'create-org') ||
    pathInArea(pathname, 'invitations') ||
    /\/queues\/create\/?$/.test(pathname)
  ) {
    return 'owner';
  }
  if (pathInArea(pathname, 'operator')) return 'operator';
  if (pathInArea(pathname, 'admin')) return 'reviewer';
  if (pathInArea(pathname, 'monitor')) return 'monitor';
  return 'user';
}

export type RoleProfile = {
  is_queue_owner: boolean;
  is_operator: boolean;
  is_admin?: boolean;
  is_reviewer?: boolean;
};

/**
 * Views a profile can open. `user` is always available — every account, whatever
 * owner/operator/reviewer flags it carries, is a user and can open the user area.
 */
export function availableRolesFor(p: RoleProfile): UserRole[] {
  const roles: UserRole[] = ['user'];
  if (p.is_queue_owner) roles.push('owner');
  if (p.is_operator) roles.push('operator');
  if (p.is_admin || p.is_reviewer) roles.push('reviewer');
  return roles;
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
