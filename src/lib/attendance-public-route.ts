import { getPublicQueueOccurrences, type AttendanceOccurrence } from '@/lib/api/attendance';
import { lhref } from '@/lib/i18n/href';

/** Old series links open the next real date, or the latest historical date. */
export function attendancePublicOccurrence(
  rows: AttendanceOccurrence[],
  now = Date.now(),
): AttendanceOccurrence | null {
  const dates = rows
    .filter(
      (row) => Number.isFinite(Date.parse(row.startsAt)) && Number.isFinite(Date.parse(row.endsAt)),
    )
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  return (
    dates.find((row) => row.status === 'active' && Date.parse(row.endsAt) > now) ??
    dates.filter((row) => Date.parse(row.startsAt) <= now).at(-1) ??
    dates[0] ??
    null
  );
}

export async function attendancePublicHref(
  queueId: string,
  locale: string,
): Promise<string | null> {
  const occurrence = attendancePublicOccurrence(await getPublicQueueOccurrences(queueId, locale));
  return occurrence ? `${lhref('/events/', locale)}${occurrence.id}` : null;
}
