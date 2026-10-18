# UI page audit — content column & card radius

Status: applied. Branch-local (not committed). Verified on the local dev plane.

## What was wrong

Two drifts across the pages:

1. **Content column drift.** Page bodies used six widths (`460` / `640` / `720` /
   `800` / `960`) or **no cap at all**. The uncapped pages stretched full-bleed on
   tablet/desktop (a rounded card floating in a wide empty band) while others sat
   in a centred column — the "some have spaces around, some don't" symptom.
2. **Card radius drift.** Card surfaces used `12` / `14` / `16` / `20`; the system
   default is `16` (`Spacing.three`).

## The fix

One shared primitive in [`src/constants/theme.ts`](../src/constants/theme.ts):

```ts
export const MaxContentWidth = 800;   // app / detail / form screens
export const MaxWideWidth = 960;      // public discovery grids (home, browse)
export function contentColumn(maxWidth = MaxContentWidth) {
  return { width: '100%', maxWidth, alignSelf: 'center' };
}
```

`contentColumn()` / `contentColumn(MaxWideWidth)` is now spread into every page
body's `list` / `scroll` style; redundant inline `{ maxWidth: MaxContentWidth }`
overrides were removed. Page-level card radii were normalised to `Spacing.three`.

## Pages (dev server: http://localhost:8081)

`<id>` = a real row id; substitute any from the browse lists.

### Public (locale-prefixed)

