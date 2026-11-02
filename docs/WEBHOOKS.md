# Signed webhooks

Signed webhook delivery is a **Business/Premium** owner feature. Free accounts get
`403 premium_required` from the webhook routes, and `enqueueWebhookEvent` returns 0 so no deliveries
are created. The plan belongs to the queue owner.

Owner accounts can send booking and attendance events to their own HTTPS endpoint. The
configuration UI is **Owner dashboard → Webhooks** (`/owner/webhooks`). Endpoints belong to the
account, not to one queue.

## Setup

1. Open **Webhooks** and choose **Add endpoint**.
2. Enter an HTTPS URL and select the events to receive.
3. Copy the signing secret shown once. Store it in the receiving service's secret manager.
4. Use **Send test** to verify the endpoint and inspect the delivery log.

Each account can hold at most 10 endpoints. The secret can be rotated from the same screen; a
rotation immediately applies to still-pending deliveries.

## Request

```
POST <your endpoint>
content-type: application/json
user-agent: attnd.io-webhooks/1
x-attndio-event-id: <uuid>
x-attndio-event-type: booking.created | booking.cancelled |
  attendance.registered | attendance.checked_in | waitlist.slot_filled
x-attndio-signature: t=<unix seconds>,v1=<hex HMAC-SHA256>
```

The body is JSON:

```json
{
  "id": "0b6f0f3e-6c2b-4f1e-9c67-6d3f2f3f9a11",
  "type": "attendance.checked_in",
  "createdAt": "2026-11-02T15:00:00.000Z",
  "data": {
    "registrationId": "…",
    "occurrenceId": "…",
    "queueId": "…",
    "name": "Ada Lovelace",
    "email": "ada@example.test",
    "checkedInAt": "2026-11-02T14:58:12.000Z",
    "operationId": "…",
    "method": "qr"
  }
}
```

All events carry `id`, `type`, `createdAt` and `data`. `data` shapes:

| Event | `data` |
| --- | --- |
| `booking.created` | `ticketId`, `ticketNumber`, `status`, `slotStart`, `slotEnd`, `userId` |
| `booking.cancelled` | `ticketId`, `queueId`, `userId` |
| `attendance.registered` | `registrationId`, `name`, `email`, `phone`, `rsvpStatus`, `userId`, `source`, `queueId`, `occurrenceId` |
| `attendance.checked_in` | `registrationId`, `name`, `email`, `checkedInAt`, `operationId`, `method`, `queueId`, `occurrenceId` |
| `waitlist.slot_filled` | promoted `registrationId`, `name`, `email`, `previousRsvpStatus`, `rsvpStatus`, `queueId`, `occurrenceId` |

Payloads contain only data the organizer can already see in attnd.io. They never contain manage
tokens, recovery codes or another account's data.

## Verifying the signature

Compute `HMAC-SHA256(secret, "<t>.<raw request body>")` and compare it with `v1` in constant time.
Reject a timestamp outside a short window (for example five minutes) to limit replay. Verify the
raw body before parsing it.

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

function verify(rawBody, header, secret, maxAgeSeconds = 300) {
  const [timestampPart, versionPart] = header.split(',');
  const timestamp = Number(timestampPart.replace('t=', ''));
  const received = Buffer.from(versionPart.replace('v1=', ''), 'hex');
  const expected = Buffer.from(
    createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex'),
    'hex',
  );
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > maxAgeSeconds) {
    return false;
  }
  return received.length === expected.length && timingSafeEqual(received, expected);
}
```

## Delivery semantics

- Delivery is **at-least-once**. Deduplicate on `x-attndio-event-id`; retries keep the same event
  id and body.
- A delivery is successful on any 2xx response. Redirects are rejected.
- Up to eight attempts with 1 m / 5 m / 30 m / 2 h / 6 h / 24 h backoff. After that the delivery
  is marked `dead` and remains in the log.
- Timeout is 12 seconds. A delivery stuck in `sending` for more than five minutes is reclaimed.
- The last 20 deliveries per endpoint are visible in the owner UI with status, attempts, HTTP
  status and error.

## Security

- HTTPS is required in production. Plain `http` is accepted only for localhost during development.
- URLs with embedded credentials are rejected. In production the host is resolved and private or
  loopback address ranges are rejected; DNS re-resolution between the check and the request remains
  a residual risk. See the DNS-rebinding entry in
  [`POST_PRODUCTION_HARDENING.md`](./POST_PRODUCTION_HARDENING.md) for the post-launch fix.
- The signing secret is returned only on creation or rotation and stored encrypted. Rotate it if it
  is exposed; pending deliveries use the new secret.
- Pause an endpoint to stop new deliveries immediately. The previous delivery log stays available.
- Webhooks are integration notifications, not marketing consent and not a public event feed.
