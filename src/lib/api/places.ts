import { apiFetch } from '@/lib/api-client';

/**
 * "My places" (J5) — the unified account overview. The backend aggregates the
 * account's bookings, upcoming attendance registrations and freed-slot watches
 * into a single ordered list (see `backend/src/lib/places.ts`); the client only
 * renders and dispatches the actions.
 */
export type PlaceKind = 'booking' | 'event' | 'watch';

/** Action tokens the client maps to the matching API call (per kind). */
export type PlaceAction = 'cancel' | 'claim' | 'manage';

export type PlaceOffer = {
  id: string;
  slotStart: string | null;
  expiresAt: string;
  auto: boolean;
};

export type PlaceBooking = {
  ticketNumber: string | null;
  position: number | null;
  clientName: string | null;
};

export type PlaceEvent = {
  rsvpStatus: string;
  attendanceStatus: string;
  coverImageUrl: string | null;
  city: string | null;
  address: string | null;
};

export type PlaceWatch = {
  assignmentName: string | null;
  autoApply: boolean;
  missed: boolean;
};

export type Place = {
  id: string;
  kind: PlaceKind;
  sourceId: string;
  queueId: string;
  title: string;
  organizationName: string | null;
  startsAt: string | null;
  endsAt: string | null;
  status: string;
  archived: boolean;
  reminder: boolean;
  offer: PlaceOffer | null;
  actions: PlaceAction[];
  occurrenceId: string | null;
  assignmentId: string | null;
  booking: PlaceBooking | null;
  event: PlaceEvent | null;
  watch: PlaceWatch | null;
};

/** Fetch the account's places, localized; default locale = the active UI locale. */
export async function getMyPlaces(locale?: string): Promise<Place[]> {
  const query = locale ? `?locale=${encodeURIComponent(locale)}` : '';
  const res = await apiFetch<{ places: Place[] }>(`/api/me/places${query}`);
  return res.places;
}
