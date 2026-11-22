import { APP_SCHEME } from '../shared/brand';
import {
  editorialDiscoveryOccurrence,
  editorialDiscoveryCategory,
  EDITORIAL_DISCOVERY_CATEGORIES,
  orderDiscoveryOccurrences,
} from '../shared/editorial-discovery';
import type { EditorialEvent } from '../shared/editorial';
import { ATTENDANCE_CODE_ALPHABET, ATTENDANCE_CODE_LENGTH } from '../shared/attendance-code';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type postgres from 'postgres';
import type { TransactionSql } from 'postgres';

import { sql } from '../db';
import { config } from '../config';

import { getStaffRole } from './tickets';
import { decryptSecret, encryptSecret } from './attendance-secrets';
import { normalizeEmailLocale } from './email-copy';
import { normalizeStorageUrl } from './storage-url';
import { resolveTranslationContent } from './translations';

/** View JSON columns that let a reader resolve an occurrence's text. */
type OccurrenceTranslationColumns = {
  translations: unknown;
  default_locale: string | null;
  organization_translations: unknown;
  organization_default_locale: string | null;
};

/** Resolve an occurrence's queue/org text for `locale` (source fallback). */
function localizedOccurrenceText(
  row: OccurrenceTranslationColumns,
  locale: string | null | undefined,
): {
  queueName: string;
  description: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  stateRegion: string | null;
  postcode: string | null;
  organizationName: string;
} {
  const queue = resolveTranslationContent(row.translations, locale, row.default_locale);
  const org = resolveTranslationContent(
    row.organization_translations,
    locale,
    row.organization_default_locale,
  );
  return {
    queueName: queue.name ?? '',
    description: queue.description,
    address: queue.address,
    city: queue.city,
    country: queue.country,
    stateRegion: queue.state_region,
    postcode: queue.postcode,
    organizationName: org.name ?? '',
  };
}

export type RsvpStatus = 'going' | 'maybe' | 'declined' | 'waitlisted' | 'cancelled';
export type RequestedRsvpStatus = Exclude<RsvpStatus, 'waitlisted' | 'cancelled'>;
export type AttendanceStatus = 'not_checked_in' | 'checked_in' | 'checked_out' | 'no_show';

export type AttendanceOccurrence = {
  id: string;
  queueId: string;
  queueName: string;
  description: string | null;
  category: string;
  coverImageUrl: string | null;
  isPaid?: boolean;
  ticketPrice?: number | null;
  currency?: string | null;
  stateRegion?: string | null;
  postcode?: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  organizationId: string;
  organizationName: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  capacity: number | null;
  /** RSVPs marked "going" (trigger-maintained; safe to expose publicly). */
  goingCount: number;
  registrationOpenAt: string | null;
  registrationCloseAt: string | null;
  status: 'active' | 'closed' | 'cancelled';
  createdAt: string;
  updatedAt: string;
};

