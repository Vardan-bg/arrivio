# Guided launch and device workplaces

Owners open Preparation & launch from an item card or immediately after creation.
Edit settings retains the existing editor. Workplaces & devices contains visitor,
staff and equipment entry points. The public `/how-it-works` page explains both
workflows and provides a local example without performing real operations.

## Readiness

The owner-only launch endpoint loads current services, active operator membership,
occurrences and design publication. A failed request is an error, never a completed
setup step. Booking requires a staffed bookable service before activation; the solo
action explicitly creates/reuses a root leaf service and assigns the owner in one
transaction. It rejects an existing parent with children. Event registration,
entrance staffing, design publication and catalog visibility remain separate.

Equipment is optional. Creation no longer silently creates a legacy monitor
account. Existing monitor credentials and desktop launchers remain supported from
the advanced legacy terminal section in settings.

## Scoped pairing

Apply `20261118000000_guided_launch_devices.sql` before deploying the API. This
session applied it only to local Postgres. The migration also registers the public
guide for sitemap/indexability controls. A normal web rebuild is needed for its
exported HTML/sitemap and for new application bundles.

1. Target device opens `/<locale>/device` and requests terminal or display access.
2. It shows a ten-character code, valid for ten minutes. Its separate random
   polling secret stays on that target; the database stores hashes only.
3. The queue owner enters the code, purpose and label in Workplaces & devices.
4. The target atomically exchanges its approved pairing for an opaque seven-day
   session. Approval captures the owner's token version; reset between approval
   and exchange invalidates it.
5. Requests verify live expiry, revocation, ownership and token version. Device
   credentials are not normal account JWTs and cannot access PostgREST/account APIs.

The web stores access in sessionStorage for that tab, independently of personal
auth. Native uses a separate app-storage key. No secret is put in a URL or QR.
Closing a browser tab can require re-pairing. Disconnect clears local access;
the owner can independently revoke its server session. Labels, expiry and actual
last-contact timestamps appear in the owner list; these are not inferred printer
health or permanent online statuses. Snapshot polling uses a five-second interval.

Display access exposes only queue identity and ticket numbers/statuses. Called and
in-progress tickets are prioritized before the snapshot limit. Attendance has no
call-display mode. Terminal access exposes date/service choices and narrow code
verification, check-in and walk-in endpoints, not a roster or owner controls.
Admission is performed under the approving owner's delegated authority; operation
logs identify the device-session ID. Walk-in retry keys are scoped to the device
and committed with the booking to prevent a second ticket after a lost response.
Attendance check-ins share the existing webhook payload contract.

## Printing and operations

The printer assistant starts with no printing. A new paired terminal requires an
explicit device-session opt-in as well as the owner printing policy before it
automatically prints; choosing no printing opts out. System setup reuses device-local
paper/printer settings and TEST documents. A person may mark a physical test as
checked; this is not an automatic delivery signal and is reset when settings
change. The legacy desktop-kiosk option explains its separate browser profile.
New paired sessions do not receive silent-launcher credentials.

Successful admission is preserved when a policy refresh or print fails. Reprint
does not repeat admission. Failed-print documents stay available until dismissed;
normal terminal results clear after fifteen seconds. A QR for a different selected
event date is rejected. Manual codes remain available without camera permission.

## Validation and rollout limits

Regression suites cover readiness, solo retry/hierarchy behavior, pairing races,
expiry, password-reset invalidation, ownership, cross-queue denial, read-only
display isolation, revocation, admission duplicates, printer failure and the
interactive example. Export browser tests cover both guide modes, pairing,
tab-local storage, lack of account replacement and revocation recovery.

Actual printer/camera/smart-TV compatibility and usability sessions with new people
remain hardware/research activities. No universal compatibility, offline mode,
silent mobile printing or measured conversion improvement is claimed. Before
unattended use, configure the device OS lock/kiosk policy and verify the intended
entrance workflow. Publish updated admin-managed translations for languages other
than bundled English through the normal language workflow.


## Device integration correction

The owner selects Entrance terminal / Call display in Workplaces. QR and copied
links carry `scope` and `queue`; the target starts pairing without choosing again.
The device route is an authorization adapter: it uses the shared original
`ticket-monitor-tabs`, `AttendanceMonitorConsole`, and `QueueMonitorView`, also used
by the existing monitor-account routes. There is no second keypad or display design.
The backend returns only receipt fields for a single admission and anonymous
number/status display data; account sessions and roster APIs are never delegated.

Downloadable setup/run scripts use the existing Firefox/Chrome fullscreen and
printer policies, but open the selected scoped-device link. Setup opens printer
settings; run opens the workplace. The same dedicated browser profile persists
connection credentials per queue/purpose (`persistent=1`) and the printing opt-in.
Ordinary copied links remain tab-local. The cookie notice describes this storage.
Printer controls pass the saved paper dimensions into generated scripts.
Existing monitor-account scripts and routes remain compatible.

Walk-in service selection uses the original hierarchical service list, followed
by Join queue. Failures explain missing staff, full/reserved slots, or missing
service selection. Service-less queues also work, including retry deduplication
(migration `20261119000000_device_walkin_no_service.sql`).
