import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBottomTabsVisible } from '@/hooks/use-bottom-tabs-visible';
import { BOTTOM_TABS_HEIGHT } from '@/lib/app-tabs';

/**
 * Extra bottom padding for scrollable tab-root content.
 *
 * The tab bar is a layout sibling on web, so the viewport already ends above
 * it. On native the stack content can reach the window bottom, which left the
 * last row of long screens (e.g. the Account hub) under the bar. Native tab
 * roots therefore add the bar height plus the device inset to their scroll
 * content; every other screen gets 0, so detail pages and desktop are untouched.
 */
export function useBottomTabsContentInset(): number {
  const tabsVisible = useBottomTabsVisible();
  const insets = useSafeAreaInsets();
  if (Platform.OS === 'web' || !tabsVisible) return 0;
  return BOTTOM_TABS_HEIGHT + insets.bottom;
}
