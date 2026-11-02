import type { LucideIcon } from 'lucide-react-native';
import {
  BarChart3,
  Bell,
  Bookmark,
  Compass,
  Home,
  List,
  MoreHorizontal,
  User,
} from 'lucide-react-native';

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
 * organization, webhooks, subscription and security; deep queue screens keep
 * the tab bar hidden.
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

/**
 * Which tab set owns this pathname. Returns null for every non-root screen, so
 * the bar disappears on details, forms and action pages.
 */
export function tabScopeForPath(pathname: string): TabScope | null {
  const path = pathWithoutLocale(pathname);
  if (USER_TABS.some((tab) => tab.path === path)) return 'user';
  if (OWNER_TABS.some((tab) => tab.path === path)) return 'owner';
  return null;
}

export function activeTabKey(pathname: string, tabs: AppTabItem[]): AppTabKey | null {
  const path = pathWithoutLocale(pathname);
  return tabs.find((tab) => tab.path === path)?.key ?? null;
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
