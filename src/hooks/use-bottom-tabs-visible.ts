import { usePathname } from 'expo-router';

import { useAuth } from '@/contexts/auth';
import { useMobileTabs } from '@/hooks/use-mobile-tabs';
import { shouldShowBottomTabs } from '@/lib/app-tabs';

/** True when a bottom tab bar is currently on screen (any role). */
export function useBottomTabsVisible(): boolean {
  const mobileTabs = useMobileTabs();
  const pathname = usePathname();
  const { user } = useAuth();
  return shouldShowBottomTabs({ mobileTabs, pathname, hasUser: Boolean(user) });
}
