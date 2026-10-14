import { apiFetch } from '@/lib/api-client';

/**
 * Open bookings for one service up to the end of a day (anonymized: no
 * customer reference, name or contact). The client turns this snapshot into
 * per-slot delays with `forecastSlotDelays` in `@/lib/schedule-delay`.
 */
export type DayScheduleBooking = {
  slotStart: string;
  status: 'waiting' | 'called' | 'in_progress';
  position: number | null;
  serviceStartTime: string | null;
};

export async function getDaySchedule(
  queueId: string,
  assignmentId: string | null,
  before: Date,
): Promise<DayScheduleBooking[]> {
  const params = `before=${encodeURIComponent(before.toISOString())}${
    assignmentId ? `&assignmentId=${encodeURIComponent(assignmentId)}` : ''
  }`;
  const res = await apiFetch<{ bookings: DayScheduleBooking[] }>(
    `/api/queues/${queueId}/day-schedule?${params}`,
  );
  return res.bookings ?? [];
}
