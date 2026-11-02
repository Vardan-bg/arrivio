import { apiFetch } from '@/lib/api-client';

export type WebhookEventType =
  | 'booking.created'
  | 'booking.cancelled'
  | 'attendance.registered'
  | 'attendance.checked_in'
  | 'waitlist.slot_filled';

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

export function getWebhooks(): Promise<{
  events: WebhookEventType[];
  endpoints: WebhookEndpoint[];
}> {
  return apiFetch('/api/webhooks');
}

export function createWebhook(input: {
  url: string;
  description?: string | null;
  events: WebhookEventType[];
}): Promise<{ endpoint: WebhookEndpoint; secret: string }> {
  return apiFetch('/api/webhooks', { method: 'POST', body: input });
}

export function updateWebhook(
  id: string,
  input: {
    url?: string;
    description?: string | null;
    events?: WebhookEventType[];
    status?: 'active' | 'paused';
  },
): Promise<{ endpoint: WebhookEndpoint }> {
  return apiFetch(`/api/webhooks/${id}`, { method: 'PATCH', body: input });
}

export function deleteWebhook(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`/api/webhooks/${id}`, { method: 'DELETE' });
}

export function rotateWebhookSecret(
  id: string,
): Promise<{ endpoint: WebhookEndpoint; secret: string }> {
  return apiFetch(`/api/webhooks/${id}/rotate`, { method: 'POST' });
}

export function testWebhook(id: string): Promise<{ deliveryId: string }> {
  return apiFetch(`/api/webhooks/${id}/test`, { method: 'POST' });
}

export async function getWebhookDeliveries(id: string): Promise<WebhookDelivery[]> {
  const { deliveries } = await apiFetch<{ deliveries: WebhookDelivery[] }>(
    `/api/webhooks/${id}/deliveries?limit=20`,
  );
  return deliveries;
}