| Page | Route | Source |
| --- | --- | --- |
| Home feed | [/en](http://localhost:8081/en) | [`src/app/[locale]/index.tsx`](../src/app/[locale]/index.tsx) |
| Browse index | [/en/browse](http://localhost:8081/en/browse) | [`src/app/[locale]/browse.tsx`](../src/app/[locale]/browse.tsx) |
| Category | [/en/browse/healthcare](http://localhost:8081/en/browse/healthcare) | [`src/app/[locale]/browse/[category].tsx`](../src/app/[locale]/browse/[category].tsx) |
| Org queues | [/en/browse/org/&lt;id&gt;](http://localhost:8081/en/browse/healthcare) | [`src/app/[locale]/browse/org/[id].tsx`](../src/app/[locale]/browse/org/[id].tsx) |
| Org (public) | `/en/org/<id>` | [`src/app/[locale]/org/[id].tsx`](../src/app/[locale]/org/[id].tsx) *(via PublicShell)* |
| Queue detail | `/en/queues/<id>` | [`src/app/[locale]/queues/[id].tsx`](../src/app/[locale]/queues/[id].tsx) |
| Book flow | `/en/queues/<id>/book` | [`src/app/[locale]/queues/[id]/book.tsx`](../src/app/[locale]/queues/[id]/book.tsx) |
| Freed-slot watch | `/en/queues/<id>/watch` | [`src/app/[locale]/queues/[id]/watch.tsx`](../src/app/[locale]/queues/[id]/watch.tsx) |
| Event / RSVP | `/en/events/<id>` | [`src/app/[locale]/events/[id].tsx`](../src/app/[locale]/events/[id].tsx) |
| Features hub | [/en/features](http://localhost:8081/en/features) | [`src/app/[locale]/features.tsx`](../src/app/[locale]/features.tsx) |
| Features (plan) | [/en/features/consumer](http://localhost:8081/en/features/consumer) | [`src/app/[locale]/features/[kind].tsx`](../src/app/[locale]/features/[kind].tsx) |

### App (signed-in)

| Page | Route | Source |
| --- | --- | --- |
| Owner dashboard | [/en/owner](http://localhost:8081/en/owner) | [`…/owner/index.tsx`](../src/app/[locale]/(app)/owner/index.tsx) |
| Org detail | `/en/organizations/<id>` | [`…/organizations/[id]/index.tsx`](../src/app/[locale]/(app)/organizations/[id]/index.tsx) |
| Queue manage | `/en/owner/queues/<id>/manage` | [`…/owner/queues/[id]/manage.tsx`](../src/app/[locale]/(app)/owner/queues/[id]/manage.tsx) |
| Queue operators | `/en/owner/queues/<id>/operators` | [`…/owner/queues/[id]/operators.tsx`](../src/app/[locale]/(app)/owner/queues/[id]/operators.tsx) |
| Queue assignments | `/en/owner/queues/<id>/assignments` | [`…/owner/queues/[id]/assignments.tsx`](../src/app/[locale]/(app)/owner/queues/[id]/assignments.tsx) |
| Org assignments | `/en/organizations/<id>/assignments` | [`…/organizations/[id]/assignments/index.tsx`](../src/app/[locale]/(app)/organizations/[id]/assignments/index.tsx) |
| Analytics | `/en/organizations/<id>/analytics` | [`…/organizations/[id]/analytics/index.tsx`](../src/app/[locale]/(app)/organizations/[id]/analytics/index.tsx) |
| Create queue | [/en/queues/create](http://localhost:8081/en/queues/create) | [`…/queues/create.tsx`](../src/app/[locale]/(app)/queues/create.tsx) |
| Invitations | [/en/invitations](http://localhost:8081/en/invitations) | [`…/invitations.tsx`](../src/app/[locale]/(app)/invitations.tsx) |
| Clients | [/en/user/clients](http://localhost:8081/en/user/clients) | [`…/user/clients.tsx`](../src/app/[locale]/(app)/user/clients.tsx) |
| Client detail | `/en/user/clients/<id>` | [`…/user/clients/[id].tsx`](../src/app/[locale]/(app)/user/clients/[id].tsx) |
| Subscription | [/en/account/subscription](http://localhost:8081/en/account/subscription) | [`…/account/subscription.tsx`](../src/app/[locale]/(app)/account/subscription.tsx) |
| Admin dashboard | [/en/admin](http://localhost:8081/en/admin) | [`…/admin/index.tsx`](../src/app/[locale]/(app)/admin/index.tsx) |
| Admin — org review | [/en/admin/orgs](http://localhost:8081/en/admin/orgs) | [`…/admin/orgs.tsx`](../src/app/[locale]/(app)/admin/orgs.tsx) |
| Admin — SEO | [/en/admin/seo](http://localhost:8081/en/admin/seo) | [`…/admin/seo.tsx`](../src/app/[locale]/(app)/admin/seo.tsx) |
| Operator dashboard | [/en/operator](http://localhost:8081/en/operator) | [`…/operator/index.tsx`](../src/app/[locale]/(app)/operator/index.tsx) |
| Operator console | `/en/operator/queues/<id>` | [`…/operator/queues/[id].tsx`](../src/app/[locale]/(app)/operator/queues/[id].tsx) |
| Monitor kiosk | `/en/monitor/<id>` | [`…/monitor/[id]/index.tsx`](../src/app/[locale]/(app)/monitor/[id]/index.tsx) |

### Shared components touched

- [`src/components/public/public-shell.tsx`](../src/components/public/public-shell.tsx) — header/body used by browse index, org, queue SSG fallback
- [`src/components/my-places.tsx`](../src/components/my-places.tsx) — My places tab
- [`src/components/watches-list.tsx`](../src/components/watches-list.tsx) — freed-slot watches
- [`src/components/attendance-staff-console.tsx`](../src/components/attendance-staff-console.tsx) — attendance roster/check-in

## Proof

- `npm run typecheck` — clean
- `npm run lint` — 0 errors (1 pre-existing warning in `entity-content.ts`)
- `npm test` — 57 suites / 329 tests pass; new [`src/__tests__/theme-layout.test.ts`](../src/__tests__/theme-layout.test.ts) guards the token
- Playwright (light + dark, 1600px desktop + 390px phone) — column measured centred at 800/960 on home, browse, category, queue, create, owner, manage; mobile unchanged

## Remaining suggestions

1. **`operator/index.tsx` + `operator/queues/[id].tsx` are non-themed** — hardcoded `#444` / `#333` / `#2563eb`, and the operator dashboard duplicates its own header + role switcher instead of the shared native header. Last legacy console screens.
2. **`/verify/[queueId]/[code]`** uses raw `green` / `red` / `#2563eb` instead of `theme.*`.
3. **Component-level card radii still drift** (translation-editor 12, entity-translations-status 12, premium 12, picker-modal 12, operations panels 12/14, collapsible 12 vs 16). Consider a `CardRadius` token if you want them unified too — dense ops/admin consoles were left alone on purpose.
4. **Page-body padding/gap drift** (24/16/8 padding, 16/8 gap) could collapse into a shared `PageBody`; riskier for dense screens.
5. **Short pages** (queue with no bookings) show a large blank band — consider an empty-state hint.