export type AttendanceRegistration = {
  id: string;
  occurrenceId: string;
  userId: string | null;
  guestName: string | null;
  guestEmail: string | null;
  guestPhone: string | null;
  rsvpStatus: RsvpStatus;
  attendanceStatus: AttendanceStatus;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AttendanceRegistrationPayload = {
  registration: AttendanceRegistration;
  qrData?: string;
  recoveryCode?: string;
  manageToken?: string;
};

/** One date of a schedule submission (single create or a batch). */
export type OccurrenceScheduleInput = {
  startsAt?: string;
  endsAt?: string;
  timezone?: string;
  capacity?: number | null;
  registrationOpenAt?: string | null;
  registrationCloseAt?: string | null;
};

export type CreateOccurrenceInput = OccurrenceScheduleInput;

export type RsvpInput = {
  userId: string | null;
  rsvpStatus?: RequestedRsvpStatus;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  locale?: string;
};

type DateValue = string | Date;

type OccurrenceDbRow = OccurrenceTranslationColumns & {
  cancelled_venue?: {
    translations: {
      locale: string;
      address?: string | null;
      city?: string | null;
      state_region?: string | null;
      postcode?: string | null;
      country?: string | null;
    }[];
  } | null;
  id: string;
  queue_id: string;
  category: string;
  cover_image_url: string | null;
  is_paid?: boolean;
  ticket_price?: number | string | null;
  currency?: string | null;
  organization_id: string;
  starts_at: DateValue;
  ends_at: DateValue;
  timezone: string;
  capacity: number | string | null;
  going_count: number | string | null;
  registration_open_at: DateValue | null;
  registration_close_at: DateValue | null;
  status: 'active' | 'closed' | 'cancelled';
  created_at: DateValue;
  updated_at: DateValue;
};

type RegistrationDbRow = {
  id: string;
  occurrence_id: string;
  user_id: string | null;
  guest_name: string | null;
  guest_email: string | null;
  guest_phone: string | null;
  rsvp_status: RsvpStatus;
  attendance_status: AttendanceStatus;
  qr_secret_hash: string;
  manage_token_hash: string;
  recovery_code_hash: string;
  qr_secret_encrypted: string | null;
  recovery_code_encrypted: string | null;
  checked_in_at: DateValue | null;
  checked_out_at: DateValue | null;
  created_at: DateValue;
  updated_at: DateValue;
};

type RosterDbRow = RegistrationDbRow & {
  first_name: string | null;
  last_name: string | null;
};

type RegistrationWithOccurrenceDbRow = RegistrationDbRow &
  OccurrenceTranslationColumns & {
    queue_id: string;
    category: string;
    cover_image_url: string | null;
    organization_id: string;
    starts_at: DateValue;
    ends_at: DateValue;
    timezone: string;
    capacity: number | string | null;
    going_count: number | string | null;
    registration_open_at: DateValue | null;
    registration_close_at: DateValue | null;
    status: 'active' | 'closed' | 'cancelled';
    occurrence_created_at: DateValue;
    occurrence_updated_at: DateValue;
  };

type OperationResult =
  | {
      ok: true;
      registration: AttendanceRegistration;
      duplicate: boolean;
      operationId: string;
      attendeeName: string | null;
    }
  | {
      ok: false;
      code: 'not_found' | 'forbidden' | 'invalid' | 'invalid_state' | 'conflict';
      error: string;
    };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function toIso(value: DateValue | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

function hashSecret(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function randomSecret(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

function randomRecoveryCode(): string {
  let code = '';
  for (let i = 0; i < ATTENDANCE_CODE_LENGTH; i += 1)
    code += ATTENDANCE_CODE_ALPHABET[randomInt(ATTENDANCE_CODE_ALPHABET.length)];
  return code;
}

function operationId(): string {
  return randomBytes(16).toString('hex');
}

function normalizedEmail(value: string | undefined): string | null {
  const email = value?.trim().toLowerCase() ?? '';
  return email ? email : null;
}

function normalizedText(value: string | undefined, maxLength: number): string | null {
  const text = value?.trim() ?? '';
  return text ? text.slice(0, maxLength) : null;
}

function mapOccurrence(row: OccurrenceDbRow, locale?: string | null): AttendanceOccurrence {
  const text = localizedOccurrenceText(row, locale);
  if (row.status === 'cancelled' && row.cancelled_venue) {
    const historic =
      row.cancelled_venue.translations.find((item) => item.locale === locale) ??
      row.cancelled_venue.translations.find((item) => item.locale === row.default_locale);
    text.address = historic?.address ?? null;
    text.city = historic?.city ?? null;
    text.country = historic?.country ?? null;
    text.stateRegion = historic?.state_region ?? null;
    text.postcode = historic?.postcode ?? null;
  }
  return {
    id: row.id,
    queueId: row.queue_id,
    queueName: text.queueName,
    description: text.description,
    category: row.category,
    coverImageUrl: normalizeStorageUrl(row.cover_image_url),
    isPaid: row.is_paid,
    ticketPrice: row.ticket_price == null ? null : Number(row.ticket_price),
    currency: row.currency,
    stateRegion: text.stateRegion,
    postcode: text.postcode,
    address: text.address,
    city: text.city,
    country: text.country,
    organizationId: row.organization_id,
    organizationName: text.organizationName,
    startsAt: new Date(row.starts_at).toISOString(),
    endsAt: new Date(row.ends_at).toISOString(),
    timezone: row.timezone,
    capacity: row.capacity === null ? null : Number(row.capacity),
    goingCount: Number(row.going_count ?? 0),
    registrationOpenAt: toIso(row.registration_open_at),
    registrationCloseAt: toIso(row.registration_close_at),
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function mapRegistration(row: RegistrationDbRow): AttendanceRegistration {
  return {
    id: row.id,
    occurrenceId: row.occurrence_id,
    userId: row.user_id,
    guestName: row.guest_name,
    guestEmail: row.guest_email,
    guestPhone: row.guest_phone,
    rsvpStatus: row.rsvp_status,
    attendanceStatus: row.attendance_status,
    checkedInAt: toIso(row.checked_in_at),
    checkedOutAt: toIso(row.checked_out_at),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function sameSecret(hash: string, value: string): boolean {
  const candidate = Buffer.from(hashSecret(value), 'hex');
  const stored = Buffer.from(hash, 'hex');
  return candidate.length === stored.length && timingSafeEqual(candidate, stored);
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}

function invalidDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

async function occurrenceRows(ids: string[]): Promise<OccurrenceDbRow[]> {
  if (ids.length === 0) return [];
  return sql<OccurrenceDbRow[]>`
    select ao.id, ao.queue_id, q.organization_id, q.category, q.cover_image_url,
           q.is_paid, q.ticket_price, q.currency,
           q.translations, q.default_locale,
           q.organization_translations, q.organization_default_locale,
           ao.starts_at, ao.ends_at, ao.timezone,
           ao.capacity, ao.going_count, ao.registration_open_at, ao.registration_close_at,
           ao.cancelled_venue, ao.status, ao.created_at, ao.updated_at
    from attendance_occurrences ao
    join queues_with_content q on q.id = ao.queue_id
    where ao.id in ${sql(ids)} and q.mode = 'attendance'`;
}

export type CreateOccurrenceResult =
  | { ok: true; occurrence: AttendanceOccurrence }
  | {
      ok: false;
      code: 'not_found' | 'forbidden' | 'invalid' | 'duplicate';
      error: string;
    };

/** A validated schedule item, ready to insert. */
export type PreparedOccurrence = {
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  capacity: number | null;
  openAt: Date | null;
  closeAt: Date | null;
};

/** A year of weekly dates; a single submission beyond this is a client bug. */
const MAX_OCCURRENCES_PER_BATCH = 200;

/** Validate a schedule submission; all-or-none, first error wins. */
export function prepareOccurrences(
  items: OccurrenceScheduleInput[],
): { ok: true; items: PreparedOccurrence[] } | { ok: false; error: string } {
  if (items.length > MAX_OCCURRENCES_PER_BATCH) {
    return {
      ok: false,
      error: `At most ${MAX_OCCURRENCES_PER_BATCH} occurrences can be scheduled at once`,
    };
  }
  const prepared: PreparedOccurrence[] = [];
  for (const item of items) {
    // A JSON body can smuggle non-object entries; refuse them like bad dates.
    if (!item || typeof item !== 'object') {
      return { ok: false, error: 'Invalid occurrence dates' };
    }
    const startsAt = invalidDate(item.startsAt);
    const endsAt = invalidDate(item.endsAt);
    // `null` (and absence) both mean "no registration window": the column is
    // nullable, so an explicit null must clear it, not fail validation.
    const openAt = item.registrationOpenAt == null ? null : invalidDate(item.registrationOpenAt);
    const closeAt = item.registrationCloseAt == null ? null : invalidDate(item.registrationCloseAt);
    if (
      !startsAt ||
      !endsAt ||
      endsAt <= startsAt ||
      (item.registrationOpenAt != null && !openAt) ||
      (item.registrationCloseAt != null && !closeAt)
    ) {
      return { ok: false, error: 'Invalid occurrence dates' };
    }
    if (openAt && closeAt && closeAt <= openAt) {
      return { ok: false, error: 'Registration close must be after registration open' };
    }
    if (openAt && openAt > startsAt) {
      return { ok: false, error: 'Registration open must not be after the occurrence starts' };
    }
    if (closeAt && closeAt > startsAt) {
      return { ok: false, error: 'Registration close must not be after the occurrence starts' };
    }
    // Scheduling is forward-only: a date already in the past cannot be
    // registered for, so the API refuses it (the UI validates the same rule).
    if (startsAt.getTime() <= Date.now()) {
      return { ok: false, error: 'Occurrence must start in the future' };
    }
    if (
      item.capacity !== undefined &&
      item.capacity !== null &&
      (!Number.isInteger(item.capacity) || item.capacity <= 0)
    ) {
      return { ok: false, error: 'Capacity must be a positive integer' };
    }
    const timezone = item.timezone?.trim() || 'UTC';
    if (timezone.length > 100) return { ok: false, error: 'Timezone is too long' };
    prepared.push({
      startsAt,
      endsAt,
      timezone,
      capacity: item.capacity ?? null,
      openAt,
      closeAt,
    });
  }
  return { ok: true, items: prepared };
}

type OccurrenceQueueGuard =
  { ok: true } | { ok: false; code: 'not_found' | 'forbidden' | 'invalid'; error: string };

async function requireAttendanceQueueOwner(
  queueId: string,
  userId: string,
): Promise<OccurrenceQueueGuard> {
  const queues = await sql<{ owner_id: string; mode: string; is_paid: boolean }[]>`
    select owner_id, mode, is_paid from queues where id = ${queueId}`;
  const queue = queues[0];
  if (!queue) return { ok: false, code: 'not_found', error: 'Queue not found' };
  if (queue.owner_id !== userId) {
    return { ok: false, code: 'forbidden', error: 'Only the queue owner can create occurrences' };
  }
  if (queue.mode !== 'attendance') {
    return { ok: false, code: 'invalid', error: 'Queue is not an attendance queue' };
  }
  if (queue.is_paid) {
    return { ok: false, code: 'invalid', error: 'Paid attendance is not supported yet' };
  }
  return { ok: true };
}

/**
 * Insert schedule rows. A live occurrence already starting at the same instant
 * (unique index `attendance_occurrences_queue_start_active_uidx`) is skipped,
 * so re-submitting a date is idempotent instead of creating a duplicate date
 * or a second roster. Cancelled rows do not block re-scheduling.
 * Returns the ids actually inserted, in payload order.
 */
export async function insertOccurrences(
  db: postgres.ISql,
  queueId: string,
  items: PreparedOccurrence[],
): Promise<string[]> {
  if (items.length === 0) return [];
  const rows = items.map((item) => ({
    queue_id: queueId,
    starts_at: item.startsAt.toISOString(),
    ends_at: item.endsAt.toISOString(),
    timezone: item.timezone,
    capacity: item.capacity,
    registration_open_at: item.openAt?.toISOString() ?? null,
    registration_close_at: item.closeAt?.toISOString() ?? null,
    delivery_scope: config.jobScope,
  }));
  const inserted = await db<{ id: string }[]>`
    insert into attendance_occurrences ${db(rows, 'queue_id', 'starts_at', 'ends_at', 'timezone', 'capacity', 'registration_open_at', 'registration_close_at', 'delivery_scope')}
    on conflict (queue_id, starts_at) where status <> 'cancelled' do nothing
    returning id`;
  return inserted.map((row) => row.id);
}

/** Single-date creation (the API path kept for direct/scripted use). */
export async function createOccurrence(
  queueId: string,
  userId: string,
  input: CreateOccurrenceInput,
): Promise<CreateOccurrenceResult> {
  if (!isUuid(queueId) || !isUuid(userId))
    return { ok: false, code: 'not_found', error: 'Queue not found' };

  const prepared = prepareOccurrences([input]);
  if (!prepared.ok) return { ok: false, code: 'invalid', error: prepared.error };

  const guard = await requireAttendanceQueueOwner(queueId, userId);
  if (!guard.ok) return guard;

  const ids = await insertOccurrences(sql, queueId, prepared.items);
  const row = (await occurrenceRows(ids))[0];
  if (!row) {
    return { ok: false, code: 'duplicate', error: 'An occurrence already starts at this time' };
  }
  return { ok: true, occurrence: mapOccurrence(row) };
}

export type CreateOccurrencesResult =
  | { ok: true; occurrences: AttendanceOccurrence[]; skipped: number }
  | { ok: false; code: 'not_found' | 'forbidden' | 'invalid'; error: string };

/**
 * Batch schedule creation behind the multi-date picker and recurrence: one
 * atomic insert, identical dates skipped, rows returned in date order.
 */
export async function createOccurrences(
  queueId: string,
  userId: string,
  inputs: OccurrenceScheduleInput[],
  locale?: string | null,
): Promise<CreateOccurrencesResult> {
  if (!isUuid(queueId) || !isUuid(userId))
    return { ok: false, code: 'not_found', error: 'Queue not found' };
  if (inputs.length === 0) return { ok: true, occurrences: [], skipped: 0 };

  const prepared = prepareOccurrences(inputs);
  if (!prepared.ok) return { ok: false, code: 'invalid', error: prepared.error };

  const guard = await requireAttendanceQueueOwner(queueId, userId);
  if (!guard.ok) return guard;

  const inserted = await sql.begin((tx) => insertOccurrences(tx, queueId, prepared.items));
  const rows = (await occurrenceRows(inserted)).sort(
    (a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime(),
  );
  return {
    ok: true,
    occurrences: rows.map((row) => mapOccurrence(row, locale)),
    skipped: inputs.length - rows.length,
  };
}

export type ListOccurrencesResult =
  | { ok: true; occurrences: AttendanceOccurrence[] }
  | { ok: false; code: 'not_found' | 'forbidden'; error: string };

/**
 * The owner's full schedule: upcoming and past dates (history), cancelled
 * included. The public discovery feed only exposes live, listed events, so
 * this is how the manage screen pins what already happened.
 */
export async function listQueueOccurrences(
  queueId: string,
  userId: string,
  locale?: string | null,
): Promise<ListOccurrencesResult> {
  if (!isUuid(queueId) || !isUuid(userId))
    return { ok: false, code: 'not_found', error: 'Queue not found' };

  const [queue] = await sql<{ owner_id: string; mode: string }[]>`
    select owner_id, mode from queues where id = ${queueId}`;
  if (!queue) return { ok: false, code: 'not_found', error: 'Queue not found' };
  if (queue.owner_id !== userId) {
    return { ok: false, code: 'forbidden', error: 'Only the queue owner can view the schedule' };
  }
  if (queue.mode !== 'attendance') {
    return { ok: false, code: 'not_found', error: 'Queue not found' };
  }

  const rows = await sql<OccurrenceDbRow[]>`
    select ao.id, ao.queue_id, q.organization_id, q.category, q.cover_image_url,
           q.is_paid, q.ticket_price, q.currency,
           q.translations, q.default_locale,
           q.organization_translations, q.organization_default_locale,
           ao.starts_at, ao.ends_at, ao.timezone,
           ao.capacity, ao.going_count, ao.registration_open_at, ao.registration_close_at,
           ao.cancelled_venue, ao.status, ao.created_at, ao.updated_at
    from attendance_occurrences ao
    join queues_with_content q on q.id = ao.queue_id
    where ao.queue_id = ${queueId} and q.mode = 'attendance'
    order by ao.starts_at asc`;
  return { ok: true, occurrences: rows.map((row) => mapOccurrence(row, locale)) };
}

export type CancelOccurrenceResult =
  | { ok: true; occurrence: AttendanceOccurrence }
  | { ok: false; code: 'not_found' | 'forbidden' | 'invalid_state'; error: string };

/**
 * Call off one date. Registrations stay as history; the row is not deleted.
 * A date that already started is history too, and stays frozen.
 */
export async function cancelOccurrence(
  id: string,
  userId: string,
): Promise<CancelOccurrenceResult> {
  if (!isUuid(id) || !isUuid(userId))
    return { ok: false, code: 'not_found', error: 'Occurrence not found' };

  const rows = await sql<
    {
      queue_id: string;
      starts_at: DateValue;
      status: string;
      owner_id: string;
    }[]
  >`
    select ao.queue_id, ao.starts_at, ao.status, q.owner_id
    from attendance_occurrences ao
    join queues q on q.id = ao.queue_id
    where ao.id = ${id}`;
  const row = rows[0];
  if (!row) return { ok: false, code: 'not_found', error: 'Occurrence not found' };
  if (row.owner_id !== userId) {
    return { ok: false, code: 'forbidden', error: 'Only the queue owner can cancel occurrences' };
  }
  if (row.status === 'cancelled') {
    return { ok: false, code: 'invalid_state', error: 'Occurrence is already cancelled' };
  }
  if (new Date(row.starts_at).getTime() <= Date.now()) {
    return { ok: false, code: 'invalid_state', error: 'Past occurrences cannot be cancelled' };
  }

  const cancelled = await sql`update attendance_occurrences set status = 'cancelled'
    where id = ${id} and status <> 'cancelled' returning id`;
  if (!cancelled[0]) {
    return { ok: false, code: 'invalid_state', error: 'Occurrence is already cancelled' };
  }
  const full = (await occurrenceRows([id]))[0];
  if (!full) return { ok: false, code: 'not_found', error: 'Occurrence not found' };
  // The database trigger commits the fan-out with the cancellation. Delivery
  // runs in the background, including guests, and survives a process restart.
  return { ok: true, occurrence: mapOccurrence(full) };
}

export type UpdateOccurrenceResult =
  | { ok: true; occurrence: AttendanceOccurrence }
  | {
      ok: false;
      code: 'not_found' | 'forbidden' | 'invalid' | 'invalid_state' | 'duplicate';
      error: string;
    };

/**
 * Change one date: a partial patch is merged with the stored schedule and then
 * validated as a whole (so `{ startsAt }` alone is checked against the existing
 * end time). An already-started or cancelled date is history and stays frozen
 * (the schedule is forward-only, like creation).
 */
export async function updateOccurrence(
  id: string,
  userId: string,
  input: OccurrenceScheduleInput,
): Promise<UpdateOccurrenceResult> {
  if (!isUuid(id) || !isUuid(userId))
    return { ok: false, code: 'not_found', error: 'Occurrence not found' };

  const rows = await sql<
    {
      starts_at: DateValue;
      ends_at: DateValue;
      timezone: string;
      capacity: number | string | null;
      registration_open_at: DateValue | null;
      registration_close_at: DateValue | null;
      status: string;
      owner_id: string;
    }[]
  >`
    select ao.starts_at, ao.ends_at, ao.timezone, ao.capacity,
           ao.registration_open_at, ao.registration_close_at, ao.status, q.owner_id
    from attendance_occurrences ao
    join queues q on q.id = ao.queue_id
    where ao.id = ${id}`;
  const row = rows[0];
  if (!row) return { ok: false, code: 'not_found', error: 'Occurrence not found' };
  if (row.owner_id !== userId) {
    return { ok: false, code: 'forbidden', error: 'Only the queue owner can edit occurrences' };
  }
  if (row.status === 'cancelled') {
    return { ok: false, code: 'invalid_state', error: 'Cancelled occurrences cannot be edited' };
  }
  if (new Date(row.starts_at).getTime() <= Date.now()) {
    return { ok: false, code: 'invalid_state', error: 'Past occurrences cannot be edited' };
  }

  const merged: OccurrenceScheduleInput = {
    startsAt: input.startsAt ?? new Date(row.starts_at).toISOString(),
    endsAt: input.endsAt ?? new Date(row.ends_at).toISOString(),
    timezone: input.timezone ?? row.timezone,
    capacity:
      input.capacity !== undefined
        ? input.capacity
        : row.capacity === null
          ? null
          : Number(row.capacity),
    registrationOpenAt:
      input.registrationOpenAt !== undefined
        ? input.registrationOpenAt
        : toIso(row.registration_open_at),
    registrationCloseAt:
      input.registrationCloseAt !== undefined
        ? input.registrationCloseAt
        : toIso(row.registration_close_at),
  };
  const prepared = prepareOccurrences([merged]);
  if (!prepared.ok) return { ok: false, code: 'invalid', error: prepared.error };
  const item = prepared.items[0];

  try {
    await sql`
      update attendance_occurrences set
        starts_at = ${item.startsAt.toISOString()},
        ends_at = ${item.endsAt.toISOString()},
        timezone = ${item.timezone},
        capacity = ${item.capacity},
        registration_open_at = ${item.openAt?.toISOString() ?? null},
        registration_close_at = ${item.closeAt?.toISOString() ?? null}
      where id = ${id}`;
  } catch (error) {
    if (isUniqueViolation(error)) {
      return {
        ok: false,
        code: 'duplicate',
        error: 'An occurrence already starts at this time',
      };
    }
    throw error;
  }

  const full = (await occurrenceRows([id]))[0];
  if (!full) return { ok: false, code: 'not_found', error: 'Occurrence not found' };
  return { ok: true, occurrence: mapOccurrence(full) };
}

export async function getPublicOccurrence(
  id: string,
  locale?: string | null,
): Promise<AttendanceOccurrence | null> {
  if (!isUuid(id)) return null;
  const rows = await occurrenceRows([id]);
  return rows[0] ? mapOccurrence(rows[0], locale) : null;
}

export async function getNextOccurrenceForQueue(
  queueId: string,
  locale?: string | null,
): Promise<AttendanceOccurrence | null> {
  if (!isUuid(queueId)) return null;
  const rows = await sql<OccurrenceDbRow[]>`
    select ao.id, ao.queue_id, q.organization_id, q.category, q.cover_image_url,
           q.is_paid, q.ticket_price, q.currency,
           q.translations, q.default_locale,
           q.organization_translations, q.organization_default_locale,
           ao.starts_at, ao.ends_at, ao.timezone,
           ao.capacity, ao.going_count, ao.registration_open_at, ao.registration_close_at,
           ao.cancelled_venue, ao.status, ao.created_at, ao.updated_at
    from attendance_occurrences ao
    join queues_with_content q on q.id = ao.queue_id
    where ao.queue_id = ${queueId}
      and q.mode = 'attendance'
      and ao.status = 'active'
      and ao.ends_at > now()
    order by ao.starts_at asc
    limit 1`;
  return rows[0] ? mapOccurrence(rows[0], locale) : null;
}

/**
 * A queue's full date list for its public attendance page: upcoming first
 * (soonest first), then history (newest first). Cancelled dates stay as
 * history. The caller splits on `status`/`endsAt`; no account is involved
 * (guests can RSVP from an event page).
 */
export async function listPublicQueueOccurrences(
  queueId: string,
  locale?: string | null,
): Promise<AttendanceOccurrence[]> {
  if (!isUuid(queueId)) return [];
  const rows = await sql<OccurrenceDbRow[]>`
    select ao.id, ao.queue_id, q.organization_id, q.category, q.cover_image_url,
           q.is_paid, q.ticket_price, q.currency,
           q.translations, q.default_locale,
           q.organization_translations, q.organization_default_locale,
           ao.starts_at, ao.ends_at, ao.timezone,
           ao.capacity, ao.going_count, ao.registration_open_at, ao.registration_close_at,
           ao.cancelled_venue, ao.status, ao.created_at, ao.updated_at
    from attendance_occurrences ao
    join queues_with_content q on q.id = ao.queue_id
    where ao.queue_id = ${queueId} and q.mode = 'attendance'
    order by ao.starts_at asc`;
  return rows.map((row) => mapOccurrence(row, locale));
}

export type DiscoveryOccurrence = {
  id: string;
  queueId: string | null;
  editorialId?: string;
  dateOnly?: boolean;
  queueName: string;
  description: string | null;
  category: string;
  organizationName: string;
  address: string | null;
  city: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  coverImageUrl: string | null;
  startsAt: string;
  endsAt: string;
  timezone: string;
  capacity: number | null;
  goingCount: number;
};

export type OccurrenceFeedFilters = {
  /** Opt in only when the client understands editorial links and hidden attendance controls. */
  includeEditorial?: boolean;
  period?: 'upcoming' | 'past';
  offset?: number;
  category?: string;
  city?: string;
  /** ISO country code; scopes public discovery without changing visibility. */
  country?: string;
  from?: string;
  to?: string;
  limit?: number;
  /** 'soon' (default) by start time; 'popular' by registration count. */
  sort?: 'soon' | 'popular';
  /** Requested content locale; falls back to each queue's source row. */
  locale?: string | null;
};

type DiscoveryOccurrenceDbRow = OccurrenceTranslationColumns & {
  id: string;
  featured: boolean;
  queue_id: string;
  category: string;
  latitude: number | null;
  longitude: number | null;
  cover_image_url: string | null;
  starts_at: DateValue;
  ends_at: DateValue;
  timezone: string;
  capacity: number | string | null;
  going_count: number | string;
};

function mapDiscoveryOccurrence(
  row: DiscoveryOccurrenceDbRow,
  locale?: string | null,
): DiscoveryOccurrence {
  const text = localizedOccurrenceText(row, locale);
  return {
    id: row.id,
    queueId: row.queue_id,
    queueName: text.queueName,
    description: text.description,
    category: row.category,
    organizationName: text.organizationName,
    address: text.address,
    city: text.city,
    country: text.country,
    latitude: row.latitude,
    longitude: row.longitude,
    coverImageUrl: normalizeStorageUrl(row.cover_image_url),
    startsAt: new Date(row.starts_at).toISOString(),
    endsAt: new Date(row.ends_at).toISOString(),
    timezone: row.timezone,
    capacity: row.capacity === null ? null : Number(row.capacity),
    goingCount: Number(row.going_count),
  };
}

/**
 * Public discovery feed: upcoming occurrences (or the explicit past archive) of listed, active queues that
 * belong to confirmed organizations. The featured ordering term is a
 * placeholder for future paid/premium placement (nothing writes
 * queues.featured_until yet — see DISCOVERY_PLAN.md section 10).
 */
export async function listOccurrences(
  filters: OccurrenceFeedFilters,
): Promise<DiscoveryOccurrence[]> {
  const categoryClause = filters.category ? sql`and q.category = ${filters.category}` : sql``;
  const cityClause = filters.city ? sql`and q.city = ${filters.city}` : sql``;
  const countryClause = filters.country
    ? sql`and upper(q.country_code) = ${filters.country.toUpperCase()}`
    : sql``;
  const fromDate = filters.from ? new Date(filters.from) : null;
  const toDate = filters.to ? new Date(filters.to) : null;
  const fromClause =
    fromDate && Number.isFinite(fromDate.getTime())
      ? sql`and ao.starts_at >= ${fromDate.toISOString()}`
      : sql``;
  const toClause =
    toDate && Number.isFinite(toDate.getTime())
      ? sql`and ao.starts_at < ${toDate.toISOString()}`
      : sql``;
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 100);
  const offset = Math.max(filters.offset ?? 0, 0);
  const periodClause =
    filters.period === 'past' ? sql`and ao.ends_at < now()` : sql`and ao.ends_at >= now()`;
  const orderClause =
    filters.period === 'past'
      ? sql`order by ao.starts_at desc, ao.id desc`
      : filters.sort === 'popular'
        ? sql`order by going_count desc, ao.starts_at asc, ao.id asc`
        : sql`order by (q.featured_until is not null and q.featured_until > now()) desc,
                ao.starts_at asc, ao.id asc`;

  const rows = await sql<DiscoveryOccurrenceDbRow[]>`
    select ao.id, ao.queue_id, q.category, q.latitude, q.longitude, q.cover_image_url,
           coalesce(q.featured_until > now(),false) as featured,
           q.translations, q.default_locale,
           q.organization_translations, q.organization_default_locale,
           ao.starts_at, ao.ends_at, ao.timezone, ao.capacity, ao.going_count
    from attendance_occurrences ao
    join queues_with_content q on q.id = ao.queue_id
    where ao.status = 'active'
      and q.mode = 'attendance'
      and q.status = 'active'
      and q.visibility = 'listed'
      and q.organization_status = 'confirmed'
      ${periodClause}
      ${categoryClause}
      ${cityClause}
      ${countryClause}
      ${fromClause}
      ${toClause}
    ${orderClause}
    limit ${filters.includeEditorial ? limit + offset : limit} offset ${filters.includeEditorial ? 0 : offset}`;
  if (!filters.includeEditorial)
    return rows.map((row) => mapDiscoveryOccurrence(row, filters.locale));
  const editorialCategories = Object.keys(EDITORIAL_DISCOVERY_CATEGORIES).filter(
    (category) => editorialDiscoveryCategory(category) === filters.category,
  );
  const editorial = await sql<EditorialEvent[]>`
    with e as (
      select id,country_code,facts,category,topic,translations,status,published_at,updated_at,
        (facts->>'start')::timestamptz as starts_at,
        case when length(coalesce(facts->>'end',facts->>'start'))=10
          then ((coalesce(facts->>'end',facts->>'start')::date+1)::timestamp at time zone 'UTC')
          else coalesce(facts->>'end',facts->>'start')::timestamptz end as ends_at
      from editorial_events where status='published' and merged_into is null
    ) select * from e where true
      ${filters.period === 'past' ? sql`and ends_at < now()` : sql`and ends_at >= now()`}
      ${filters.category ? sql`and category=any(${editorialCategories})` : sql``}
      ${filters.city ? sql`and facts->>'city'=${filters.city}` : sql``}
      ${filters.country ? sql`and upper(country_code)=${filters.country.toUpperCase()}` : sql``}
      ${fromDate && Number.isFinite(fromDate.getTime()) ? sql`and starts_at>=${fromDate.toISOString()}` : sql``}
      ${toDate && Number.isFinite(toDate.getTime()) ? sql`and starts_at<${toDate.toISOString()}` : sql``}
      order by starts_at ${filters.period === 'past' ? sql`desc` : sql`asc`},id ${filters.period === 'past' ? sql`desc` : sql`asc`}
      limit ${limit + offset}`;
  // Merge before pagination, so neither event source can fill a page ahead of the other.
  return orderDiscoveryOccurrences(
    [
      ...rows.map((row) => ({
        ...mapDiscoveryOccurrence(row, filters.locale),
        featured: row.featured,
      })),
      ...editorial.map((event) => editorialDiscoveryOccurrence(event, filters.locale ?? 'en')),
    ],
    filters.period,
    filters.sort,
  ).slice(offset, offset + limit);
}

export type MyAttendanceRegistration = {
  id: string;
  occurrenceId: string;
  rsvpStatus: RsvpStatus;
  attendanceStatus: AttendanceStatus;
  occurrence: {
    id: string;
    queueId: string;
    queueName: string;
    queueCategory: string;
    organizationName: string;
    coverImageUrl: string | null;
    city: string | null;
    address: string | null;
    startsAt: string;
    endsAt: string;
  };
};

type MyRegistrationDbRow = OccurrenceTranslationColumns & {
  id: string;
  occurrence_id: string;
  rsvp_status: RsvpStatus;
  attendance_status: AttendanceStatus;
  starts_at: DateValue;
  ends_at: DateValue;
  queue_id: string;
  category: string;
  cover_image_url: string | null;
};

export async function listMyRegistrations(
  userId: string,
  locale?: string | null,
): Promise<MyAttendanceRegistration[]> {
  if (!isUuid(userId)) return [];
  const rows = await sql<MyRegistrationDbRow[]>`
    select r.id, r.occurrence_id, r.rsvp_status, r.attendance_status,
           ao.starts_at, ao.ends_at, ao.queue_id, q.category,
           q.cover_image_url,
           q.translations, q.default_locale,
           q.organization_translations, q.organization_default_locale
    from attendance_registrations r
    join attendance_occurrences ao on ao.id = r.occurrence_id
    join queues_with_content q on q.id = ao.queue_id
    where r.user_id = ${userId}
    order by ao.starts_at asc
    limit 200`;
  return rows.map((row) => {
    const text = localizedOccurrenceText(row, locale);
    return {
      id: row.id,
      occurrenceId: row.occurrence_id,
      rsvpStatus: row.rsvp_status,
      attendanceStatus: row.attendance_status,
      occurrence: {
        id: row.occurrence_id,
        queueId: row.queue_id,
        queueName: text.queueName,
        queueCategory: row.category,
        organizationName: text.organizationName,
        coverImageUrl: normalizeStorageUrl(row.cover_image_url),
        city: text.city,
        address: text.address,
        startsAt: new Date(row.starts_at).toISOString(),
        endsAt: new Date(row.ends_at).toISOString(),
      },
    };
  });
}

export type OccurrenceForUser = {
  occurrence: AttendanceOccurrence;
  registration: AttendanceRegistration | null;
};

export async function getOccurrenceForUser(
  id: string,
  userId: string,
  locale?: string | null,
): Promise<OccurrenceForUser | null> {
  if (!isUuid(id) || !isUuid(userId)) return null;
  const occurrence = await getPublicOccurrence(id, locale);
  if (!occurrence) return null;
  const rows = await sql<RegistrationDbRow[]>`
    select id, occurrence_id, user_id, guest_name, guest_email, guest_phone,
           rsvp_status, attendance_status, qr_secret_hash, manage_token_hash,
           recovery_code_hash, checked_in_at, checked_out_at, created_at, updated_at
    from attendance_registrations
    where occurrence_id = ${id} and user_id = ${userId}
      and rsvp_status in ('going', 'maybe', 'waitlisted')
    order by created_at desc limit 1`;
  return { occurrence, registration: rows[0] ? mapRegistration(rows[0]) : null };
}

export async function getRegistrationForOccurrence(
  occurrenceId: string,
  userId: string,
  locale?: string | null,
): Promise<RegistrationAccessResult | null> {
  if (!isUuid(occurrenceId) || !isUuid(userId)) return null;
  const rows = await sql<{ id: string }[]>`
    select id
    from attendance_registrations
    where occurrence_id = ${occurrenceId}
      and user_id = ${userId}
      and rsvp_status in ('going', 'maybe', 'waitlisted')
    order by created_at desc
    limit 1`;
  return rows[0] ? getRegistration(rows[0].id, userId, undefined, locale) : null;
}

export type RegistrationAccessResult =
  | {
      ok: true;
      occurrence: AttendanceOccurrence;
      registration: AttendanceRegistration;
      qrData?: string;
      recoveryCode?: string;
    }
  | { ok: false; code: 'not_found' | 'forbidden'; error: string };

export async function getRegistration(
  registrationId: string,
  userId: string | null,
  manageToken?: string,
  locale?: string | null,
): Promise<RegistrationAccessResult> {
  if (!isUuid(registrationId))
    return { ok: false, code: 'not_found', error: 'Registration not found' };
  const rows = await sql<RegistrationWithOccurrenceDbRow[]>`
    select r.id, r.occurrence_id, r.user_id, r.guest_name, r.guest_email, r.guest_phone,
           r.rsvp_status, r.attendance_status, r.qr_secret_hash, r.manage_token_hash,
           r.recovery_code_hash, r.qr_secret_encrypted, r.recovery_code_encrypted,
           r.checked_in_at, r.checked_out_at, r.created_at, r.updated_at,
           ao.queue_id, q.category, q.cover_image_url, q.organization_id,
           q.translations, q.default_locale,
           q.organization_translations, q.organization_default_locale,
           ao.starts_at, ao.ends_at, ao.timezone,
           ao.capacity, ao.going_count, ao.registration_open_at, ao.registration_close_at,
           ao.status, ao.created_at as occurrence_created_at, ao.updated_at as occurrence_updated_at
    from attendance_registrations r
    join attendance_occurrences ao on ao.id = r.occurrence_id
    join queues_with_content q on q.id = ao.queue_id
    where r.id = ${registrationId} and q.mode = 'attendance'`;
  const row = rows[0];
  if (!row) return { ok: false, code: 'not_found', error: 'Registration not found' };
  const authorized =
    (userId !== null && row.user_id === userId) ||
    (!!manageToken && sameSecret(row.manage_token_hash, manageToken));
  if (!authorized)
    return { ok: false, code: 'forbidden', error: 'Not allowed to view this registration' };

  const text = localizedOccurrenceText(row, locale);
  const occurrence: AttendanceOccurrence = {
    id: row.occurrence_id,
    queueId: row.queue_id,
    queueName: text.queueName,
    description: text.description,
    category: row.category,
    coverImageUrl: normalizeStorageUrl(row.cover_image_url),
    address: text.address,
    city: text.city,
    country: text.country,
    organizationId: row.organization_id,
    organizationName: text.organizationName,
    startsAt: new Date(row.starts_at).toISOString(),
    endsAt: new Date(row.ends_at).toISOString(),
    timezone: row.timezone,
    capacity: row.capacity === null ? null : Number(row.capacity),
    goingCount: Number(row.going_count ?? 0),
    registrationOpenAt: toIso(row.registration_open_at),
    registrationCloseAt: toIso(row.registration_close_at),
    status: row.status,
    createdAt: new Date(row.occurrence_created_at).toISOString(),
    updatedAt: new Date(row.occurrence_updated_at).toISOString(),
  };
  const qrSecret = decryptSecret(row.qr_secret_encrypted);
  const recoveryCode = decryptSecret(row.recovery_code_encrypted);
  return {
    ok: true,
    occurrence,
    registration: mapRegistration(row),
    qrData: qrSecret ? `${APP_SCHEME}://attendance/${row.occurrence_id}/${qrSecret}` : undefined,
    recoveryCode: recoveryCode ?? undefined,
  };
}

export type RsvpResult =
  | { ok: true; occurrence: AttendanceOccurrence; payload: AttendanceRegistrationPayload }
  | {
      ok: false;
      code: 'not_found' | 'invalid' | 'registration_not_open' | 'registration_closed' | 'conflict';
      error: string;
    };

export async function rsvp(
  occurrenceId: string,
  input: RsvpInput,
  options: { allowAfterStart?: boolean } = {},
): Promise<RsvpResult> {
  if (!isUuid(occurrenceId)) return { ok: false, code: 'not_found', error: 'Occurrence not found' };
  if (input.userId !== null && !isUuid(input.userId))
    return { ok: false, code: 'invalid', error: 'Invalid user id' };
  const requested = input.rsvpStatus ?? 'going';
  if (!['going', 'maybe', 'declined'].includes(requested)) {
    return { ok: false, code: 'invalid', error: 'Invalid registration status' };
  }

  const guestName = input.userId
    ? null
    : normalizedText([input.firstName, input.lastName].filter(Boolean).join(' '), 200);
  const guestEmail = input.userId ? null : normalizedEmail(input.email);
  const guestPhone = input.userId ? null : normalizedText(input.phone, 50);
  if (!input.userId && !guestName)
    return { ok: false, code: 'invalid', error: 'Guest name is required' };
  if (!input.userId && !guestEmail)
    return { ok: false, code: 'invalid', error: 'Guest email is required' };

  const qrSecret = randomSecret();
  const manageToken = randomSecret(24);
  const recoveryCode = randomRecoveryCode();
  const qrSecretEncrypted = encryptSecret(qrSecret);
  const recoveryCodeEncrypted = encryptSecret(recoveryCode);

  try {
    return await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${occurrenceId}, 0))`;
      const occurrenceRowsInTx = await tx<OccurrenceDbRow[]>`
        select ao.id, ao.queue_id, q.organization_id,
               q.translations, q.default_locale,
               q.organization_translations, q.organization_default_locale,
               ao.starts_at, ao.ends_at, ao.timezone,
               ao.capacity, ao.going_count, ao.registration_open_at, ao.registration_close_at,
               ao.cancelled_venue, ao.status, ao.created_at, ao.updated_at
        from attendance_occurrences ao
        join queues_with_content q on q.id = ao.queue_id
        where ao.id = ${occurrenceId} and q.mode = 'attendance'
        for update of ao`;
      const occurrenceRow = occurrenceRowsInTx[0];
      if (!occurrenceRow) return { ok: false, code: 'not_found', error: 'Occurrence not found' };
      const occurrence = mapOccurrence(occurrenceRow);
      const now = new Date();
      if (occurrence.status === 'cancelled')
        return { ok: false, code: 'registration_closed', error: 'Occurrence is cancelled' };
      if (occurrence.status !== 'active' || now >= new Date(occurrence.endsAt)) {
        return { ok: false, code: 'registration_closed', error: 'Registration is closed' };
      }
      if (!options.allowAfterStart && now >= new Date(occurrence.startsAt)) {
        return { ok: false, code: 'registration_closed', error: 'Registration is closed' };
      }
      if (
        !options.allowAfterStart &&
        occurrence.registrationOpenAt &&
        now < new Date(occurrence.registrationOpenAt)
      ) {
        return { ok: false, code: 'registration_not_open', error: 'Registration is not open' };
      }
      if (
        !options.allowAfterStart &&
        occurrence.registrationCloseAt &&
        now >= new Date(occurrence.registrationCloseAt)
      ) {
        return { ok: false, code: 'registration_closed', error: 'Registration is closed' };
      }

      const existingRows = input.userId
        ? await tx<RegistrationDbRow[]>`
            select id, occurrence_id, user_id, guest_name, guest_email, guest_phone,
                   rsvp_status, attendance_status, qr_secret_hash, manage_token_hash,
                   recovery_code_hash, checked_in_at, checked_out_at, created_at, updated_at
            from attendance_registrations
            where occurrence_id = ${occurrenceId} and user_id = ${input.userId}
              and rsvp_status in ('going', 'maybe', 'waitlisted')
            order by created_at desc limit 1 for update`
        : guestEmail
          ? await tx<RegistrationDbRow[]>`
              select id, occurrence_id, user_id, guest_name, guest_email, guest_phone,
                     rsvp_status, attendance_status, qr_secret_hash, manage_token_hash,
                     recovery_code_hash, checked_in_at, checked_out_at, created_at, updated_at
              from attendance_registrations
              where occurrence_id = ${occurrenceId} and user_id is null
                and lower(btrim(guest_email)) = ${guestEmail}
                and rsvp_status in ('going', 'maybe', 'waitlisted')
              order by created_at desc limit 1 for update`
          : [];
      const existing = existingRows[0] ?? null;

      // An email address is not proof of guest identity. Repeating a public RSVP
      // must not rotate and disclose another guest's QR/manage credentials.
      // Existing guests use the capability-protected recovery/cancel flow.
      if (existing && !input.userId) {
        return { ok: false, code: 'conflict', error: 'Registration already exists' };
      }

      let actualStatus: RsvpStatus = requested;
      if (requested === 'going' && occurrence.capacity !== null) {
        const countRows = await tx<{ count: number | string }[]>`
          select count(*)::int as count from attendance_registrations
          where occurrence_id = ${occurrenceId} and rsvp_status = 'going'
            and (${existing?.id ?? null}::uuid is null or id <> ${existing?.id ?? null})`;
        if (Number(countRows[0]?.count ?? 0) >= occurrence.capacity) actualStatus = 'waitlisted';
      }

      const values = [
        occurrenceId,
        input.userId,
        guestName,
        guestEmail,
        guestPhone,
        actualStatus,
        hashSecret(qrSecret),
        hashSecret(manageToken),
        hashSecret(recoveryCode),
        qrSecretEncrypted,
        recoveryCodeEncrypted,
      ] as const;
      const saved = existing
        ? await tx<RegistrationDbRow[]>`
            update attendance_registrations set
              guest_name = ${values[2]}, guest_email = ${values[3]}, guest_phone = ${values[4]},
              rsvp_status = ${values[5]}, attendance_status = case when ${values[5]} in ('going', 'maybe')
                then 'not_checked_in' else attendance_status end,
               qr_secret_hash = ${values[6]}, manage_token_hash = ${values[7]}, recovery_code_hash = ${values[8]},
               qr_secret_encrypted = ${values[9]}, recovery_code_encrypted = ${values[10]}
              , guest_locale = ${normalizeEmailLocale(input.locale)},
                manage_token_encrypted = ${encryptSecret(manageToken)}
            where id = ${existing.id}
            returning id, occurrence_id, user_id, guest_name, guest_email, guest_phone,
              rsvp_status, attendance_status, qr_secret_hash, manage_token_hash,
              recovery_code_hash, checked_in_at, checked_out_at, created_at, updated_at`
        : await tx<RegistrationDbRow[]>`
            insert into attendance_registrations (
              occurrence_id, user_id, guest_name, guest_email, guest_phone, rsvp_status,
               qr_secret_hash, manage_token_hash, recovery_code_hash,
               qr_secret_encrypted, recovery_code_encrypted, guest_locale, manage_token_encrypted
             ) values (${values[0]}, ${values[1]}, ${values[2]}, ${values[3]}, ${values[4]}, ${values[5]},
               ${values[6]}, ${values[7]}, ${values[8]}, ${values[9]}, ${values[10]},
               ${normalizeEmailLocale(input.locale)}, ${encryptSecret(manageToken)})
            returning id, occurrence_id, user_id, guest_name, guest_email, guest_phone,
              rsvp_status, attendance_status, qr_secret_hash, manage_token_hash,
              recovery_code_hash, checked_in_at, checked_out_at, created_at, updated_at`;
      const registration = saved[0];
      if (!registration) return { ok: false, code: 'invalid', error: 'Registration failed' };
      return {
        ok: true,
        occurrence,
        payload: {
          registration: mapRegistration(registration),
          qrData: `${APP_SCHEME}://attendance/${occurrenceId}/${qrSecret}`,
          recoveryCode,
          ...(input.userId ? {} : { manageToken }),
        },
      };
    });
  } catch (error) {
    if (isUniqueViolation(error))
      return { ok: false, code: 'conflict', error: 'Registration already exists' };
    throw error;
  }
}

export type CancelResult =
  | { ok: true; registration: AttendanceRegistration; promoted: AttendanceRegistration | null }
  | { ok: false; code: 'not_found' | 'forbidden' | 'conflict'; error: string };

async function promoteWaitlisted(
  tx: TransactionSql,
  occurrenceId: string,
  capacity: number | null,
): Promise<AttendanceRegistration | null> {
  if (capacity === null) return null;
  const countRows = await tx<{ count: number | string }[]>`
    select count(*)::int as count from attendance_registrations
    where occurrence_id = ${occurrenceId} and rsvp_status = 'going'`;
  if (Number(countRows[0]?.count ?? 0) >= capacity) return null;
  const rows = await tx<RegistrationDbRow[]>`
    select id, occurrence_id, user_id, guest_name, guest_email, guest_phone,
           rsvp_status, attendance_status, qr_secret_hash, manage_token_hash,
           recovery_code_hash, checked_in_at, checked_out_at, created_at, updated_at
    from attendance_registrations
    where occurrence_id = ${occurrenceId} and rsvp_status = 'waitlisted'
    order by created_at asc, id asc limit 1 for update`;
  if (!rows[0]) return null;
  const updated = await tx<RegistrationDbRow[]>`
    update attendance_registrations set rsvp_status = 'going'
    where id = ${rows[0].id}
    returning id, occurrence_id, user_id, guest_name, guest_email, guest_phone,
      rsvp_status, attendance_status, qr_secret_hash, manage_token_hash,
      recovery_code_hash, checked_in_at, checked_out_at, created_at, updated_at`;
  return updated[0] ? mapRegistration(updated[0]) : null;
}

export async function cancelRegistration(
  registrationId: string,
  userId: string | null,
  manageToken?: string,
): Promise<CancelResult> {
  if (!isUuid(registrationId))
    return { ok: false, code: 'not_found', error: 'Registration not found' };
  const initial = await sql<{ occurrence_id: string; queue_id: string }[]>`
    select r.occurrence_id, ao.queue_id
    from attendance_registrations r
    join attendance_occurrences ao on ao.id = r.occurrence_id
    where r.id = ${registrationId}`;
  if (!initial[0]) return { ok: false, code: 'not_found', error: 'Registration not found' };
  const staff = userId ? await getStaffRole(initial[0].queue_id, userId) : null;

  try {
    return await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${initial[0].occurrence_id}, 0))`;
      const rows = await tx<(RegistrationDbRow & { capacity: number | string | null })[]>`
        select r.id, r.occurrence_id, r.user_id, r.guest_name, r.guest_email, r.guest_phone,
               r.rsvp_status, r.attendance_status, r.qr_secret_hash, r.manage_token_hash,
               r.recovery_code_hash, r.checked_in_at, r.checked_out_at, r.created_at, r.updated_at,
               ao.capacity
        from attendance_registrations r
        join attendance_occurrences ao on ao.id = r.occurrence_id
        where r.id = ${registrationId}
        for update of r`;
      const row = rows[0];
      if (!row) return { ok: false, code: 'not_found', error: 'Registration not found' };
      const authorized =
        (userId !== null && row.user_id === userId) ||
        (!!manageToken && sameSecret(row.manage_token_hash, manageToken)) ||
        staff !== null;
      if (!authorized)
        return { ok: false, code: 'forbidden', error: 'Not allowed to cancel this registration' };
      if (row.rsvp_status === 'cancelled')
        return { ok: true, registration: mapRegistration(row), promoted: null };

      const cancelled = await tx<RegistrationDbRow[]>`
        update attendance_registrations set rsvp_status = 'cancelled'
        where id = ${registrationId}
        returning id, occurrence_id, user_id, guest_name, guest_email, guest_phone,
          rsvp_status, attendance_status, qr_secret_hash, manage_token_hash,
          recovery_code_hash, checked_in_at, checked_out_at, created_at, updated_at`;
      const promoted = await promoteWaitlisted(
        tx,
        initial[0].occurrence_id,
        row.capacity === null ? null : Number(row.capacity),
      );
      return cancelled[0]
        ? { ok: true, registration: mapRegistration(cancelled[0]), promoted }
        : { ok: false, code: 'conflict', error: 'Registration could not be cancelled' };
    });
  } catch (error) {
    if (isUniqueViolation(error))
      return { ok: false, code: 'conflict', error: 'Registration update conflicted' };
    throw error;
  }
}

export type RosterEntry = AttendanceRegistration & {
  firstName: string | null;
  lastName: string | null;
};

export type RosterResult =
  | {
      ok: true;
      occurrence: AttendanceOccurrence;
      registrations: RosterEntry[];
      counts: Record<RsvpStatus | 'checkedIn', number>;
    }
  | { ok: false; code: 'not_found' | 'forbidden'; error: string };

export async function getRoster(occurrenceId: string, userId: string): Promise<RosterResult> {
  if (!isUuid(occurrenceId)) return { ok: false, code: 'not_found', error: 'Occurrence not found' };
  const occurrence = await getPublicOccurrence(occurrenceId);
  if (!occurrence) return { ok: false, code: 'not_found', error: 'Occurrence not found' };
  if (!(await getStaffRole(occurrence.queueId, userId)))
    return { ok: false, code: 'forbidden', error: 'Only queue staff can view the roster' };
  const rows = await sql<RosterDbRow[]>`
    select r.id, r.occurrence_id, r.user_id, r.guest_name, r.guest_email, r.guest_phone,
           r.rsvp_status, r.attendance_status, r.qr_secret_hash, r.manage_token_hash,
           r.recovery_code_hash, r.checked_in_at, r.checked_out_at, r.created_at, r.updated_at,
           p.first_name, p.last_name
    from attendance_registrations r
    left join profiles p on p.id = r.user_id
    where r.occurrence_id = ${occurrenceId}
    order by r.created_at asc`;
  const registrations = rows.map((row) => ({
    ...mapRegistration(row),
    firstName: row.first_name,
    lastName: row.last_name,
  }));
  const counts: Record<RsvpStatus | 'checkedIn', number> = {
    going: 0,
    maybe: 0,
    declined: 0,
    waitlisted: 0,
    cancelled: 0,
    checkedIn: 0,
  };
  for (const registration of registrations) {
    counts[registration.rsvpStatus] += 1;
    if (registration.attendanceStatus === 'checked_in') counts.checkedIn += 1;
  }
  return { ok: true, occurrence, registrations, counts };
}

export type CheckInInput = {
  qrSecret?: string;
  recoveryCode?: string;
  registrationId?: string;
  operationId?: string;
};

export async function checkIn(
  occurrenceId: string,
  actorId: string,
  input: CheckInInput,
): Promise<OperationResult> {
  if (!isUuid(occurrenceId)) return { ok: false, code: 'not_found', error: 'Occurrence not found' };
  const occurrence = await getPublicOccurrence(occurrenceId);
  if (!occurrence) return { ok: false, code: 'not_found', error: 'Occurrence not found' };
  if (occurrence.status === 'cancelled') {
    return { ok: false, code: 'invalid_state', error: 'Occurrence is cancelled' };
  }
  if (!(await getStaffRole(occurrence.queueId, actorId)))
    return { ok: false, code: 'forbidden', error: 'Only queue staff can check in attendees' };
  if (input.registrationId && !isUuid(input.registrationId))
    return { ok: false, code: 'invalid', error: 'Invalid registration id' };
  if (!input.registrationId && !input.qrSecret && !input.recoveryCode)
    return {
      ok: false,
      code: 'invalid',
      error: 'A QR secret, recovery code, or registration id is required',
    };
  const opId = input.operationId?.trim() || operationId();
  if (opId.length > 128) return { ok: false, code: 'invalid', error: 'Operation id is too long' };

  return sql
    .begin(async (tx): Promise<OperationResult> => {
      // The terminal receives the admitted person's name without fetching the roster.
      const attendeeName = async (row: RegistrationDbRow): Promise<string | null> => {
        if (row.guest_name?.trim()) return row.guest_name.trim();
        if (!row.user_id) return null;
        const [profile] = await tx<{ first_name: string | null; last_name: string | null }[]>`
          select first_name, last_name from profiles where id = ${row.user_id}`;
        return [profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim() || null;
      };
      await tx`select pg_advisory_xact_lock(hashtextextended(${occurrenceId}, 0))`;
      // Keep cancellation and admission ordered on the occurrence row. The
      // public read above can become stale while this transaction waits.
      const [currentOccurrence] = await tx<{ status: string }[]>`
        select status from attendance_occurrences where id = ${occurrenceId} for update`;
      if (!currentOccurrence)
        return { ok: false, code: 'not_found', error: 'Occurrence not found' };
      if (currentOccurrence.status === 'cancelled') {
        return { ok: false, code: 'invalid_state', error: 'Occurrence is cancelled' };
      }
      const prior = await tx<{ registration_id: string; occurrence_id: string }[]>`
      select registration_id, occurrence_id from attendance_checkin_events where operation_id = ${opId}`;
      if (prior[0]) {
        if (prior[0].occurrence_id !== occurrenceId) {
          return { ok: false, code: 'conflict', error: 'Operation id was already used' };
        }
        if (prior[0].registration_id !== input.registrationId && input.registrationId) {
          return { ok: false, code: 'conflict', error: 'Operation id was already used' };
        }
        const priorRows = await tx<RegistrationDbRow[]>`
        select id, occurrence_id, user_id, guest_name, guest_email, guest_phone,
               rsvp_status, attendance_status, qr_secret_hash, manage_token_hash,
               recovery_code_hash, checked_in_at, checked_out_at, created_at, updated_at
        from attendance_registrations where id = ${prior[0].registration_id}`;
        return priorRows[0]
          ? {
              ok: true,
              registration: mapRegistration(priorRows[0]),
              duplicate: true,
              operationId: opId,
              attendeeName: await attendeeName(priorRows[0]),
            }
          : { ok: false, code: 'not_found', error: 'Registration not found' };
      }

      let rows: RegistrationDbRow[];
      if (input.registrationId) {
        rows = await tx<RegistrationDbRow[]>`
        select id, occurrence_id, user_id, guest_name, guest_email, guest_phone,
               rsvp_status, attendance_status, qr_secret_hash, manage_token_hash,
               recovery_code_hash, checked_in_at, checked_out_at, created_at, updated_at
        from attendance_registrations
        where id = ${input.registrationId} and occurrence_id = ${occurrenceId}
        for update`;
      } else if (input.qrSecret) {
        const secretHash = hashSecret(input.qrSecret);
        rows = await tx<RegistrationDbRow[]>`
        select id, occurrence_id, user_id, guest_name, guest_email, guest_phone,
               rsvp_status, attendance_status, qr_secret_hash, manage_token_hash,
               recovery_code_hash, checked_in_at, checked_out_at, created_at, updated_at
        from attendance_registrations
        where occurrence_id = ${occurrenceId} and qr_secret_hash = ${secretHash}
        for update`;
      } else {
        const recoveryHash = hashSecret(input.recoveryCode!.trim().toUpperCase());
        rows = await tx<RegistrationDbRow[]>`
        select id, occurrence_id, user_id, guest_name, guest_email, guest_phone,
               rsvp_status, attendance_status, qr_secret_hash, manage_token_hash,
               recovery_code_hash, checked_in_at, checked_out_at, created_at, updated_at
        from attendance_registrations
        where occurrence_id = ${occurrenceId} and recovery_code_hash = ${recoveryHash}
        for update`;
      }
      const row = rows[0];
      if (!row) return { ok: false, code: 'not_found', error: 'Registration not found' };
      if (row.attendance_status === 'checked_in') {
        return {
          ok: true,
          registration: mapRegistration(row),
          duplicate: true,
          operationId: opId,
          attendeeName: await attendeeName(row),
        };
      }
      if (row.rsvp_status !== 'going' || row.attendance_status === 'no_show') {
        return { ok: false, code: 'invalid_state', error: 'Registration cannot be checked in' };
      }
      if (row.attendance_status === 'checked_out')
        return { ok: false, code: 'invalid_state', error: 'Attendee has already checked out' };

      const updated = await tx<RegistrationDbRow[]>`
      update attendance_registrations
      set attendance_status = 'checked_in', checked_in_at = now()
      where id = ${row.id}
      returning id, occurrence_id, user_id, guest_name, guest_email, guest_phone,
        rsvp_status, attendance_status, qr_secret_hash, manage_token_hash,
        recovery_code_hash, checked_in_at, checked_out_at, created_at, updated_at`;
      const registration = updated[0];
      if (!registration) return { ok: false, code: 'conflict', error: 'Check-in failed' };
      await tx`
      insert into attendance_checkin_events (registration_id, occurrence_id, actor_id, action, method, operation_id, metadata)
      values (${row.id}, ${occurrenceId}, ${actorId}, 'entry', ${input.qrSecret ? 'qr' : 'manual'}, ${opId}, ${JSON.stringify({ source: input.recoveryCode ? 'recovery_code' : input.registrationId ? 'registration_id' : 'qr' })}::jsonb)`;
      return {
        ok: true,
        registration: mapRegistration(registration),
        duplicate: false,
        operationId: opId,
        attendeeName: await attendeeName(registration),
      };
    })
    .catch((error: unknown) => {
      if (isUniqueViolation(error))
        return { ok: false, code: 'conflict', error: 'Operation id was already used' };
      throw error;
    });
}

export type UndoResult =
  | { ok: true; registration: AttendanceRegistration; duplicate: boolean }
  | { ok: false; code: 'not_found' | 'forbidden' | 'invalid_state' | 'conflict'; error: string };

export async function undoCheckIn(
  registrationId: string,
  actorId: string,
  reason?: string,
): Promise<UndoResult> {
  if (!isUuid(registrationId))
    return { ok: false, code: 'not_found', error: 'Registration not found' };
  const initial = await sql<{ occurrence_id: string; queue_id: string }[]>`
    select r.occurrence_id, ao.queue_id
    from attendance_registrations r join attendance_occurrences ao on ao.id = r.occurrence_id
    where r.id = ${registrationId}`;
  if (!initial[0]) return { ok: false, code: 'not_found', error: 'Registration not found' };
  if (!(await getStaffRole(initial[0].queue_id, actorId)))
    return { ok: false, code: 'forbidden', error: 'Only queue staff can undo check-in' };
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${initial[0].occurrence_id}, 0))`;
    const rows = await tx<RegistrationDbRow[]>`
      select id, occurrence_id, user_id, guest_name, guest_email, guest_phone,
             rsvp_status, attendance_status, qr_secret_hash, manage_token_hash,
             recovery_code_hash, checked_in_at, checked_out_at, created_at, updated_at
      from attendance_registrations where id = ${registrationId} for update`;
    const row = rows[0];
    if (!row) return { ok: false, code: 'not_found', error: 'Registration not found' };
    if (row.attendance_status === 'not_checked_in')
      return { ok: true, registration: mapRegistration(row), duplicate: true };
    if (row.attendance_status !== 'checked_in')
      return {
        ok: false,
        code: 'invalid_state',
        error: 'Check-in cannot be undone from this state',
      };
    const updated = await tx<RegistrationDbRow[]>`
      update attendance_registrations set attendance_status = 'not_checked_in', checked_in_at = null
      where id = ${registrationId}
      returning id, occurrence_id, user_id, guest_name, guest_email, guest_phone,
        rsvp_status, attendance_status, qr_secret_hash, manage_token_hash,
        recovery_code_hash, checked_in_at, checked_out_at, created_at, updated_at`;
    await tx`
      insert into attendance_checkin_events (registration_id, occurrence_id, actor_id, action, method, operation_id, metadata)
      values (${registrationId}, ${initial[0].occurrence_id}, ${actorId}, 'undo', 'manual', ${operationId()}, ${JSON.stringify({ reason: normalizedText(reason, 500) })}::jsonb)`;
    return updated[0]
      ? { ok: true, registration: mapRegistration(updated[0]), duplicate: false }
      : { ok: false, code: 'conflict', error: 'Undo failed' };
  });
}

