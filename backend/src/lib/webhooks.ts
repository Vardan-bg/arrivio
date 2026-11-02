import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

import { sql } from '../db';
import { reportHeartbeat } from './heartbeat';
import { decryptSecret, encryptSecret } from './attendance-secrets';
import { hasFeature } from './entitlements';

export const WEBHOOK_EVENT_TYPES = [
  'booking.created',
  'booking.cancelled',
  'attendance.registered',
  'attendance.checked_in',
  'waitlist.slot_filled',
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

export const WEBHOOK_MAX_ATTEMPTS = 8;
const REQUEST_TIMEOUT_MS = 12_000;
const MAX_ENDPOINTS_PER_OWNER = 10;
const RETRY_MINUTES = [1, 5, 30, 120, 360, 1440, 1440, 1440];
const SIGNATURE_VERSION = 'v1';

type EndpointRow = {
  id: string;
  url: string;
  description: string | null;
  events: string[];
  status: 'active' | 'paused';
  last_success_at: Date | string | null;
  last_failure_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
};

export type WebhookEndpoint = {
  id: string;
  url: string;
  description: string | null;
  events: WebhookEventType[];
  status: 'active' | 'paused';
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type WebhookEndpointResult =
  | { ok: true; endpoint: WebhookEndpoint; secret?: string }
  | { ok: false; code: 'invalid' | 'limit' | 'not_found'; error: string };

function mapEndpoint(row: EndpointRow): WebhookEndpoint {
  return {
    id: row.id,
    url: row.url,
    description: row.description,
    events: row.events.filter((event): event is WebhookEventType =>
      WEBHOOK_EVENT_TYPES.includes(event as WebhookEventType),
    ),
    status: row.status,
    lastSuccessAt: row.last_success_at ? new Date(row.last_success_at).toISOString() : null,
    lastFailureAt: row.last_failure_at ? new Date(row.last_failure_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function privateIpv4(address: string): boolean {
  if (isIP(address) !== 4) return false;
  const [a, b] = address.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function privateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (isIP(host) === 4) return privateIpv4(host);
  if (isIP(host) === 6) {
    const normalized = host.toLowerCase();
    return (
      normalized === '::1' ||
      normalized === '::' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe80')
    );
  }
  return false;
}

/**
 * Only https is accepted in production. Plain http is allowed for localhost in
 * development/tests. Production also resolves the host and rejects private
 * addresses; DNS re-resolution between check and fetch remains a residual risk
 * shared by webhook senders without a pinned egress proxy.
 */
export async function validateWebhookUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error('Enter a valid webhook URL.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Webhook URLs must use https.');
  }
  if (url.username || url.password) {
    throw new Error('Webhook URLs must not contain credentials.');
  }
  const local = privateHost(url.hostname);
  if (url.protocol === 'http:') {
    if (process.env.NODE_ENV === 'production' || !local) {
      throw new Error('Webhook URLs must use https. Plain http is allowed only for localhost in development.');
    }
  }
  if (process.env.NODE_ENV === 'production') {
    if (local) throw new Error('The webhook URL points to a private address.');
    const addresses = await lookup(url.hostname, { all: true, verbatim: true });
    if (addresses.length === 0 || addresses.some((entry) => privateHost(entry.address))) {
      throw new Error('The webhook URL resolves to a private address.');
    }
  }
  return url;
}

function normalizeEvents(input: unknown): WebhookEventType[] | null {
  if (!Array.isArray(input)) return null;
  const unique = [...new Set(input.filter((value): value is string => typeof value === 'string'))];
  if (unique.length === 0 || unique.length > WEBHOOK_EVENT_TYPES.length) return null;
  if (!unique.every((event) => WEBHOOK_EVENT_TYPES.includes(event as WebhookEventType))) return null;
  return unique as WebhookEventType[];
}

export async function listWebhookEndpoints(ownerId: string): Promise<WebhookEndpoint[]> {
  const rows = await sql<EndpointRow[]>`
    select id, url, description, events, status, last_success_at, last_failure_at,
      created_at, updated_at
    from webhook_endpoints where owner_id = ${ownerId}
    order by created_at desc`;
  return rows.map(mapEndpoint);
}

export async function createWebhookEndpoint(
  ownerId: string,
  input: { url: string; description?: string | null; events: unknown },
): Promise<WebhookEndpointResult> {
  const events = normalizeEvents(input.events);
  if (!events) return { ok: false, code: 'invalid', error: 'Choose at least one supported event.' };
  let url: URL;
  try {
    url = await validateWebhookUrl(String(input.url ?? ''));
  } catch (error) {
    return { ok: false, code: 'invalid', error: error instanceof Error ? error.message : 'Invalid URL.' };
  }
  const [count] = await sql<{ count: number | string }[]>`
    select count(*)::int as count from webhook_endpoints where owner_id = ${ownerId}`;
  if (Number(count?.count ?? 0) >= MAX_ENDPOINTS_PER_OWNER) {
    return { ok: false, code: 'limit', error: `You can create at most ${MAX_ENDPOINTS_PER_OWNER} webhook endpoints.` };
  }
  const secret = randomBytes(32).toString('base64url');
  const description = input.description?.trim().slice(0, 200) || null;
  const [row] = await sql<EndpointRow[]>`
    insert into webhook_endpoints (owner_id, url, description, events, secret_encrypted)
    values (${ownerId}, ${url.toString()}, ${description}, ${events}, ${encryptSecret(secret)})
    returning id, url, description, events, status, last_success_at, last_failure_at,
      created_at, updated_at`;
  return { ok: true, endpoint: mapEndpoint(row), secret };
}

export async function updateWebhookEndpoint(
  ownerId: string,
  endpointId: string,
  input: { url?: string; description?: string | null; events?: unknown; status?: string },
): Promise<WebhookEndpointResult> {
  const [current] = await sql<EndpointRow[]>`
    select id, url, description, events, status, last_success_at, last_failure_at,
      created_at, updated_at
    from webhook_endpoints where id = ${endpointId} and owner_id = ${ownerId}`;
  if (!current) return { ok: false, code: 'not_found', error: 'Webhook endpoint not found.' };
  let url = current.url;
  if (input.url !== undefined) {
    try {
      url = (await validateWebhookUrl(String(input.url))).toString();
    } catch (error) {
      return { ok: false, code: 'invalid', error: error instanceof Error ? error.message : 'Invalid URL.' };
    }
  }
  const events = input.events === undefined ? current.events : normalizeEvents(input.events);
  if (!events) return { ok: false, code: 'invalid', error: 'Choose at least one supported event.' };
  const status =
    input.status === undefined
      ? current.status
      : input.status === 'active' || input.status === 'paused'
        ? input.status
        : null;
  if (!status) return { ok: false, code: 'invalid', error: 'Status must be active or paused.' };
  const description =
    input.description === undefined
      ? current.description
      : input.description?.trim().slice(0, 200) || null;
  const [row] = await sql<EndpointRow[]>`
    update webhook_endpoints
    set url = ${url}, description = ${description}, events = ${events}, status = ${status},
      updated_at = now()
    where id = ${endpointId} and owner_id = ${ownerId}
    returning id, url, description, events, status, last_success_at, last_failure_at,
      created_at, updated_at`;
  return { ok: true, endpoint: mapEndpoint(row) };
}

export async function deleteWebhookEndpoint(
  ownerId: string,
  endpointId: string,
): Promise<{ ok: boolean }> {
  const rows = await sql`
    delete from webhook_endpoints where id = ${endpointId} and owner_id = ${ownerId}
    returning id`;
  return { ok: rows.length > 0 };
}

export async function rotateWebhookSecret(
  ownerId: string,
  endpointId: string,
): Promise<WebhookEndpointResult> {
  const secret = randomBytes(32).toString('base64url');
  const [row] = await sql<EndpointRow[]>`
    update webhook_endpoints set secret_encrypted = ${encryptSecret(secret)}, updated_at = now()
    where id = ${endpointId} and owner_id = ${ownerId}
    returning id, url, description, events, status, last_success_at, last_failure_at,
      created_at, updated_at`;
  if (!row) return { ok: false, code: 'not_found', error: 'Webhook endpoint not found.' };
  return { ok: true, endpoint: mapEndpoint(row), secret };
}

export type WebhookDelivery = {
  id: string;
  eventId: string;
  eventType: string;
  status: string;
  attempts: number;
  responseStatus: number | null;
  lastError: string | null;
  createdAt: string;
  deliveredAt: string | null;
};

export async function listWebhookDeliveries(
  ownerId: string,
  endpointId: string,
  limit = 20,
): Promise<WebhookDelivery[] | null> {
  const [owned] = await sql<{ id: string }[]>`
    select id from webhook_endpoints where id = ${endpointId} and owner_id = ${ownerId}`;
  if (!owned) return null;
  const rows = await sql<
    {
      id: string;
      event_id: string;
      event_type: string;
      status: string;
      attempts: number | string;
      response_status: number | null;
      last_error: string | null;
      created_at: Date | string;
      delivered_at: Date | string | null;
    }[]
  >`
    select id, event_id, event_type, status, attempts, response_status, last_error,
      created_at, delivered_at
    from webhook_deliveries where endpoint_id = ${endpointId}
    order by created_at desc limit ${Math.min(Math.max(limit, 1), 100)}`;
  return rows.map((row) => ({
    id: row.id,
    eventId: row.event_id,
    eventType: row.event_type,
    status: row.status,
    attempts: Number(row.attempts),
    responseStatus: row.response_status,
    lastError: row.last_error,
    createdAt: new Date(row.created_at).toISOString(),
    deliveredAt: row.delivered_at ? new Date(row.delivered_at).toISOString() : null,
  }));
}

export async function queueWebhookTest(
  ownerId: string,
  endpointId: string,
): Promise<{ ok: true; deliveryId: string } | { ok: false; code: 'not_found' | 'invalid'; error: string }> {
  const [endpoint] = await sql<{ id: string; status: string }[]>`
    select id, status from webhook_endpoints where id = ${endpointId} and owner_id = ${ownerId}`;
  if (!endpoint) return { ok: false, code: 'not_found', error: 'Webhook endpoint not found.' };
  if (endpoint.status !== 'active') {
    return { ok: false, code: 'invalid', error: 'Activate the endpoint before sending a test.' };
  }
  const eventId = randomUUID();
  const deliveryId = await insertDelivery(endpointId, eventId, 'webhook.test', {
    message: 'Test delivery from attnd.io',
  });
  return { ok: true, deliveryId };
}

export async function enqueueWebhookEvent(
  ownerId: string,
  type: WebhookEventType,
  data: Record<string, unknown>,
): Promise<number> {
  if (!(await hasFeature(ownerId, 'owner', 'webhooks'))) return 0;
  const eventId = randomUUID();
  const payload = {
    id: eventId,
    type,
    createdAt: new Date().toISOString(),
    data,
  };
  const rows = await sql<{ id: string }[]>`
    insert into webhook_deliveries (endpoint_id, event_id, event_type, payload)
    select id, ${eventId}::uuid, ${type}, ${JSON.stringify(payload)}::jsonb
    from webhook_endpoints
    where owner_id = ${ownerId} and status = 'active' and ${type} = any(events)
    returning id`;
  return rows.length;
}

async function insertDelivery(
  endpointId: string,
  eventId: string,
  type: string,
  data: Record<string, unknown>,
): Promise<string> {
  const payload = { id: eventId, type, createdAt: new Date().toISOString(), data };
  const [row] = await sql<{ id: string }[]>`
    insert into webhook_deliveries (endpoint_id, event_id, event_type, payload)
    values (${endpointId}, ${eventId}::uuid, ${type}, ${JSON.stringify(payload)}::jsonb)
    on conflict (endpoint_id, event_id) do nothing
    returning id`;
  return row?.id ?? eventId;
}

/** Resolve a queue's owner and enqueue the event for that account. */
export async function emitQueueWebhook(
  queueId: string,
  type: WebhookEventType,
  data: Record<string, unknown>,
): Promise<void> {
  const [queue] = await sql<{ owner_id: string }[]>`
    select owner_id from queues where id = ${queueId}`;
  if (queue) await enqueueWebhookEvent(queue.owner_id, type, data);
}

/** Resolve an occurrence's queue/owner and enqueue the event. */
export async function emitOccurrenceWebhook(
  occurrenceId: string,
  type: WebhookEventType,
  data: Record<string, unknown>,
): Promise<void> {
  const [row] = await sql<{ owner_id: string; queue_id: string }[]>`
    select q.owner_id, q.id as queue_id
    from attendance_occurrences ao join queues q on q.id = ao.queue_id
    where ao.id = ${occurrenceId}`;
  if (row) {
    await enqueueWebhookEvent(row.owner_id, type, {
      ...data,
      queueId: row.queue_id,
      occurrenceId,
    });
  }
}

export function webhookSignature(secret: string, timestamp: number, body: string): string {
  return createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

type ClaimedDelivery = {
  id: string;
  event_id: string;
  event_type: string;
  payload: string | Record<string, unknown>;
  attempts: number | string;
  url: string;
  secret_encrypted: string;
  endpoint_status: string;
};

async function claimDelivery(now: Date): Promise<ClaimedDelivery | undefined> {
  const [row] = await sql<ClaimedDelivery[]>`
    with candidate as (
      select d.id from webhook_deliveries d
      join webhook_endpoints e on e.id = d.endpoint_id
      where (
          d.status in ('pending', 'failed')
          or (d.status = 'sending' and d.last_attempt_at < now() - interval '5 minutes')
        )
        and d.next_attempt_at <= ${now}
        and e.status = 'active'
      order by d.next_attempt_at asc
      limit 1
      for update of d skip locked
    )
    update webhook_deliveries d
    set status = 'sending', attempts = d.attempts + 1, last_attempt_at = now()
    from candidate c, webhook_endpoints e
    where d.id = c.id and e.id = d.endpoint_id
    returning d.id, d.event_id, d.event_type, d.payload, d.attempts, e.url,
      e.secret_encrypted, e.status as endpoint_status`;
  return row;
}

function retryDelay(attempts: number): Date | null {
  if (attempts >= WEBHOOK_MAX_ATTEMPTS) return null;
  const minutes = RETRY_MINUTES[Math.min(attempts - 1, RETRY_MINUTES.length - 1)] ?? 1440;
  return new Date(Date.now() + minutes * 60_000);
}

async function markFailure(
  delivery: ClaimedDelivery,
  attempts: number,
  reason: string,
  responseStatus: number | null,
  kind: 'retry' | 'dead',
): Promise<void> {
  const next = kind === 'dead' ? null : retryDelay(attempts);
  await sql`
    update webhook_deliveries
    set status = ${next ? 'failed' : 'dead'}, next_attempt_at = ${next ?? new Date()},
      last_error = ${reason.slice(0, 500)}, response_status = ${responseStatus}
    where id = ${delivery.id}`;
  await sql`
    update webhook_endpoints set last_failure_at = now()
    where id = (select endpoint_id from webhook_deliveries where id = ${delivery.id})`;
}

function payloadText(payload: string | Record<string, unknown>): string {
  return typeof payload === 'string' ? payload : JSON.stringify(payload);
}

export type WebhookDispatchResult = { sent: number; failed: number; dead: number };

/** Deliver due webhook rows. Each row is claimed atomically and signed at send. */
export async function dispatchWebhookPending(
  now: Date = new Date(),
  limit = 20,
): Promise<WebhookDispatchResult> {
  const result: WebhookDispatchResult = { sent: 0, failed: 0, dead: 0 };
  for (let index = 0; index < limit; index += 1) {
    const delivery = await claimDelivery(now);
    if (!delivery) break;
    const secret = decryptSecret(delivery.secret_encrypted);
    if (!secret) {
      await markFailure(delivery, Number(delivery.attempts), 'missing_secret', null, 'dead');
      result.dead += 1;
      continue;
    }
    const body = payloadText(delivery.payload);
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = webhookSignature(secret, timestamp, body);
    try {
      const response = await fetch(delivery.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'attnd.io-webhooks/1',
          'x-attndio-event-id': delivery.event_id,
          'x-attndio-event-type': delivery.event_type,
          'x-attndio-signature': `t=${timestamp},${SIGNATURE_VERSION}=${signature}`,
        },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (response.ok) {
        await sql`
          update webhook_deliveries
          set status = 'sent', delivered_at = now(), response_status = ${response.status},
            last_error = null
          where id = ${delivery.id}`;
        await sql`
          update webhook_endpoints set last_success_at = now()
          where id = (select endpoint_id from webhook_deliveries where id = ${delivery.id})`;
        result.sent += 1;
      } else {
        const attempts = Number(delivery.attempts);
        const dead = attempts >= WEBHOOK_MAX_ATTEMPTS;
        await markFailure(delivery, attempts, `http_${response.status}`, response.status, dead ? 'dead' : 'retry');
        if (dead) result.dead += 1;
        else result.failed += 1;
      }
    } catch (error) {
      const attempts = Number(delivery.attempts);
      const dead = attempts >= WEBHOOK_MAX_ATTEMPTS;
      const message = error instanceof Error ? error.message : 'request_failed';
      await markFailure(delivery, attempts, message, null, dead ? 'dead' : 'retry');
      if (dead) result.dead += 1;
      else result.failed += 1;
    }
  }
  return result;
}

type SchedulerLog = {
  info: (context: Record<string, unknown>, message: string) => void;
  error: (context: Record<string, unknown>, message: string) => void;
};

let scheduler: NodeJS.Timeout | null = null;
let ticking = false;

export function startWebhookScheduler(log: SchedulerLog, intervalMs = 15_000): void {
  if (scheduler) return;
  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try {
      const result = await dispatchWebhookPending();
      if (result.sent || result.failed || result.dead) {
        log.info(result, 'webhook deliveries processed');
      }
      reportHeartbeat('webhooks');
    } catch (error) {
      log.error({ err: error }, 'webhook delivery tick failed');
      reportHeartbeat('webhooks', 'fail');
    } finally {
      ticking = false;
    }
  };
  scheduler = setInterval(() => void tick(), intervalMs);
  scheduler.unref?.();
  void tick();
}

export function stopWebhookScheduler(): void {
  if (scheduler) clearInterval(scheduler);
  scheduler = null;
}
