import { sql } from '../db';
import { listMyRegistrations, type MyAttendanceRegistration } from './attendance';
import { listMyOffers, listMyWatches, type MyWatch } from './freedSlots';
import { resolveTranslationContent } from './translations';

/**
 * "My places" (J5) — one aggregate read over everything the signed-in account
 * currently relates to: booking tickets, upcoming attendance registrations and
 * freed-slot watches. It is a *view* over the same reads the individual screens
 * already use (`listMyWatches`, `listMyRegistrations`, the tickets query), not a
 * new source of truth, and it computes the presentation-level business rules
 * (archived, reminder, available action) once, server-side, so the client only
 * renders.
 *
 * Identity is never merged: a booking and a watch for the same queue are two
 * entries, as are several bookings at the same place. Each entry keeps a stable
 * `id` (`kind:sourceId`), its `kind`, raw `status` and a small `actions` list.
 */

export const ACTIVE_TICKET_STATUSES = ['waiting', 'called', 'in_progress'] as const;

export type PlaceKind = 'booking' | 'event' | 'watch';

/** Client-side action tokens; the client maps each to the matching API call. */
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
  /** Stable across kinds: `${kind}:${sourceId}`. */
  id: string;
  kind: PlaceKind;
  /** Underlying row id (ticket / registration / watch). */
  sourceId: string;
  queueId: string;
  /** Queue / event name, localized. */
  title: string;
  organizationName: string | null;
  startsAt: string | null;
  endsAt: string | null;
  /** Raw status token: ticket status, RSVP status, or watch waiting/ready/missed. */
  status: string;
  /** Terminal/past → the client shows it under "Past", never the active overview. */
  archived: boolean;
  /** A reminder is scheduled (future start, still active). */
  reminder: boolean;
  /** Live freed-slot offer, when the entry's watch currently holds one. */
  offer: PlaceOffer | null;
  /** Up to two contextually useful actions; empty when none applies. */
  actions: PlaceAction[];
  /** Navigation ids. */
  occurrenceId: string | null;
  assignmentId: string | null;
  booking: PlaceBooking | null;
  event: PlaceEvent | null;
  watch: PlaceWatch | null;
};

type TicketPlaceRow = {
  id: string;
  queue_id: string;
  ticket_number: string | null;
  position: number | null;
  status: string;
  slot_start: string | null;
  slot_end: string | null;
  client_name: string | null;
  translations: unknown;
  default_locale: string | null;
  organization_translations: unknown;
  organization_default_locale: string | null;
};

/** Booking tickets belong in the archive once terminal or their slot has passed. */
function isArchivedTicket(
  status: string,
  slotStart: string | null,
  slotEnd: string | null,
  now: number,
): boolean {
  if (!(ACTIVE_TICKET_STATUSES as readonly string[]).includes(status)) return true;
  // Being served now: the slot may have started in the past — still active.
  if (status === 'in_progress') return false;
  const end = slotEnd ?? slotStart;
  return end != null && new Date(end).getTime() < now;
}

function bookingPlace(row: TicketPlaceRow, locale: string | null | undefined, now: number): Place {
  const queue = resolveTranslationContent(row.translations, locale, row.default_locale);
  const org = resolveTranslationContent(
    row.organization_translations,
    locale,
    row.organization_default_locale,
  );
  const startsAt = row.slot_start ? new Date(row.slot_start).toISOString() : null;
  const archived = isArchivedTicket(row.status, row.slot_start, row.slot_end, now);
  const cancellable = row.status === 'waiting' || row.status === 'called';
  return {
    id: `booking:${row.id}`,
    kind: 'booking',
    sourceId: row.id,
    queueId: row.queue_id,
    title: queue.name ?? '',
    organizationName: org.name,
    startsAt,
    endsAt: row.slot_end ? new Date(row.slot_end).toISOString() : null,
    status: row.status,
    archived,
    reminder: !archived && cancellable && startsAt != null && new Date(startsAt).getTime() > now,
    offer: null,
    actions: cancellable ? ['cancel'] : [],
    occurrenceId: null,
    assignmentId: null,
    booking: {
      ticketNumber: row.ticket_number,
      position: row.position,
      clientName: row.client_name,
    },
    event: null,
    watch: null,
  };
}

