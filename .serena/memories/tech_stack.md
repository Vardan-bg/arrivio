# Arrivio — Tech Stack

## App

- **Framework**: Expo SDK 57, Expo Router (file-based routing), React 19.2, RN 0.86, New Architecture.
- **Language**: TypeScript strict (`tsconfig.json` extends `expo/tsconfig.base`)
- **Styling**: NativeWind 4 (Tailwind via `className`), dark mode via `class` strategy. Metro config uses `withNativeWind`.
- **Bundler**: Metro (Expo default), babel-preset-expo with `jsxImportSource: 'nativewind'`.

## Backend

- **Supabase**: Postgres + Auth + Realtime + Storage.
  - Client: `@supabase/supabase-js` ^2.110.7, wrapped in `src/lib/supabase.ts`.
  - Env vars: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` in `.env`.
  - Supabase CLI available (`supabase` in devDependencies).
- **Realtime**: Enabled on `tickets` table via `supabase_realtime` publication. Subscriptions via `postgres_changes` in supabase-js.

## i18n

- **i18next** ^26.3 + **react-i18next** ^17 + **expo-localization**.
- Locale files: `src/i18n/locales/{en,es}.json`. Add language by creating JSON + registering in `src/i18n/index.ts` `resources`.
- Device locale auto-detected; falls back to `en`.

## Testing

- **Unit**: Jest 29 + jest-expo + @testing-library/react-native ^14.
  Config in `package.json` (jest preset). Run: `npm test`.
- **E2E**: Playwright ^1.61, config in `playwright.config.ts`, specs in `e2e/`.
  Uses chrome, base URL `http://localhost:8081`. Run: `npm run test:e2e`.

## Lint/format

- **ESLint**: `eslint-config-expo` ^57 (flat config). Run: `npm run lint` (alias for `expo lint`).
- **Prettier**: ^3.9 with `prettier-plugin-tailwindcss` (sorts className). Config file likely present.
- **TypeScript**: ~6.0.3. Check: `npx tsc --noEmit`.

## Key dependencies

- `nativewind` ^4.2, `tailwindcss` ^3.4
- `react-native-reanimated` 4.5, `react-native-gesture-handler` ~2.32
- `react-native-safe-area-context`, `react-native-screens`, `react-native-web` ~0.21
- `expo-location` ~57 (GPS), `expo-clipboard` ~57, `expo-image` ~57
- `i18next` ^26.3, `react-i18next` ^17
- `ws` ^8 (WebSocket for Realtime on native)

## MCP tools available

- **context7**: Fetch current library docs. Use before writing against Expo/Supabase/RN APIs.
- **serena**: Semantic code navigation (symbol-level). Prefer over full-file reads for large files.
- **playwright**: Browser automation for web verification.
- **supabase**: Direct DB access. Currently `enabled: false` in `opencode.json` — use `supabase_execute_sql` / `supabase_apply_migration` tools instead.
