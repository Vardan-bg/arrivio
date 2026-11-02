export type AttendanceArrivalBucketKey =
  | 'earlyOver30'
  | 'early15To30'
  | 'onTime'
  | 'late15To30'
  | 'late30To60'
  | 'lateOver60';

export type AttendanceAnalytics = {
  occurrences: number;
  confirmed: number;
  attended: number;
  notAttended: number;
  showUpRate: number;
  waitlist: {
    promoted: number;
    stillWaiting: number;
    recoveryRate: number;
    attendedAfterPromotion: number;
  };
  arrival: {
    averageOffsetMinutes: number | null;
    early: number;
    onTime: number;
    late: number;
    buckets: { key: AttendanceArrivalBucketKey; count: number }[];
  };
};

export type AttendanceMetricRow = {
  rsvp_status: string;
  attendance_status: string;
  checked_in_at: Date | string | null;
  starts_at: Date | string;
  was_promoted: boolean;
};

/**
 * Histogram windows are aligned with the summary's on-time definition: the
 * three middle buckets partition [-15, +15] and its two halves, so a summary
 * count always equals the sum of the matching buckets.
 */
function arrivalBucket(offsetMinutes: number): AttendanceArrivalBucketKey {
  if (offsetMinutes < -30) return 'earlyOver30';
  if (offsetMinutes < -15) return 'early15To30';
  if (offsetMinutes <= 15) return 'onTime';
  if (offsetMinutes <= 30) return 'late15To30';
  if (offsetMinutes <= 60) return 'late30To60';
  return 'lateOver60';
}

export function emptyAttendanceAnalytics(): AttendanceAnalytics {
  return {
    occurrences: 0,
    confirmed: 0,
    attended: 0,
    notAttended: 0,
    showUpRate: 0,
    waitlist: { promoted: 0, stillWaiting: 0, recoveryRate: 0, attendedAfterPromotion: 0 },
    arrival: {
      averageOffsetMinutes: null,
      early: 0,
      onTime: 0,
      late: 0,
      buckets: [
        { key: 'earlyOver30', count: 0 },
        { key: 'early15To30', count: 0 },
        { key: 'onTime', count: 0 },
        { key: 'late15To30', count: 0 },
        { key: 'late30To60', count: 0 },
        { key: 'lateOver60', count: 0 },
      ],
    },
  };
}

/**
 * Outcome definitions for ended, non-cancelled occurrences selected by the
 * caller. Only a confirmed `going` RSVP enters the show-up denominator. A
 * promotion is historical evidence from the durable waitlist notice; a QR
 * display or an email click is never treated as arrival.
 */
export function summarizeAttendanceAnalytics(
  rows: AttendanceMetricRow[],
  occurrences: number,
): AttendanceAnalytics {
  const result = emptyAttendanceAnalytics();
  result.occurrences = occurrences;

  const confirmed = rows.filter((row) => row.rsvp_status === 'going');
  const attended = confirmed.filter(
    (row) => row.attendance_status === 'checked_in' || row.attendance_status === 'checked_out',
  );
  result.confirmed = confirmed.length;
  result.attended = attended.length;
  result.notAttended = confirmed.length - attended.length;
  result.showUpRate = confirmed.length ? attended.length / confirmed.length : 0;

  const promoted = rows.filter((row) => row.was_promoted);
  const stillWaiting = rows.filter((row) => row.rsvp_status === 'waitlisted').length;
  result.waitlist.promoted = promoted.length;
  result.waitlist.stillWaiting = stillWaiting;
  result.waitlist.recoveryRate =
    promoted.length + stillWaiting ? promoted.length / (promoted.length + stillWaiting) : 0;
  result.waitlist.attendedAfterPromotion = attended.filter((row) => row.was_promoted).length;

  const offsets = attended
    .filter((row) => row.checked_in_at !== null)
    .map((row) => {
      const start = new Date(row.starts_at).getTime();
      const arrival = new Date(row.checked_in_at as Date | string).getTime();
      return (arrival - start) / 60000;
    })
    .filter(Number.isFinite);

  if (offsets.length) {
    result.arrival.averageOffsetMinutes = Math.round(
      offsets.reduce((total, offset) => total + offset, 0) / offsets.length,
    );
  }
  for (const offset of offsets) {
    if (offset < -15) result.arrival.early += 1;
    else if (offset <= 15) result.arrival.onTime += 1;
    else result.arrival.late += 1;
    const bucket = result.arrival.buckets.find((item) => item.key === arrivalBucket(offset));
    if (bucket) bucket.count += 1;
  }

  return result;
}
