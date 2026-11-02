# Post-production hardening backlog

Known residual risks that are **not launch blockers** but should be scheduled after the first
production rollout. Each item records the current mitigation, the remaining risk, and the concrete
hardening step. This document is intentionally separate from `DEPLOYMENT.md` and
`LAUNCH_READINESS_TASKS.md`: it tracks post-launch engineering work, not go-live configuration.

## H1 — Webhook egress: DNS rebinding / TOCTOU

**Surface:** owner-configured webhook endpoints (`/api/webhooks`, delivery worker).

**Current mitigation**

- HTTPS is required in production; plain `http` is allowed only for localhost in development.
- URLs with embedded credentials are rejected.
- On create/update, the host is resolved with `dns.lookup({ all: true })` and every address is
  checked against loopback, private, link-local and CGNAT ranges.
- Redirects are rejected (`redirect: 'error'`), the request times out after 12 seconds, and the
  worker never follows a `Location` header.
- Endpoints are owner-only, capped at 10 per account, and every delivery is signed.

**Residual risk**

The resolver check and the actual `fetch` are separate operations. A hostname can resolve to a
public address during validation and then rebind to `127.0.0.1`, a private address, or a cloud
metadata address before the worker connects. Node's `fetch` does not expose a per-request address
pin, so the current code cannot fully close this TOCTOU window. This is the classic DNS-rebinding
SSRF pattern.

**Recommended hardening (post-production)**

1. Send webhook deliveries through a dispatcher with a custom `lookup` callback that re-checks every
   resolved address at connect time and refuses private/loopback/link-local/CGNAT results. Pin the
   validated address for that request instead of resolving twice.
2. Prefer an explicit egress proxy or a network policy that denies private destinations from the
   worker's network namespace, so a resolver bug cannot reach internal services.
3. Keep redirects disabled and the 12-second timeout. Consider a maximum response size for the
   delivery log if response bodies are ever captured.
4. Add a regression test with a hostname that resolves to a public address on the first lookup and a
   private address on the second; assert the delivery is refused and logged.
5. Optionally expose a per-account allowlist of destination hosts for organizers who want stricter
   control.

**Trigger:** before enabling webhooks for any account outside the pilot, or before the backend
worker shares a network with internal services / cloud metadata endpoints. Until then, keep webhook
access to trusted pilot organizers.

## H2 — Webhook secret rotation and pending deliveries

Rotation replaces the encrypted secret immediately. Deliveries already queued but not yet sent are
signed with the new secret. A receiver that updates its secret asynchronously may reject those
in-flight attempts; they remain visible in the delivery log and retry.

**Hardening:** store a secret version per delivery (or snapshot the encrypted secret at enqueue
time) so a rotation affects only future events. Lower priority because rotations are rare and the
log exposes the failures.

## H3 — At-least-once delivery

Retries and crash recovery can deliver the same `x-attndio-event-id` more than once. This is
documented for receivers and is the correct trade-off for a webhook system; do not turn it into
at-most-once without an acknowledgement protocol.

**Hardening:** none required. Keep the event id stable across retries and document receiver
idempotency (already in `docs/WEBHOOKS.md`).

## H4 — Embed framing policy

Attendance embeds are public and intentionally frameable by any site. There is no clickjacking
protection beyond the low-risk RSVP form. If an embed ever shows account data or a private action,
revisit `frame-ancestors` and add an allowlist per organizer domain.

**Hardening:** add a per-organizer embed allowlist and a `frame-ancestors` policy generated from it
when private embedded content is introduced.

## H5 — Funnel instrumentation is client-side

Funnel views/starts are recorded by the web client, so JavaScript-disabled visitors and bots are
not counted, and a determined client can inflate its own session. The report is an organizer aid,
not an audited metric. Server-side registration and attendance counts remain authoritative.

**Hardening:** if funnel numbers become billing or contractual metrics, add edge/server-side page
view recording and per-session rate limits beyond the current IP/session caps.
