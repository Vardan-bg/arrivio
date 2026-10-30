import { apiFetch } from '@/lib/api-client';
import { getCurrentLocale } from '@/lib/i18n/current';
import type { PublishedAttendancePage } from '@/lib/attendance-page';

export type AttendanceRsvpStatus = 'going' | 'maybe' | 'declined' | 'waitlisted' | 'cancelled';
export type AttendanceStatus = 'not_checked_in' | 'checked_in' | 'checked_out' | 'no_show';

export type AttendanceOccurrence = {
  page?: PublishedAttendancePage | null;
  id: string;
  queueId: string;
  queueName: string;
  description: string | null;
  category: string;
  coverImageUrl: string | null;
  isPaid?: boolean;
  ticketPrice?: number | null;
  currency?: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  stateRegion?: string | null;
  postcode?: string | null;
  organizationId: string;
  organizationName: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  capacity: number | null;
  /** RSVPs marked "going" (public aggregate). */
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
  rsvpStatus: AttendanceRsvpStatus;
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

export type AttendanceRosterEntry = AttendanceRegistration & {
  firstName: string | null;
  lastName: string | null;
};

export type AttendanceDelivery = {
  id: string;
  registrationId: string | null;
  type: string;
  status: string;
  attempts: number;
  reason: string | null;
  scheduledAt: string;
  nextAttemptAt: string | null;
  sentAt: string | null;
  recipientName: string | null;
  recipientEmail: string | null;
};

export function getAttendanceMessages(occurrenceId: string) {
  return apiFetch<{ offsetsMinutes: number[]; deliveries: AttendanceDelivery[] }>(
    `/api/attendance/occurrences/${occurrenceId}/messages`,
  );
}

export function setAttendanceReminders(occurrenceId: string, offsetsMinutes: number[]) {
  return apiFetch(`/api/attendance/occurrences/${occurrenceId}/reminders`, {
    method: 'PATCH',
    body: { offsetsMinutes },
  });
}

export function retryAttendanceDelivery(deliveryId: string) {
  return apiFetch(`/api/attendance/deliveries/${deliveryId}/retry`, { method: 'POST' });
}

export type AttendanceRoster = {
  occurrence: AttendanceOccurrence;
  registrations: AttendanceRosterEntry[];
  counts: Record<AttendanceRsvpStatus | 'checkedIn', number>;
};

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

/** `locale` localizes queue/org text (source fallback); defaults to the UI locale. */
export async function getAttendanceOccurrence(
  id: string,
  locale: string = getCurrentLocale(),
): Promise<AttendanceOccurrence> {
  const { occurrence } = await apiFetch<{ occurrence: AttendanceOccurrence }>(
    `/api/attendance/occurrences/${id}?locale=${encodeURIComponent(locale)}`,
  );
  return occurrence;
}

export async function getNextAttendanceOccurrence(
  queueId: string,
  locale: string = getCurrentLocale(),
): Promise<AttendanceOccurrence | null> {
  try {
    const { occurrence } = await apiFetch<{ occurrence: AttendanceOccurrence }>(
      `/api/attendance/queues/${queueId}/occurrences/next?locale=${encodeURIComponent(locale)}`,
    );
    return occurrence;
  } catch {
    return null;
  }
}

/**
 * All dates of an attendance queue for its public page: upcoming and history,
 * cancelled dates included. Guests can RSVP from an event page (no account).
 */
export async function getPublicQueueOccurrences(
  queueId: string,
  locale: string = getCurrentLocale(),
): Promise<AttendanceOccurrence[]> {
  const { occurrences } = await apiFetch<{ occurrences: AttendanceOccurrence[] }>(
    `/api/attendance/queues/${queueId}/occurrences/public?locale=${encodeURIComponent(locale)}`,
  );
  return occurrences;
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

export type OccurrenceFeedParams = {
  period?: 'upcoming' | 'past';
  offset?: number;
  category?: string;
  city?: string;
  from?: string;
  to?: string;
  limit?: number;
  /** 'soon' (default) by start time; 'popular' by registration count. */
  sort?: 'soon' | 'popular';
  /** Requested content locale; defaults to the active UI locale. */
  locale?: string;
};

export async function getOccurrenceFeed(
  params: OccurrenceFeedParams = {},
): Promise<DiscoveryOccurrence[]> {
  const query = new URLSearchParams();
  query.set('includeEditorial', 'true');
  if (params.period) query.set('period', params.period);
  if (params.offset != null) query.set('offset', String(params.offset));
  if (params.category) query.set('category', params.category);
  if (params.city) query.set('city', params.city);
  if (params.from) query.set('from', params.from);
  if (params.to) query.set('to', params.to);
  if (params.limit) query.set('limit', String(params.limit));
  if (params.sort) query.set('sort', params.sort);
  query.set('locale', params.locale ?? getCurrentLocale());
  const suffix = query.toString() ? `?${query.toString()}` : '';
  const { occurrences } = await apiFetch<{ occurrences: DiscoveryOccurrence[] }>(
    `/api/attendance/occurrences${suffix}`,
  );
  return occurrences;
}

export type MyAttendanceRegistration = {
  id: string;
  occurrenceId: string;
  rsvpStatus: AttendanceRsvpStatus;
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

export async function getMyAttendanceRegistrations(
  locale: string = getCurrentLocale(),
): Promise<MyAttendanceRegistration[]> {
  const { registrations } = await apiFetch<{ registrations: MyAttendanceRegistration[] }>(
    `/api/attendance/my-registrations?locale=${encodeURIComponent(locale)}`,
  );
  return registrations;
}

/** One date submitted by the owner's schedule editor. */
export type OccurrenceScheduleInput = {
  startsAt: string;
  endsAt: string;
  timezone?: string;
  capacity?: number | null;
};

/**
 * The owner's full schedule (upcoming and past dates, cancelled included).
 * The public discovery feed only shows live listed events; history lives here.
 */
export async function getQueueOccurrences(
  queueId: string,
  locale: string = getCurrentLocale(),
): Promise<AttendanceOccurrence[]> {
  const { occurrences } = await apiFetch<{ occurrences: AttendanceOccurrence[] }>(
    `/api/attendance/queues/${queueId}/occurrences?locale=${encodeURIComponent(locale)}`,
  );
  return occurrences;
}

/**
 * Add one or many dates atomically. A date whose start instant already exists
 * is skipped (`skipped`), so a repeated submission never duplicates a date.
 */
export async function createAttendanceOccurrences(
  queueId: string,
  occurrences: OccurrenceScheduleInput[],
  locale: string = getCurrentLocale(),
): Promise<{ occurrences: AttendanceOccurrence[]; skipped: number }> {
  return apiFetch(
    `/api/attendance/queues/${queueId}/occurrences/bulk?locale=${encodeURIComponent(locale)}`,
    { method: 'POST', body: { occurrences } },
  );
}

/** Call off one date; registrations stay as history. */
export async function cancelAttendanceOccurrence(
  occurrenceId: string,
): Promise<AttendanceOccurrence> {
  const { occurrence } = await apiFetch<{ occurrence: AttendanceOccurrence }>(
    `/api/attendance/occurrences/${occurrenceId}/cancel`,
    { method: 'POST' },
  );
  return occurrence;
}

/**
 * Edit one date. A partial patch is merged with the stored schedule backend-
 * side; past and cancelled dates are refused there too.
 */
export async function updateAttendanceOccurrence(
  occurrenceId: string,
  input: OccurrenceScheduleInput,
): Promise<AttendanceOccurrence> {
  const { occurrence } = await apiFetch<{ occurrence: AttendanceOccurrence }>(
    `/api/attendance/occurrences/${occurrenceId}`,
    { method: 'PATCH', body: input },
  );
  return occurrence;
}

export async function rsvpAttendance(
  occurrenceId: string,
  input: {
    rsvpStatus?: 'going' | 'maybe' | 'declined';
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    /** Public page locale: localizes the confirmation email for guests
     *  (accounts use their stored profiles.locale instead). */
    locale?: string;
  } = {},
): Promise<{ occurrence: AttendanceOccurrence } & AttendanceRegistrationPayload> {
  return apiFetch(`/api/attendance/occurrences/${occurrenceId}/rsvp`, {
    method: 'POST',
    body: input,
  });
}

export async function getAttendanceRegistration(
  registrationId: string,
  manageToken?: string,
  locale: string = getCurrentLocale(),
): Promise<{
  occurrence: AttendanceOccurrence;
  registration: AttendanceRegistration;
  qrData?: string;
  recoveryCode?: string;
}> {
  const query = new URLSearchParams({ locale });
  if (manageToken) query.set('manageToken', manageToken);
  return apiFetch(`/api/attendance/registrations/${registrationId}?${query.toString()}`);
}

export async function getMyAttendanceRegistration(
  occurrenceId: string,
  locale: string = getCurrentLocale(),
): Promise<{
  occurrence: AttendanceOccurrence;
  registration: AttendanceRegistration;
  qrData?: string;
  recoveryCode?: string;
} | null> {
  const response = await apiFetch<{
    occurrence?: AttendanceOccurrence;
    registration: AttendanceRegistration | null;
    qrData?: string;
    recoveryCode?: string;
  }>(
    `/api/attendance/occurrences/${occurrenceId}/my-registration?locale=${encodeURIComponent(locale)}`,
  );
  if (!response.registration || !response.occurrence) return null;
  return {
    occurrence: response.occurrence,
    registration: response.registration,
    qrData: response.qrData,
    recoveryCode: response.recoveryCode,
  };
}

export async function cancelAttendanceRegistration(
  registrationId: string,
  manageToken?: string,
): Promise<void> {
  await apiFetch(`/api/attendance/registrations/${registrationId}/cancel`, {
    method: 'POST',
    body: manageToken ? { manageToken } : undefined,
  });
}

export async function getAttendanceRoster(occurrenceId: string): Promise<AttendanceRoster> {
  return apiFetch(`/api/attendance/occurrences/${occurrenceId}/roster`);
}

export async function manualRegisterAttendance(
  occurrenceId: string,
  input: { firstName: string; lastName?: string; email: string; phone?: string },
): Promise<{ occurrence: AttendanceOccurrence } & AttendanceRegistrationPayload> {
  return apiFetch(`/api/attendance/occurrences/${occurrenceId}/manual-registration`, {
    method: 'POST',
    body: { ...input, rsvpStatus: 'going' },
  });
}

export async function checkInAttendance(
  occurrenceId: string,
  input: {
    qrSecret?: string;
    recoveryCode?: string;
    registrationId?: string;
    operationId?: string;
  },
): Promise<{
  registration: AttendanceRegistration;
  duplicate: boolean;
  operationId: string;
  attendeeName: string | null;
}> {
  return apiFetch(`/api/attendance/occurrences/${occurrenceId}/check-in`, {
    method: 'POST',
    body: input,
  });
}

export async function undoAttendanceCheckIn(
  registrationId: string,
  reason?: string,
): Promise<AttendanceRegistration> {
  const { registration } = await apiFetch<{ registration: AttendanceRegistration }>(
    `/api/attendance/registrations/${registrationId}/undo-check-in`,
    { method: 'POST', body: { reason } },
  );
  return registration;
}

export async function markAttendanceNoShow(
  registrationId: string,
): Promise<AttendanceRegistration> {
  const { registration } = await apiFetch<{ registration: AttendanceRegistration }>(
    `/api/attendance/registrations/${registrationId}/no-show`,
    { method: 'POST' },
  );
  return registration;
}

export async function getAttendanceAnalytics(occurrenceId: string): Promise<AttendanceAnalytics> {
  const { analytics } = await apiFetch<{ analytics: AttendanceAnalytics }>(
    `/api/attendance/occurrences/${occurrenceId}/analytics`,
  );
  return analytics;
}

export async function exportAttendanceRoster(
  occurrenceId: string,
): Promise<{ filename: string; csv: string }> {
  return apiFetch(`/api/attendance/occurrences/${occurrenceId}/export`);
}
