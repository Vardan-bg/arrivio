import { apiFetch } from '@/lib/api-client';
import type { AttendancePageDocument } from '@/lib/attendance-page';

export type PageDraft = {
  document: AttendancePageDocument;
  revision: number;
  publishedRevision: number | null;
  revisions: { id: string; revision: number; publishedAt: string }[];
};
const path = (id: string) => `/api/attendance/queues/${id}/page`;
export const getPageDraft = (id: string) => apiFetch<PageDraft>(`${path(id)}/draft`);
export const savePageDraft = (
  id: string,
  document: AttendancePageDocument,
  expectedRevision: number,
) =>
  apiFetch<{ document: AttendancePageDocument; revision: number }>(`${path(id)}/draft`, {
    method: 'PUT',
    body: { document, expectedRevision },
  });
export const publishPage = (id: string, expectedRevision: number) =>
  apiFetch<{ revision: number; publishedAt: string }>(`${path(id)}/publish`, {
    method: 'POST',
    body: { expectedRevision },
  });
export const restorePage = (id: string, revisionId: string, expectedRevision: number) =>
  apiFetch<{ document: AttendancePageDocument; revision: number }>(`${path(id)}/restore`, {
    method: 'POST',
    body: { revisionId, expectedRevision },
  });