function eventPlace(reg: MyAttendanceRegistration, now: number): Place {
  const { occurrence } = reg;
  const cancellable =
    reg.rsvpStatus === 'going' || reg.rsvpStatus === 'maybe' || reg.rsvpStatus === 'waitlisted';
  const archived =
    reg.rsvpStatus === 'declined' ||
    reg.rsvpStatus === 'cancelled' ||
    new Date(occurrence.endsAt).getTime() < now;
  return {
    id: `event:${reg.id}`,
    kind: 'event',
    sourceId: reg.id,
    queueId: occurrence.queueId,
    title: occurrence.queueName,
    organizationName: occurrence.organizationName || null,
    startsAt: occurrence.startsAt,
    endsAt: occurrence.endsAt,
    status: reg.rsvpStatus,
    archived,
    reminder: !archived && cancellable && new Date(occurrence.startsAt).getTime() > now,
    offer: null,
    actions: cancellable ? ['cancel'] : [],
    occurrenceId: occurrence.id,
    assignmentId: null,
    booking: null,
    event: {
      rsvpStatus: reg.rsvpStatus,
      attendanceStatus: reg.attendanceStatus,
      coverImageUrl: occurrence.coverImageUrl,
      city: occurrence.city,
      address: occurrence.address,
    },
    watch: null,
  };
}

function watchPlace(watch: MyWatch, offer: PlaceOffer | null): Place {
  const missed = !watch.active && watch.missed_at != null;
  const status = offer ? 'ready' : missed ? 'missed' : 'waiting';
  return {
    id: `watch:${watch.id}`,
    kind: 'watch',
    sourceId: watch.id,
    queueId: watch.queue_id,
    title: watch.queue_name,
    organizationName: watch.organization_name,
    startsAt: new Date(watch.range_start).toISOString(),
    endsAt: new Date(watch.range_end).toISOString(),
    status,
    archived: false,
    reminder: false,
    offer,
    // A live offer is the urgent case (claim first); otherwise manage the watch,
    // remove it, or re-arm a missed one from the same screen.
    actions: offer ? ['claim', 'manage'] : ['manage', 'cancel'],
    occurrenceId: null,
    assignmentId: watch.assignment_id,
    booking: null,
    event: null,
    watch: {
      assignmentName: watch.assignment_name,
      autoApply: watch.auto_apply,
      missed,
    },
  };
}

/** Group for ordering: live offers (0) → upcoming bookings/events (1) → watches (2). */
function orderGroup(place: Place): number {
  if (place.offer) return 0;
  if (place.kind === 'watch') return 2;
  return 1;
}

export async function listMyTickets(userId: string): Promise<TicketPlaceRow[]> {
  return sql<TicketPlaceRow[]>`
    select t.id, t.queue_id, t.ticket_number, t.position, t.status::text as status,
           t.slot_start, t.slot_end,
           c.name as client_name,
           q.translations, q.default_locale,
           q.organization_translations, q.organization_default_locale
    from tickets t
    join queues_with_content q on q.id = t.queue_id
    left join clients c on c.id = t.client_id
    where t.user_id = ${userId}
    order by t.created_at desc
    limit 200`;
}

/**
 * The unified "my places" list. Active entries come first in urgency order
 * (live offers → upcoming bookings/events → watches), archived bookings and
 * registrations after them, newest first. Nothing is deduplicated.
 */
export async function listMyPlaces(
  userId: string,
  locale?: string | null,
): Promise<Place[]> {
  const now = Date.now();
  const [tickets, registrations, watches, offers] = await Promise.all([
    listMyTickets(userId),
    listMyRegistrations(userId, locale),
    listMyWatches(userId),
    listMyOffers(userId),
  ]);

  const offerByWatch = new Map(offers.map((offer) => [offer.watch_id, offer]));

  const places: Place[] = [
    ...tickets.map((row) => bookingPlace(row, locale, now)),
    ...registrations.map((reg) => eventPlace(reg, now)),
    ...watches.map((watch) => {
      const offer = offerByWatch.get(watch.id);
      return watchPlace(
        watch,
        offer
          ? {
              id: offer.id,
              slotStart: offer.slot_start ? new Date(offer.slot_start).toISOString() : null,
              expiresAt: new Date(offer.expires_at).toISOString(),
              auto: offer.auto,
            }
          : null,
      );
    }),
  ];

  const active = places.filter((place) => !place.archived);
  const archived = places.filter((place) => place.archived);

  active.sort((a, b) => {
    const groupDiff = orderGroup(a) - orderGroup(b);
    if (groupDiff !== 0) return groupDiff;
    if (a.offer && b.offer) {
      return new Date(a.offer.expiresAt).getTime() - new Date(b.offer.expiresAt).getTime();
    }
    const aStart = a.startsAt ?? '';
    const bStart = b.startsAt ?? '';
    // Upcoming bookings/events: soonest first. Watches (no fixed slot): newest
    // range first.
    return orderGroup(a) === 1 ? aStart.localeCompare(bStart) : bStart.localeCompare(aStart);
  });
  archived.sort((a, b) => (b.startsAt ?? '').localeCompare(a.startsAt ?? ''));

  return [...active, ...archived];
}
