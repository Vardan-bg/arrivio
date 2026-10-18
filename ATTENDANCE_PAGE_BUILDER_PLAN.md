# Small Attendance Page Builder

Status: web v1 implemented locally; native-device and owner-pilot validation pending
Last updated: 2026-10-19

Related: [attendance roadmap N4](./ATTENDANCE_MODE_PLAN.md#n4--small-owner-page-builder-explicitly-requested),
[TASKS N4](./TASKS.md#n--attendance-growth-and-page-builder),
[static export and discovery](./DISCOVERY_PLAN.md).

## Implementation checkpoint (2026-10-19)

The owner Manage screen now offers **Event page builder** for attendance only. Eight typed
blocks, three starting layouts, web drag and keyboard/arrow movement, full/half width, three
sizes, optional visibility, public text/FAQ/image content, localized field fallback, accent
and spacing controls, undo/redo, debounced saves, stale-tab conflict recovery, publish and
restore are implemented. Phone/native editing uses visible controls; native touch dragging
and a bottom-sheet inspector are not implemented. The current phone inspector stays inline.

The preview and public event use one renderer and the existing RSVP/confirmation flow.
Required title/details/RSVP cannot be removed or hidden. Only allowlisted public event
fields can bind to blocks; custom images must use the owner's existing cover-storage folder.
Duplicate event copies the published design into a new private draft with fresh block IDs,
without registrations, credentials, staff or dates.

Private drafts/history and the public current publication have separate RLS boundaries.
Draft writes/publish/restore serialize under the queue lock with optimistic revisions.
Local migrations `20261102000300` and `20261102000400` are applied only to local Docker;
no production migration or deployment was performed. Website exports read publications in
bounded batches and serialize only the published document into the page-specific SEO payload.
Static HTML omits live remaining-place claims; live RSVP remains server-authoritative.

Verified: six local backend publication/security/clone regressions; shared schema, renderer,
responsive fallback, export-loader and draft-state tests; isolated browser drag/keyboard,
size/width, en/es editing and published pages, phone preview, real local guest RSVP; en/es
static HTML with JavaScript disabled, canonical links and hydration with no errors.
Native camera/device checks, large-font/RTL usability and the first-owner pilot remain open.
The B0–B4 table below retains those release criteria; web proof alone is not a native sign-off.

## 1. Owner experience

An attendance owner can make the existing event page their own in a few minutes:

`Manage event → Design page → choose a starting design → move/resize blocks → preview → publish`

Start with the current page automatically populated. The builder is optional; an owner can
publish a normal event without touching it. Keep one page per attendance parent (`queue`),
shared by its occurrence URLs. A workshop, meetup and class series can use different starting
designs with the same blocks and data. Each URL resolves its own occurrence date/status.

On desktop: block palette, page preview, and a small settings panel for the selected block.
On phone/tablet: select a block, then a bottom panel with Move up/down, Size, Content and Hide.
Drag handles work with pointer/touch; visible buttons and keyboard controls provide the same
actions. No drag gesture is required to finish a design.

Example: an owner puts a large cover at the top, moves the date and location next to the
description, enlarges the registration card, adds “What to bring”, previews a phone, and
publishes. Changing the event date later updates every bound date display automatically.

## 2. Keep v1 tiny

- One page, at most 20 block instances, eight block types, three starting designs.
- Ordered responsive grid: full or half width on wide screens; one column on phones.
  Dragging changes order or snaps a block into a half/full-width slot. Stored order is also
  reading/tab order; no overlapping layers or absolute pixel coordinates.
- Resizing uses handles that snap to **half/full width**, plus compact/normal/large emphasis.
  Cover/image height uses short/medium/tall presets. Text and forms grow to fit content;
  resizing must never clip translations, enlarged text or validation messages.
- Small design panel: approved accent palette, heading scale, corner style and spacing.
  Keep component/button semantic tokens and contrast rules intact; no edits to shared Colors
  or global CSS tokens to style an individual owner's page.
- Add, reorder, resize, hide optional blocks; undo/redo; autosave draft; phone/desktop preview;
  explicit Publish; restore a previous published design; reset to default with undo.
- No arbitrary HTML/JavaScript/CSS, free canvas, nested layout editor, plugin marketplace,
  external data sources, custom domains, per-attendee page designs or AI generation in v1.
- No new form engine in this slice. Reuse current RSVP, confirmation, recovery, cancellation,
  calendar and QR components and all existing backend rules.

### Eight initial block types

| Block | Default source and owner controls | Constraints |
| --- | --- | --- |
| Hero | Bound title and cover; size and image crop/focal point | Exactly one event title; title stays readable without the image |
| Event details | Bound occurrence date/time/timezone, venue and registration status | Required; no manually typed substitute for the authoritative date/status |
| About | Bound event description; typography/width | Hidden when empty; link to Edit event for the source text |
| Image | Approved uploaded image, caption, alt text; crop/height/width | No arbitrary embed code; decorative images can have empty alt text |
| Information | Owner-written heading and text (“What to bring”, parking, accessibility) | Localized public content; bounded plain/structured text, safe links |
| FAQ | Small owner-written question/answer list | Localized content; keyboard/screen-reader accessible |
| Organizer | Bound public organizer name and existing public organization link | Use a public organizer fallback for org-less events; no private profile data |
| RSVP | Existing live RSVP/confirmation component; width/emphasis | Exactly one; non-removable, reusable CTA buttons scroll to it |

Three starting designs: Workshop (cover/details/about/RSVP), Meetup (hero/organizer/info/RSVP),
Class (hero/details/about/FAQ/RSVP). Missing content is omitted gracefully. The future dates
selector can be added to Event details once its data/selection contract is ready.

## 3. Bind blocks to real fields

Use a typed, allowlisted binding registry. Owners see “Event title”, “Event date” or “Venue”,
not database paths. Each binding defines a value type, permitted blocks, public/private
classification, locale formatter, empty fallback and resolver. Reject incompatible bindings
on save and publish. Never evaluate an arbitrary object path or expression from stored JSON.

| Friendly binding | Existing source | Rules |
| --- | --- | --- |
| Event title | Localized public event title; live occurrence DTO `queueName` | String; Hero; required; update original event to change it |
| Description | Public description / occurrence DTO `description` | Structured/plain text; About; optional |
| Cover | Existing `coverImageUrl` | Image asset; Hero; approved storage asset |
| Date & time | `startsAt`, `endsAt`, `timezone` for the URL's occurrence | Date range; Event details; locale + event timezone formatter |
| Venue | Public `address`, `city`, `country` | Location; Event details; safe directions link when available |
| Organizer | Public `organizationName` / public organizer fallback | Organizer; no raw `profiles` lookup or private contacts |
| Capacity summary | Public `capacity`, optionally `goingCount` | Aggregate; Event details/RSVP; accurate wording, no invented scarcity |
| Registration status | Occurrence `status`, registration open/close, existing eligibility rules | Live component state; never a literal “Open” label stored in a design |
| RSVP action | Existing RSVP controller for the selected occurrence | Action; RSVP/CTA only; keeps capacity/auth/token checks |

These names describe the binding contract, not new columns. `AttendanceOccurrence` currently
exists in `backend/src/lib/attendance.ts` and `src/lib/api/attendance.ts`; static export uses
its own public event DTO. Add a small public page-context adapter so both resolve the same
registry without exposing backend rows.

**Source ownership:** presentation blocks display bound fields. “Edit event title/date” opens
the existing event editor; “Edit text” edits builder-owned Information/FAQ content. If inline
editing of a bound value is added later, it must call the normal domain mutation with its
validation, audit and attendee-change notices. Never save a second event date in layout JSON.

**Public data boundary:** guest names, emails, phones, answers, recovery codes, QR secrets and
manage tokens cannot be binding choices. Personalized confirmation renders inside the existing
authenticated/token-protected RSVP component, outside cached public page data. It is never
serialized into public layouts, static HTML, preview fixtures, logs or analytics.

**Static versus live:** title/about/layout are public content; current capacity, eligibility,
RSVP status and confirmation are live state. A prerendered page must not assert “places left”
as a current fact or enable registration from an old static count. Server remains authoritative.

## 4. Proposed layout and storage contract

Keep normalized event data and page presentation separate. Proposed conceptual shape:

```json
{
  "schemaVersion": 1,
  "theme": { "palette": "ocean", "spacing": "normal" },
  "blocks": [
    {
      "id": "hero-1",
      "type": "hero",
      "width": "full",
      "size": "large",
      "bindings": { "title": "event.title", "image": "event.cover" }
    },
    {
      "id": "details-1",
      "type": "event-details",
      "width": "half",
      "size": "normal",
      "bindings": { "when": "occurrence.timeRange", "where": "event.venue" }
    },
    {
      "id": "about-1",
      "type": "about",
      "width": "half",
      "size": "normal",
      "bindings": { "text": "event.description" }
    },
    { "id": "rsvp-1", "type": "rsvp", "width": "full", "size": "large", "bindings": { "action": "registration.action" } }
  ]
}
```

The ordered array packs into a maximum of two columns; a full-width block starts a new row.
At narrow widths all blocks stack in that order. No per-breakpoint manual coordinates in v1.
Bindings/props are validated per block, unknown keys rejected, required blocks enforced.

Implemented storage (2026-10-19; local migrations only):

- `attendance_pages`: one private draft per attendance queue, draft revision and timestamp.
  Owner access is through the authorized backend; no client table access.
- `attendance_page_revisions`: immutable validated public layout/content snapshots keyed to
  page and revision, document schema version, publisher and timestamp. History is backend-only.
- `attendance_page_publications`: the current published document/revision/timestamp only.
  Anonymous collection/export reads require a listed active attendance queue and confirmed
  organization. A known unlisted link uses the existing public attendance API.
- Builder-owned text stores source locale plus per-locale values by stable block ID. Layout
  and bindings are shared across languages; use the same fallback policy as public event text.
- New pages without a saved layout render the default. Unknown/malformed future blocks fail
  safely to a valid default page with event details and RSVP; report the error to the owner.
- Autosave uses optimistic revision matching. A stale tab gets an explicit conflict; it cannot
  overwrite a newer draft. Publish atomically validates/snapshots the exact expected draft and
  swaps the published pointer. Restore copies an old design to a new draft/revision with audit.

All writes use Fastify with owner authorization and schema/payload/asset limits. Existing RLS
must also prevent direct draft reads and cross-owner updates. Do not assume a public queue
grants public access to its draft or historical revisions.

## 5. Preview, publish and static export

- Editor preview renders the exact shared public block renderer with draft data. Preview
  cannot submit real RSVPs by accident; use clearly labeled sample attendee state. Link to
  the actual public flow when a real registration test is intended.
- Draft is private. Owner previews are authenticated and noindex; shareable draft links are
  deferred. A public URL reads only the published revision.
- Publish makes the layout available to runtime clients. It does **not** deploy new static
  HTML: Arrivio currently uses static Expo export plus SEO post-processing, with no deployment
  automation. Say “Published in app; website export pending” when a served static page is stale.
- Extend the build-time public event loader to include the published layout revision and
  localized public block content. Static and hydrated views use the same renderer, block IDs,
  reading order and page-scoped `seoDataId`; keep existing canonical/hreflang/sitemap rules.
- Hydrate first from the serialized public snapshot, then fetch a newer published revision.
  Do not mix one revision's props with another revision's content. Current RSVP data loads
  independently and must not leak into shared caches.
- Deployment stays the existing export/deploy process. A future automation can regenerate
  affected pages; do not introduce an SSR assumption or hosting provider dependency in v1.
- Required title, date, location where applicable, status and registration action remain
  available to people and search engines. Event structured data uses authoritative event fields,
  not arbitrary block text. Unlisted/private rules apply to export as well as runtime reads.
- Keep legacy event URLs and `registrationId`/`manageToken` recovery behavior working. A design
  change or layout restore must never invalidate an attendee's confirmation.

## 6. Implementation slices and proof

| Slice | Deliverable | Required regression evidence |
| --- | --- | --- |
| B0 | Binding registry, schema, default document, shared renderer behind capability/feature flag | Unit tests for allowed types/fields, required blocks, safe empty/malformed fallback; default public page parity |
| B1 | Owner editor: add/move/resize, keyboard/touch controls, preview, undo/redo | Component tests for actions/reading order; Playwright keyboard + drag + phone preview; long locale text/large fonts |
| B2 | Draft/revisions, autosave conflicts, publish/restore APIs and RLS | Local backend tests for cross-owner denial, anonymous draft/history denial, atomic publish, stale-tab conflict, unsafe content/assets |
| B3 | Static export integration and current event/RSVP wiring | Export/HTML checks in at least en/es; prerender/hydration consistency; old recovery URLs; cancelled/full/waitlisted/confirmed states; mobile smoke |
| B4 | Three starting designs and “Use for next event” | Clone design with fresh IDs/assets references and new event bindings; no registrations/tokens copied; first-owner usability pilot |

Implementation touchpoints: `src/app/[locale]/events/[id].tsx` (public page),
`src/app/[locale]/(app)/owner/queues/[id]/manage.tsx` (entry), existing public/attendance data
loaders, `src/lib/seo/`, locale resources, new focused page-block/editor components,
`backend/src/routes/attendance.ts` or a dedicated attendance-page route, and new migrations.
Prefer the established Expo/React Native components; a web-specific drag layer may use
`.web.tsx` while native uses the same document/actions. Choose libraries only after a small
touch/keyboard prototype and current documentation review; no dependency is chosen in this plan.

Each slice needs its focused regression proof before commit; `npm run test:all` remains the
full gate before push. No claim of completion without an actual edited page verified in browser
and on native. The editing workflow must not delay normal event creation.

## 7. Definition of done

An owner can move the description above the image, make the image taller, place details and
About side by side on desktop, restore the phone order, and publish without editing code.
An event title/date change appears in every bound block; changing a layout does not mutate
the event. Visitors see a readable page in their locale, can still RSVP/recover/check in,
and never receive draft content or another attendee's information. A stale editor cannot
overwrite a newer design. Restoring a design preserves current event dates and registrations.

## 8. Later, only when useful

- Upcoming-dates selector tied to real occurrences; agenda/speaker blocks once their data
  exists; event-specific details can be added without building a session admission system.
- Approved public custom event fields (for example, instructor or duration) can join the
  registry with types/localization. Attendee-answer fields belong to forms and stay private.
- One-level conditional registration questions, versioned consents and group signup extend
  the RSVP component through the attendance roadmap; they are not arbitrary page bindings.
- Reusable organization designs, then per-occurrence overrides with clear inheritance.
- Embeddable RSVP, approved video/media, galleries, custom domains, richer themes and
  template sharing only after simple designs work reliably. No automatic attendee-name block.

The market already has capable builders: [RSVPify](https://rsvpify.com/event-website-builder/)
documents drag/drop pages with integrated registration. Our differentiation hypothesis is a
smaller editor, real event bindings, predictable mobile output and a short path from page to
successful attendance. Validate that with owners before expanding the editor.
