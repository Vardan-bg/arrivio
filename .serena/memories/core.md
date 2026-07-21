# Arrivio — Core

Cross-platform queue / event-booking / attendance app. One codebase (Expo Router), three modes: walk-in queue (FIFO), scheduled booking (time slots), attendance/RSVP (QR check-in).

## Source map

```
src/
  app/                        # Expo Router file-based routes
    _layout.tsx               # Root: AuthProvider → LocationProvider → Slot
    (auth)/                   # Sign-in / sign-up screens
    (app)/                    # Authenticated screens
      _layout.tsx             # Stack with HeaderRight (sign-out + role switch)
      index.tsx               # Redirects by role: owner/user/operator dashboard
      user.tsx                # User dashboard (browse tab + my tickets)
      owner/                  # Owner flow (create queue, manage, operators, assignments)
      operator/               # Operator flow (duty page per queue)
      user/                   # User browse (category → org → queue → book wizard)
      invitations.tsx         # Operator pending invitations list
      create-org.tsx          # Create organization
      organizations/          # My orgs listing
      queues/                 # Queue create wizard
    queues/[id]/              # Public: operator sign-in/sign-up via invite
    explore.tsx               # Dev/sandbox screen
  components/                 # UI kit (themed-text, themed-view, button, segmented, animated-icon)
  constants/                  # Colors, theme (Spacing, Fonts), QUEUE_CATEGORIES
  contexts/                   # auth.tsx (role derivation, signUp/signIn/switchView), location.tsx (GPS + manual)
  hooks/                      # use-theme, use-color-scheme, use-queue-tickets-realtime
  i18n/                       # i18next + react-i18next. Locales: en.json, es.json
  lib/
    supabase.ts               # createClient with AsyncStorage for native
    guards.tsx                # RequireRole component (waits for profile)
    api/                      # Data access: tickets, queues, operators, browse, invitations, queue-assignments, orgs, categories
    verification.ts           # QR/OTP/geo verification stubs
    analytics.ts              # Analytics snapshot queries
    geocode.ts                # Reverse geocode helper
    constants/                # Countries list, QUEUE_CATEGORIES
  types/
    database.ts               # Generated Supabase types (Tables/Enums)
```

## Role system

Three roles from `profiles` table booleans: `is_queue_owner`, `is_operator`, `is_admin`.
Priority: is_queue_owner → owner, is_operator → operator, else user.
Role switcher shows only user + owner (operator entered only via invite — removed from switcher).
Role guards: `RequireRole` in `src/lib/guards.tsx` — waits for profile before rendering.

## Domain model

- Queue = one primitive, three modes (`queue_mode` enum: queue/booking/attendance).
- THREE distinct category concepts (do not conflate):
  1. `QUEUE_CATEGORIES` constant = top-level classification stored as TEXT on `queues.category`.
  2. `queue_assignments` = per-queue service tree via `parent_id`. Operators assigned to leaves.
  3. `categories` TABLE = legacy per-queue tree (deprecated, 0 FK references).
- `ticket_status` enum: waiting/called/in_progress/completed/cancelled/no_show.
  Was `pending` — renamed to `waiting` 2026-07-21 (rows auto-migrated).
- `invitation_status` enum: pending/accepted/expired/revoked (separate from ticket_status).
- Booking: `ticket_number` = TKT-XXX, `confirmation_code` = random 4-digit, `position` = next seq.

## Key invariants

- `@testing-library/react-native` v14 `render()` returns a Promise — always `await render(...)`.
- Expo SDK 57 + React 19 + RN 0.86 + New Architecture.
- Caveman mode enabled in AGENTS.md (terse output). See `mem:conventions`.
- Read `mem:tech_stack`, `mem:suggested_commands`, `mem:conventions`, `mem:task_completion`.
