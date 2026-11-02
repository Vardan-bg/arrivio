import { useEffect } from 'react';

import { useBottomTabsVisible } from '@/hooks/use-bottom-tabs-visible';
import { BOTTOM_TABS_HEIGHT } from '@/lib/app-tabs';

/**
 * Crisp renders its own floating launcher on web, so this component only marks
 * the page while the bottom tabs are visible. `global.css` uses that class to
 * lift the Crisp launcher above the tab bar instead of covering the last tab.
 *
 * The selector targets the stable attributes Crisp puts on its launcher
 * (`#crisp-chatbox div[role="button"][aria-expanded]`), not the hashed class
 * names.
 */
export function SupportBubble() {
  const tabsVisible = useBottomTabsVisible();

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.classList.toggle('has-bottom-tabs', tabsVisible);
    root.style.setProperty('--bottom-tab-bar-height', `${BOTTOM_TABS_HEIGHT}px`);
    return () => root.classList.remove('has-bottom-tabs');
  }, [tabsVisible]);

  return null;
}
