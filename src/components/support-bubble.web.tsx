import { useEffect } from 'react';

import { useBottomTabsVisible } from '@/hooks/use-bottom-tabs-visible';
import { MOBILE_TABS_MEDIA_QUERY } from '@/hooks/use-mobile-tabs';
import { BOTTOM_TABS_HEIGHT } from '@/lib/app-tabs';

/**
 * Crisp renders its own floating launcher on web, so this component only marks
 * the page while the bottom tabs are visible. `global.css` uses that class to
 * lift the Crisp launcher above the tab bar instead of covering the last tab.
 *
 * It also sets `crisp-mobile`, which peeks the launcher half behind the right
 * edge on phone widths. That width test is JS on purpose: the bundler rewrites
 * `@media (max-width: …)` to the newer `(width <= …)` range syntax, which older
 * Chromium builds (e.g. Yandex Browser) ignore.
 *
 * The selectors target the stable attributes Crisp puts on its launcher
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

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    if (typeof window.matchMedia !== 'function') return;
    const root = document.documentElement;
    const media = window.matchMedia(MOBILE_TABS_MEDIA_QUERY);
    const apply = () => root.classList.toggle('crisp-mobile', media.matches);
    apply();
    if (typeof media.addEventListener === 'function') media.addEventListener('change', apply);
    else if (typeof media.addListener === 'function') media.addListener(apply);
    return () => {
      root.classList.remove('crisp-mobile');
      if (typeof media.removeEventListener === 'function') {
        media.removeEventListener('change', apply);
      } else if (typeof media.removeListener === 'function') media.removeListener(apply);
    };
  }, []);

  return null;
}