export type NoShowResult =
  | { ok: true; registration: AttendanceRegistration; duplicate: boolean }
  | { ok: false; code: 'not_found' | 'forbidden' | 'invalid_state' | 'conflict'; error: string };

export async function markNoShow(registrationId: string, actorId: string): Promise<NoShowResult> {
  if (!isUuid(registrationId))
    return { ok: false, code: 'not_found', error: 'Registration not found' };
  const initial = await sql<{ occurrence_id: string; queue_id: string; ends_at: DateValue }[]>`
    select r.occurrence_id, ao.queue_id, ao.ends_at
    from attendance_registrations r join attendance_occurrences ao on ao.id = r.occurrence_id
    where r.id = ${registrationId}`;
  if (!initial[0]) return { ok: false, code: 'not_found', error: 'Registration not found' };
  if (new Date() < new Date(initial[0].ends_at)) {
    return {
      ok: false,
      code: 'invalid_state',
      error: 'No-show can only be marked after the event ends',
    };
  }
  if (!(await getStaffRole(initial[0].queue_id, actorId)))
    return { ok: false, code: 'forbidden', error: 'Only queue staff can mark no-show' };
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${initial[0].occurrence_id}, 0))`;
    const rows = await tx<RegistrationDbRow[]>`
      select id, occurrence_id, user_id, guest_name, guest_email, guest_phone,
             rsvp_status, attendance_status, qr_secret_hash, manage_token_hash,
             recovery_code_hash, checked_in_at, checked_out_at, created_at, updated_at
      from attendance_registrations where id = ${registrationId} for update`;
    const row = rows[0];
    if (!row) return { ok: false, code: 'not_found', error: 'Registration not found' };
    if (row.attendance_status === 'no_show')
      return { ok: true, registration: mapRegistration(row), duplicate: true };
    if (
      row.rsvp_status === 'cancelled' ||
      row.rsvp_status === 'waitlisted' ||
      row.rsvp_status === 'declined' ||
      row.attendance_status === 'checked_in' ||
      row.attendance_status === 'checked_out'
    ) {
      return { ok: false, code: 'invalid_state', error: 'Registration cannot be marked no-show' };
    }
    const updated = await tx<RegistrationDbRow[]>`
        update attendance_registrations set attendance_status = 'no_show'
      where id = ${registrationId}
      returning id, occurrence_id, user_id, guest_name, guest_email, guest_phone,
        rsvp_status, attendance_status, qr_secret_hash, manage_token_hash,
        recovery_code_hash, checked_in_at, checked_out_at, created_at, updated_at`;
    if (!updated[0]) return { ok: false, code: 'conflict', error: 'No-show update failed' };
    await tx`
      insert into attendance_checkin_events (registration_id, occurrence_id, actor_id, action, method, operation_id, metadata)
      values (${registrationId}, ${initial[0].occurrence_id}, ${actorId}, 'no_show', 'manual', ${operationId()}, '{}'::jsonb)`;
    return { ok: true, registration: mapRegistration(updated[0]), duplicate: false };
  });
}

export type AttendanceAnalytics = {
  occurrence: AttendanceOccurrence;
  registrations: {
    total: number;
    going: number;
    maybe: number;
    waitlisted: number;
    declined: number;
    cancelled: number;
  };
  attendance: {
    checkedIn: number;
    checkedOut: number;
    noShow: number;
    notCheckedIn: number;
    checkInRate: number;
  };
  checkInEvents: number;
};

export type AnalyticsResult =
  | { ok: true; analytics: AttendanceAnalytics }
  | { ok: false; code: 'not_found' | 'forbidden'; error: string };

export async function getAttendanceAnalytics(
  occurrenceId: string,
  userId: string,
): Promise<AnalyticsResult> {
  if (!isUuid(occurrenceId)) return { ok: false, code: 'not_found', error: 'Occurrence not found' };
  const occurrence = await getPublicOccurrence(occurrenceId);
  if (!occurrence) return { ok: false, code: 'not_found', error: 'Occurrence not found' };
  if (!(await getStaffRole(occurrence.queueId, userId)))
    return {
      ok: false,
      code: 'forbidden',
      error: 'Only queue staff can view attendance analytics',
    };
  const rows = await sql<
    {
      total: number | string;
      going: number | string;
      maybe: number | string;
      waitlisted: number | string;
      declined: number | string;
      cancelled: number | string;
      checked_in: number | string;
      checked_out: number | string;
      no_show: number | string;
      not_checked_in: number | string;
    }[]
  >`
    select count(*)::int as total,
      count(*) filter (where rsvp_status = 'going')::int as going,
      count(*) filter (where rsvp_status = 'maybe')::int as maybe,
      count(*) filter (where rsvp_status = 'waitlisted')::int as waitlisted,
      count(*) filter (where rsvp_status = 'declined')::int as declined,
      count(*) filter (where rsvp_status = 'cancelled')::int as cancelled,
      count(*) filter (where attendance_status = 'checked_in')::int as checked_in,
      count(*) filter (where attendance_status = 'checked_out')::int as checked_out,
      count(*) filter (where attendance_status = 'no_show')::int as no_show,
      count(*) filter (where attendance_status = 'not_checked_in')::int as not_checked_in
    from attendance_registrations where occurrence_id = ${occurrenceId}`;
  const events = await sql<{ count: number | string }[]>`
    select count(*)::int as count from attendance_checkin_events
    where occurrence_id = ${occurrenceId} and action = 'entry'`;
  const row = rows[0];
  const total = Number(row?.total ?? 0);
  const checkedIn = Number(row?.checked_in ?? 0);
  return {
    ok: true,
    analytics: {
      occurrence,
      registrations: {
        total,
        going: Number(row?.going ?? 0),
        maybe: Number(row?.maybe ?? 0),
        waitlisted: Number(row?.waitlisted ?? 0),
        declined: Number(row?.declined ?? 0),
        cancelled: Number(row?.cancelled ?? 0),
      },
      attendance: {
        checkedIn,
        checkedOut: Number(row?.checked_out ?? 0),
        noShow: Number(row?.no_show ?? 0),
        notCheckedIn: Number(row?.not_checked_in ?? 0),
        checkInRate: total ? checkedIn / total : 0,
      },
      checkInEvents: Number(events[0]?.count ?? 0),
    },
  };
}
