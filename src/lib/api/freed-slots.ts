import { apiFetch } from '@/lib/api-client';

/**
 * Subscriber freed-slot alerts + range picker (J3).
 *
 * A watch is a contiguous range of slot instants the user would accept. When a
 * booked slot frees up the server offers it to the oldest matching watch (FIFO),
 * cascading on decline/expiry. `auto_apply` claims on the user's behalf.
 */
export type SlotWatch = {
  id: string;
  queue_id: string;
  range_start: string;
  range_end: string;
  auto_apply: boolean;
  active: boolean;
  created_at: string;
};

export type SlotOffer = {
  id: string;
  queue_id: string;
  user_id: string;
  slot_start: string;
  slot_end: string | null;
  status: 'pending' | 'claimed' | 'declined' | 'expired';
  auto: boolean;
  expires_at: string;
  queue_name?: string;
};

export type SlotOccupancy = { slotStart: string; taken: number; capacity: number };

/** users applied / selected slots — how contested the chosen range is. */
export type SlotDensity = { applied: number; slots: number; density: number };

function iso(slots: Date[]): string[] {
  return slots.map((s) => s.toISOString());
}

export async function getSlotWatch(
  queueId: string,
): Promise<{ watch: SlotWatch | null; offers: SlotOffer[] }> {
  return apiFetch(`/api/queues/${queueId}/slot-watch`);
}

export async function saveSlotWatch(
  queueId: string,
  range: { start: Date; end: Date; autoApply: boolean },
): Promise<SlotWatch> {
  const res = await apiFetch<{ watch: SlotWatch }>(`/api/queues/${queueId}/slot-watch`, {
    method: 'PUT',
    body: {
      rangeStart: range.start.toISOString(),
      rangeEnd: range.end.toISOString(),
      autoApply: range.autoApply,
    },
  });
  return res.watch;
}

export async function removeSlotWatch(queueId: string): Promise<void> {
  await apiFetch(`/api/queues/${queueId}/slot-watch`, { method: 'DELETE' });
}

export async function getSlotOccupancy(
  queueId: string,
  slots: Date[],
): Promise<SlotOccupancy[]> {
  const res = await apiFetch<{ slots: SlotOccupancy[] }>(`/api/queues/${queueId}/occupancy`, {
    method: 'POST',
    body: { slots: iso(slots) },
  });
  return res.slots;
}

export type DayOccupancy = { day: string; taken: number };

/** Active-ticket counts per day (day-granularity picker). */
export async function getDayOccupancy(
  queueId: string,
  days: Date[],
): Promise<DayOccupancy[]> {
  const res = await apiFetch<{ days: DayOccupancy[] }>(`/api/queues/${queueId}/day-occupancy`, {
    method: 'POST',
    body: { days: iso(days) },
  });
  return res.days;
}

export async function getSlotDensity(queueId: string, slots: Date[]): Promise<SlotDensity> {
  return apiFetch(`/api/queues/${queueId}/slot-density`, {
    method: 'POST',
    body: { slots: iso(slots) },
  });
}

export async function listMyOffers(): Promise<SlotOffer[]> {
  const res = await apiFetch<{ offers: SlotOffer[] }>('/api/offers');
  return res.offers;
}

export async function claimFreedSlot(offerId: string): Promise<void> {
  await apiFetch(`/api/offers/${offerId}/claim`, { method: 'POST' });
}

export async function declineFreedSlot(offerId: string): Promise<void> {
  await apiFetch(`/api/offers/${offerId}/decline`, { method: 'POST' });
}
