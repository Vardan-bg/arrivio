import { apiFetch } from '@/lib/api-client';

/**
 * Subscriber freed-slot alerts + range picker (J3), scoped to a **service**
 * (leaf assignment). Availability, watches and offers are per service.
 */
export type SlotWatch = {
  id: string;
  queue_id: string;
  assignment_id: string | null;
  range_start: string;
  range_end: string;
  auto_apply: boolean;
  active: boolean;
  fulfilled_at: string | null;
  created_at: string;
};

export type SlotOffer = {
  id: string;
  queue_id: string;
  user_id: string;
  assignment_id: string | null;
  slot_start: string;
  slot_end: string | null;
  status: 'pending' | 'claimed' | 'declined' | 'expired';
  auto: boolean;
  expires_at: string;
  queue_name?: string;
};

export type SlotOccupancy = { slotStart: string; taken: number; capacity: number };
export type DayOccupancy = { day: string; taken: number };

/** users applied / selected slots — how contested the chosen range is. */
export type SlotDensity = { applied: number; slots: number; density: number };
export type WatchQuota = { used: number; limit: number };

function iso(slots: Date[]): string[] {
  return slots.map((s) => s.toISOString());
}

export async function getSlotWatch(
  queueId: string,
  assignmentId: string | null,
): Promise<{ watch: SlotWatch | null; offers: SlotOffer[]; quota: WatchQuota }> {
  const q = assignmentId ? `?assignmentId=${assignmentId}` : '';
  const res = await apiFetch<{ watch: SlotWatch | null; offers: SlotOffer[]; quota: WatchQuota }>(
    `/api/queues/${queueId}/slot-watch${q}`,
  );
  return { watch: res.watch ?? null, offers: res.offers ?? [], quota: res.quota };
}

export async function saveSlotWatch(
  queueId: string,
  range: { assignmentId: string | null; start: Date; end: Date; autoApply: boolean },
): Promise<SlotWatch> {
  const res = await apiFetch<{ watch: SlotWatch }>(`/api/queues/${queueId}/slot-watch`, {
    method: 'PUT',
    body: {
      assignmentId: range.assignmentId,
      rangeStart: range.start.toISOString(),
      rangeEnd: range.end.toISOString(),
      autoApply: range.autoApply,
    },
  });
  return res.watch;
}

export async function removeSlotWatch(queueId: string, assignmentId: string | null): Promise<void> {
  const q = assignmentId ? `?assignmentId=${assignmentId}` : '';
  await apiFetch(`/api/queues/${queueId}/slot-watch${q}`, { method: 'DELETE' });
}

export async function getSlotOccupancy(
  queueId: string,
  assignmentId: string | null,
  slots: Date[],
): Promise<SlotOccupancy[]> {
  const res = await apiFetch<{ slots: SlotOccupancy[] }>(`/api/queues/${queueId}/occupancy`, {
    method: 'POST',
    body: { assignmentId, slots: iso(slots) },
  });
  return res.slots;
}

export async function getDayOccupancy(
  queueId: string,
  assignmentId: string | null,
  days: Date[],
): Promise<DayOccupancy[]> {
  const res = await apiFetch<{ days: DayOccupancy[] }>(`/api/queues/${queueId}/day-occupancy`, {
    method: 'POST',
    body: { assignmentId, days: iso(days) },
  });
  return res.days;
}

export async function getSlotDensity(
  queueId: string,
  assignmentId: string | null,
  slots: Date[],
): Promise<SlotDensity> {
  return apiFetch(`/api/queues/${queueId}/slot-density`, {
    method: 'POST',
    body: { assignmentId, slots: iso(slots) },
  });
}

export async function listMyOffers(): Promise<SlotOffer[]> {
  const res = await apiFetch<{ offers: SlotOffer[] }>('/api/offers');
  return res.offers;
}

export type MyWatch = SlotWatch & { queue_name: string; assignment_name: string | null };

export async function listMyWatches(): Promise<{ watches: MyWatch[]; quota: WatchQuota }> {
  return apiFetch<{ watches: MyWatch[]; quota: WatchQuota }>('/api/watches');
}

export async function claimFreedSlot(offerId: string): Promise<void> {
  await apiFetch(`/api/offers/${offerId}/claim`, { method: 'POST' });
}

export async function declineFreedSlot(offerId: string): Promise<void> {
  await apiFetch(`/api/offers/${offerId}/decline`, { method: 'POST' });
}
