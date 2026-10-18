import { config } from '../config';
import { sql } from '../db';
import {
  validateAttendancePage,
  type AttendancePageDocument,
  type PublishedAttendancePage,
} from '../shared/attendance-page';

export function validatePageAssets(document: AttendancePageDocument, ownerId: string): boolean {
  const base = new URL(config.supabaseUrl);
  const prefix = `${base.pathname.replace(/\/$/, '')}/storage/v1/object/public/queue-covers/${ownerId}/`;
  return document.blocks.every((block) =>
    Object.values(block.content?.translations ?? {}).every((text) => {
      if (!text.imageUrl) return true;
      try {
        const url = new URL(text.imageUrl);
        return (
          url.origin === base.origin &&
          !url.search &&
          !url.hash &&
          !url.username &&
          !url.password &&
          url.pathname.startsWith(prefix) &&
          /^[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/.test(url.pathname.slice(prefix.length))
        );
      } catch {
        return false;
      }
    }),
  );
}

export function checkedPage(value: unknown, ownerId: string): AttendancePageDocument | null {
  const result = validateAttendancePage(value);
  if (
    !result.ok ||
    Buffer.byteLength(JSON.stringify(result.document), 'utf8') > 64000 ||
    !validatePageAssets(result.document, ownerId)
  )
    return null;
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
        document: page.document,
        publishedAt: page.published_at.toISOString(),
      }
    : null;
}
