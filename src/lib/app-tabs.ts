import type { LucideIcon } from '@/components/icons';
import {
  BarChart3,
  Bell,
  Bookmark,
  Compass,
  Home,
  List,
  MoreHorizontal,
  User,
} from '@/components/icons';

import { findLanguage } from '@/lib/i18n/languages';

export type AppTabKey =
  | 'explore'
  | 'places'
  | 'alerts'
  | 'account'
  | 'overview'
  | 'queues'
  | 'analytics'
  | 'more';

export type AppTabItem = {
  key: AppTabKey;
  labelKey: string;
  path: string;
  icon: LucideIcon;
};

/**
 * Primary destinations for the customer (user) area. Every entry is a real
 * route so the bottom bar has active state, browser history and deep links.
 *
 * "My places" used to be a local tab on the home screen. It is now `/my`: the
 * bottom bar needs a URL to point at, and the desktop home keeps the in-content
 * Browse | My places switch.
 */
export const USER_TABS: AppTabItem[] = [
  { key: 'explore', labelKey: 'nav.explore', path: '/', icon: Compass },
  { key: 'places', labelKey: 'places.title', path: '/my', icon: Bookmark },
  { key: 'alerts', labelKey: 'nav.alerts', path: '/user/watches', icon: Bell },
  { key: 'account', labelKey: 'nav.account', path: '/account', icon: User },
];

/**
 * Primary destinations for the owner (business) area. "More" is the hub for
 * organization, webhooks, subscription and security; the bar stays on owner
 * details except the Operations Room.
 */
export const OWNER_TABS: AppTabItem[] = [
  { key: 'overview', labelKey: 'nav.overview', path: '/owner', icon: Home },
  { key: 'queues', labelKey: 'nav.queues', path: '/owner/queues', icon: List },
  { key: 'analytics', labelKey: 'org.analytics', path: '/owner/analytics', icon: BarChart3 },
  { key: 'more', labelKey: 'nav.more', path: '/owner/more', icon: MoreHorizontal },
];

export type TabScope = 'user' | 'owner';

/**
 * Remove the locale prefix from a pathname. Locale codes come from the shared
 * language registry, so a real route segment (`/owner`) is never mistaken for a
 * locale. Works for both `/en/owner` and the bare `/owner` form.
 */
export function pathWithoutLocale(pathname: string): string {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.length > 0 && findLanguage(parts[0])) parts.shift();
  return parts.length > 0 ? `/${parts.join('/')}` : '/';
}

/** Paths that render without the app tab bar even for a signed-in account. */
const NO_TABS_PREFIXES = [
  '/operator',
  '/monitor',
  '/admin',
  '/verify',
  '/embed',
  '/device',
  '/payment',
  '/queues/create',
  '/organizations',
  '/invitations',
  '/pricing',
  '/solutions',
  '/about',
  '/help',
  '/download',
  '/how-it-works',
  '/features',
  '/legal',
];
const AUTH_PATH = /(\/(?:sign-in|sign-up|register|oauth-callback|forgot-password|reset-password))(?:\/|$)/;
const OPERATOR_LANDING = /\/queues\/[^/]+\/operator(?:\/|$)/;

function matchesPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/**
 * Which tab set owns this pathname. The bar stays on every signed-in surface
 * (details and forms included); only focused workspaces, auth screens and the
 * Operations Room hide it. The exceptions are deliberate: operator/monitor are
 * full-screen consoles and the Operations Room already owns its own navigation.
 */
export function tabScopeForPath(pathname: string): TabScope | null {
  const path = pathWithoutLocale(pathname);
  if (NO_TABS_PREFIXES.some((prefix) => matchesPrefix(path, prefix))) return null;
  if (AUTH_PATH.test(path) || OPERATOR_LANDING.test(path)) return null;
  if (/^\/owner\/queues\/[^/]+\/operations(?:\/|$)/.test(path)) return null;
  if (path === '/owner' || path.startsWith('/owner/')) return 'owner';
  return 'user';
}

/** True on a primary destination, where a back chevron makes no sense. */
export function isTabRoot(pathname: string): boolean {
  const path = pathWithoutLocale(pathname);
  return (
    path === '/' || [...USER_TABS, ...OWNER_TABS].some((tab) => tab.path === path)
  );
}

/** Discover/browse surfaces that belong under the Explore tab. */
const EXPLORE_PREFIXES = ['/browse', '/queues', '/org', '/events', '/news'];

export function activeTabKey(pathname: string, tabs: AppTabItem[]): AppTabKey | null {
  const path = pathWithoutLocale(pathname);
  let best: AppTabItem | null = null;
  for (const tab of tabs) {
    if (tab.path === '/') {
      if (path === '/') best = tab;
      continue;
    }
    if (matchesPrefix(path, tab.path) && (!best || tab.path.length > best.path.length)) {
      best = tab;
    }
  }
  if (best) return best.key;
  if (
    tabs.some((tab) => tab.key === 'explore') &&
    EXPLORE_PREFIXES.some((prefix) => matchesPrefix(path, prefix))
  ) {
    return 'explore';
  }
  return null;
}

/**
 * Vertical space the bar takes without the device safe-area inset. Mirrors the
 * styles in `bottom-tabs.tsx`; the support bubble uses it to stay above the
 * tab bar instead of covering the last tab.
 */
export const BOTTOM_TABS_HEIGHT = 62;

export function shouldShowBottomTabs({
  mobileTabs,
  pathname,
  hasUser,
}: {
  mobileTabs: boolean;
  pathname: string;
  hasUser: boolean;
}): boolean {
  if (!mobileTabs) return false;
  const scope = tabScopeForPath(pathname);
  if (scope === 'owner') return true;
  return scope === 'user' && hasUser;
}
