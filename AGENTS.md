# Arrivio

Cross-platform queue / event-booking / attendance app. One codebase (Expo
Router: iOS + Android + Web + installable PWA). International from day one
(i18n, multi-region).

## Stack

- **App**: Expo Router (React Native + React Native Web), TypeScript strict.
  SDK 57, React 19, RN 0.86, New Architecture.
- **Styling**: NativeWind (Tailwind classes via `className`). Config:
  `tailwind.config.js`, `babel.config.js`, `metro.config.js`. Content glob
  covers `src/**/*.{js,jsx,ts,tsx}`.
- **Backend**: Supabase (Postgres + Auth + Realtime + Storage + Edge
  Functions). Local structure under `supabase/` (migrations, functions).
  Client wrapper: `src/lib/supabase.ts`. Env vars: `EXPO_PUBLIC_SUPABASE_URL`,
  `EXPO_PUBLIC_SUPABASE_ANON_KEY` (copy `.env.example` -> `.env`).
- **i18n**: i18next + react-i18next + expo-localization. Locale files:
  `src/i18n/locales/*.json`. Add a new language by adding a JSON file and
  registering it in `src/i18n/index.ts`'s `resources`.
- **Testing**: Jest + jest-expo + @testing-library/react-native for
  unit/component tests (`npm test`). Playwright for web e2e (`npm run
  test:e2e`), config in `playwright.config.ts`, specs in `e2e/`.
  **Note**: `@testing-library/react-native` v14 `render()` returns a
  Promise (React 19 concurrent) — always `await render(...)`.
- **Lint/format**: eslint-config-expo (flat config) + Prettier
  (prettier-plugin-tailwindcss sorts className strings). `npm run lint`.

## Domain model (see chat history / product doc for full detail)

One flexible primitive, three modes, shared backend concepts (org,
categories, operators, verification, notifications, analytics):

1. **Walk-in Queue** — FIFO/priority, live position, no fixed schedule.
2. **Scheduled Booking** — calendar + time slots, capacity per slot.
3. **Attendance/Check-in** — roster/RSVP, QR check-in, no position tracking.

Owner creation flow is a short wizard: pick mode first, then only show
fields relevant to that mode (progressive disclosure) — never expose the
full shared schema to the user directly.

## Conventions

- Path aliases: `@/*` -> `src/*`, `@/assets/*` -> `assets/*` (see
  `tsconfig.json`).
- Component file names: kebab-case (`themed-text.tsx`, not `ThemedText.tsx`).
- `.web.tsx` suffix for web-specific implementations (platform split),
  matching existing pattern (`animated-icon.web.tsx`, `use-color-scheme.web.ts`).
- Expo's API surface moves fast — when in doubt about a current Expo/RN API,
  use the Context7 MCP (see below) rather than assuming from memory.

## MCP tools available in this project (`opencode.json`)

- **context7** — fetch current, version-accurate docs for a library (Expo,
  Supabase, RN packages) directly into context. Use before writing code
  against an API you're not 100% sure of.
- **playwright** — browser automation. Use to actually load the web build
  and verify a flow/screenshot instead of assuming.
- **serena** — semantic code navigation/editing (symbol-level, via language
  server). Prefer this over reading whole files once the codebase grows
  past a handful of files — jump to/edit a symbol directly instead of
  dumping full file contents.
- **supabase** — direct DB/schema access. Currently `enabled: false` in
  `opencode.json` — flip to `true` and fill in `--project-ref` +
  `SUPABASE_ACCESS_TOKEN` once a Supabase project exists.

## Caveman mode

Enabled for this project (terse output). `/caveman <level>` to change level,
"normal mode" to pause. Once we have more instruction files worth shrinking,
run `/caveman-compress` on them for permanent input-token savings.
