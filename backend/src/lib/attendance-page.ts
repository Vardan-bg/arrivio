import { sql } from '../db';
import {
  validateAttendancePage,
  normalizeAttendancePage,
  defaultAttendancePage,
  type AttendancePageDocument,
  type PublishedAttendancePage,
} from '../shared/attendance-page';

export function checkedPage(value: unknown): AttendancePageDocument | null {
  const result = validateAttendancePage(value);
  if (!result.ok || Buffer.byteLength(JSON.stringify(result.document), 'utf8') > 64000) return null;
  return result.document;
}

export async function getPublishedAttendancePage(
  queueId: string,
): Promise<PublishedAttendancePage | null> {
  const [page] = await sql<
    { revision: number; document: AttendancePageDocument; published_at: Date }[]
  >`
    select p.revision, p.document, p.published_at from attendance_page_publications p
    join queues q on q.id = p.queue_id where p.queue_id = ${queueId} and q.mode = 'attendance' and q.status = 'active'`;
  return page
    ? {
        revision: page.revision,
        document: normalizeAttendancePage(page.document) ?? defaultAttendancePage(),
        publishedAt: page.published_at.toISOString(),
      }
    : null;
}
