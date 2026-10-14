import { ScrollViewStyleReset } from 'expo-router/html';

import { THEME_STORAGE_KEY } from '@/constants/theme';

/**
 * Root HTML document for static web export. `lang`/`dir` are rewritten per
 * locale directory by `scripts/generate-web-seo.mjs` after export (a static
 * template cannot know the visitor's locale); `en` is the safe default.
 *
 * The inline script is the pre-paint theme bootstrap: it reads the same
 * preference the app stores (`THEME_STORAGE_KEY`), falls back to the OS setting,
 * and toggles the `dark` class on `<html>`. All colors on web are CSS variables
 * keyed off that class (`global.css`), so the very first paint is already in the
 * right theme — before the bundle loads and without any hydration mismatch. It
 * must stay inline (no `defer`) and dependency-free; the SEO rewrite only
 * touches the `<html>` tag, so this survives per-locale processing.
 */
const THEME_BOOTSTRAP = `(function(){try{var p=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});var d=p==='dark'||(p!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})();`;

export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
        <ScrollViewStyleReset />
      </head>
      <body>{children}</body>
    </html>
  );
}
