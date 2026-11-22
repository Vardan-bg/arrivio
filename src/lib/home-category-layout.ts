/**
 * Layout rule for the home category chips.
 *
 * Every platform starts with one compact row of categories. "Show all
 * categories" expands that row into the wrapped grid; collapsing returns to
 * the single-line scroller. This keeps the first screen focused on discovery
 * instead of a wall of category chips on desktop web.
 */
export const DESKTOP_CATEGORY_BREAKPOINT = 1024;
export const DESKTOP_CATEGORY_MEDIA_QUERY = `(min-width: ${DESKTOP_CATEGORY_BREAKPOINT}px)`;

export function subscribeDesktopWeb(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const media = window.matchMedia(DESKTOP_CATEGORY_MEDIA_QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

export function getDesktopWebSnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(DESKTOP_CATEGORY_MEDIA_QUERY).matches;
}

export type HomeCategoryLayoutInput = {
  isWeb: boolean;
  desktopWeb: boolean;
  showAll: boolean;
};

export type HomeCategoryLayout = {
  expanded: boolean;
  showToggle: boolean;
};

export function resolveHomeCategoryLayout({
  showAll,
}: HomeCategoryLayoutInput): HomeCategoryLayout {
  return { expanded: showAll, showToggle: true };
}
