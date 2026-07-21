# Arrivio — Conventions

## Code style

- Path aliases: `@/*` → `src/*`, `@/assets/*` → `assets/*` (per tsconfig `paths`).
- Component file names: **kebab-case** (`themed-text.tsx`, NOT `ThemedText.tsx`).
- `.web.tsx` suffix for web-specific platform splits (e.g. `animated-icon.web.tsx`, `use-color-scheme.web.ts`).
- **No comments** in code unless explicitly requested.
- NativeWind Tailwind classes via `className` prop; avoid `StyleSheet.create` when styling is simple.
- `StyleSheet.create` at bottom of file for complex styles (existing pattern in screen files).
- Import order: React/external libs → blank line → `@/*` internal → blank line → types.

## TypeScript

- Strict mode enabled.
- `import type` for type-only imports.
- Use `Tables<'table_name'>` and `TablesInsert<'table_name'>` from `@/types/database` for Supabase row types.
- Generated types in `src/types/database.ts` — regenerate after schema changes.
- Async component data: `useFocusEffect` + `useCallback` for initial load. `useEffect` for subscriptions.

## React patterns

- `@testing-library/react-native` v14 `render()` returns a Promise — always `await render(...)`.
- Realtime subscription channels named like `tickets:${queueId}`.
- State merging for Realtime deltas: use `setState((prev) => ...)` updater form, never `setState(...)` with stale closure.
- Cancelled tickets use `status: 'cancelled'` — not deleted.
- Position: append-only on insert; gaps on cancellation (recalc not yet implemented).

## i18n

- Key pattern: `scope.key` (e.g. `queue.callNext`, `common.loading`, `auth.signIn`).
- Interpolation with `t('key', { count })` for plurals.
- New language: add JSON in `src/i18n/locales/`, register in `src/i18n/index.ts` `resources`.

## Domain invariants

- THREE distinct category concepts (see `mem:core`). Do not confuse `QUEUE_CATEGORIES` constant, `queue_assignments` tree, and legacy `categories` table.
- `ticket_status` enum: `waiting` (NOT `pending`). `invitation_status` still uses `pending` — different enum.
- Operator invite: URL includes `token` param. Entry/sign-in/sign-up auto-redeems via `redeemInvitation(token)` + `refreshProfile()`.

## Guards / routing

- `RequireRole` in `src/lib/guards.tsx` — waits for profile before rendering (passes `loading` state).
- Group layouts: `owner/_layout.tsx`, `operator/_layout.tsx` own Stack + guard. `(app)/_layout.tsx` registers groups with `headerShown: false`.
- Role switcher: only `user` + `owner` options (operator removed — entered only via invitation).
- Operator sign-in: email always editable.
