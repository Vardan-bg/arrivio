import { ScrollViewStyleReset } from 'expo-router/html';

/**
 * Root HTML document for static web export. `lang`/`dir` are rewritten per
 * locale directory by `scripts/generate-web-seo.mjs` after export (a static
 * template cannot know the visitor's locale); `en` is the safe default.
 */
export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <ScrollViewStyleReset />
      </head>
      <body>{children}</body>
    </html>
  );
}
