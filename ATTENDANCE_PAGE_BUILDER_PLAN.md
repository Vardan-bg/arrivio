# Attendance Page Constructor

Status: implemented locally; native-device, accessibility and owner-pilot validation pending.
Updated: 2026-10-19.

Related: [attendance N4](./ATTENDANCE_MODE_PLAN.md#n4--small-owner-page-builder-explicitly-requested),
[TASKS N4](./TASKS.md#n--attendance-growth-and-page-builder), [static export](./DISCOVERY_PLAN.md).

## Implementation checkpoint (2026-10-19)

The local implementation follows the field-only scope below. Public values stay in the
existing event editor; the constructor controls layout, presentation and publication.

## Product scope

The constructor arranges the public fields already present in Manage event. It does not add
new content or edit values. Cover and title are separate blocks. Names, descriptions,
translations, location, cover, category and organization are edited in the existing queue
editor; dates/timezone/capacity are edited in its event-date section. Registration reuses the
existing RSVP/confirmation component and backend rules.

There is no Add block palette, Delete block action, custom text, FAQ/Q&A, second image upload,
or constructor-owned translations. Optional fields can be hidden and shown. Every existing
public field has one slot; private operational settings are not public blocks.

Code contract: `PAGE_BINDINGS` in `backend/src/shared/attendance-page.ts`. When a public
editable field is added to Manage, register its bound block there and wire the shared
renderer/context. A nearby comment in Manage documents the same rule.

## Existing field blocks

| Block | Authoritative value | Visibility |
| --- | --- | --- |
| Cover | Event cover/category fallback | Optional |
| Title | Localized queue name | Required |
| Date and time | Occurrence start/end/timezone/status | Required |
| Location | Localized address, city, region, postcode, country | Optional, omitted when empty |
| Description | Localized queue description | Optional, omitted when empty |
| Capacity | Occurrence capacity and live remaining places | Optional, omitted when unset |
| Category | Existing queue category | Optional |
| Organizer | Attached organization name | Optional, omitted when absent |
| Registration | Existing RSVP, confirmation, recovery and cancellation action | Required |

## Layout controls

- A visual row map shows each field's icon, row membership and relative width. Select a
  field for its settings; rows with many columns use compact icons with accessible names.
- Web grip handles drag a field beside another to join its row, or into a highlighted row
  gap for its own row. Drop indicators show the insertion side. Row gaps keep their size
  during dragging so targets stay still. No drag dependency is added.
- Left/right controls reorder within a row; up/down controls move the entire row. Own row
  separates a field while keeping its neighbors together; Join above/below moves it into
  an adjacent row. These actions also work with a keyboard and the native/touch controls.
- A block can occupy a full line or share a line with any other existing fields. Any number
  of the existing blocks can belong to a logical line. Readable minimum widths make the line
  wrap as space shrinks. Reading/tab order follows stored order; no backfilling or overlaps.
- Standard/wider/widest weights distribute spare width among a line's blocks. Compact/normal/
  large controls padding, title emphasis and cover height. Width controls include visual
  indicators. Text and forms grow to fit content. Each row edit is one undoable draft change;
  moving visible fields preserves hidden fields, their bindings and their content settings.
- Each responsive row uses Flexbox `alignItems: 'stretch'`: neighbors share the tallest
  natural block height. No JavaScript height measurement or synchronization. Wrapped rows
  size independently; phone blocks keep their own natural heights.
- Centered maximum content width: 720/960/1200/1440 px presets, default 960. Screen gutters
  remain outside the cap. Phones fill available space. Runtime, static pages and preview agree.
- Desktop/tablet/phone previews use the shared public renderer. Locale selection changes the
  preview only, including built-in labels, category names and registration copy. A local
  translation scope shares bundled/published resources without changing the global language,
  URL or saved preference; missing translations use the normal fallback. Edit event opens
  the existing content editor.
- Preview zoom ranges from 10% to 150%, with Fit (default, follows available width) and
  100% controls. Magnification keeps the chosen desktop/tablet/phone canvas width fixed:
  columns, text wrapping, natural heights and font styles remain identical. The scroll
  footprint follows the scaled canvas bounds. Zoom is local UI state, never a draft edit.
- Palette/spacing, three starting arrangements, undo/redo, autosave, save, explicit publish,
  revision history, conflict recovery and restore remain available.

## Storage and compatibility

One document per attendance queue, shared by its dated occurrence URLs. Layout stores only
allowlisted public field bindings, order, visibility, sizing and presentation. It contains no
attendee names, contacts, answers, manage tokens, recovery codes, QR secrets or custom content.

Schema version 2 has one block per field. New writes reject arbitrary block types, text,
images, private bindings, unknown properties, duplicates and hidden required fields. Width
is an integer from 640 to 1440 and weights are bounded. The page is size limited.

Version 1 reads normalize combined hero into separate cover/title, retain existing field
layout and remove retired FAQ/custom content. Missing field slots are supplied. Private
drafts save that upgrade before publication; public/export reads normalize without mutating
stored history. Restoring an old snapshot produces a current private draft. Duplicating an
event copies its normalized design with fresh block IDs and no dates, attendees or secrets.

- `attendance_pages`: private draft and optimistic revision; owner backend access only.
- `attendance_page_revisions`: immutable snapshots and publisher/timestamp; backend only.
- `attendance_page_publications`: current public snapshot only. Anonymous export/collection
  reads require a listed active queue and confirmed organization. A known unlisted link uses
  the existing public attendance API.
- All mutations lock the queue first. Save, publish and restore check the expected revision.
  A stale tab cannot overwrite newer work. Publish snapshots exactly the saved design.
- Local migrations `20261102000300` / `20261102000400` are local-only. The field/layout
  extension needs no database migration. No production deployment has been performed.

## Static export and RSVP

The shared renderer serves preview, runtime and static HTML. Export reads publications in
bounded batches, normalizes old content and serializes only the current field layout in the
page-specific SEO payload. Canonical/hreflang/sitemap and unlisted visibility rules remain.
Static pages omit live remaining-place claims. Current eligibility/capacity and personalized
confirmation load independently through the existing API. Old recovery URLs remain valid.

Publish updates runtime clients. Website HTML changes on the next export/deploy; no SSR or
new deployment automation is assumed. The owner UI explains this distinction.

## Regression and remaining release proof

Required regressions cover allowed field bindings, independent cover/title, no add/text
controls, protected fields, legacy normalization and restore, shared rows of more than two
blocks, width weights, max-width limits, equal-height stretch, phone stacking, autosave and
conflicts, cross-owner/private-data denial, atomic publishing and public-only export reads.
Browser proof includes actual save/publish, desktop/tablet/phone layout and guest RSVP.

Local checkpoint: 401 client tests and 517 backend tests pass.
Browser verification confirms
five existing fields on one equal-height row, the same block switching to a full line, width
weights, a centered 1440 px public cap, tablet/phone wrapping and real guest RSVP. Optional
empty fields are omitted. Save and publish succeed against the current preview API. The row
map also has browser proof for real grip dragging, side joins, row-gap splits, keyboard and
phone actions, whole-row moves, weights, undo/redo and autosave/reload.
Zoom browser proof compares unscaled block sizes, text, font styles and row membership at
100%/50% across desktop/tablet/phone, checks pointer/keyboard slider control and Fit after
resizing the editor, and confirms there are no draft writes. The native slider has bounded
screen-reader adjustment actions; physical-device zoom gestures remain part of native QA.

Native camera/device checks, touch dragging, large-font/RTL review and the first-owner pilot
remain open. Web proof is not a native release sign-off. New forms, questions, custom public
content and page plugins require an explicit future product decision.

## Block presentation controls

Every existing block has independent Background, Border and Inner padding switches. These
change the shared block frame; registration content has no second card frame. Earlier title
and cover presentation settings remain readable. Cover includes an Edge to edge preset,
cover/contain/stretch/original/scale-down fits, repeating on either or both axes, tile width,
a nine-point position picker and precise horizontal/vertical percentage positions.

Selecting a tools row outlines the corresponding preview block. Selecting the preview opens
that block's tools. The tools panel scrolls independently on wide screens. Registration shows
live places left by default; total capacity is optional and disabled by default. Exported HTML
omits remaining-place claims until live data loads. Public pages have no editing overlays.
