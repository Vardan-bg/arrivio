/**
 * Layout rule for the home category chips.
 *
 * Native always uses the compact one-row scroller with a "Show all categories"
 * toggle. On web only a desktop-width viewport keeps the fully wrapped grid;
 * tablet- and phone-sized web views behave like the app.
 *
 * On web the home page keeps the expanded DOM and applies the compact row
 * through CSS before first paint. The pure rule below still controls native
 * expansion; other consumers can subscribe to the shared desktop breakpoint.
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
  isWeb,
  desktopWeb,
  showAll,
}: HomeCategoryLayoutInput): HomeCategoryLayout {
  const wide = isWeb && desktopWeb;
  return { expanded: showAll || wide, showToggle: !wide };
}
