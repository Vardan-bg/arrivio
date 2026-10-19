import { apiFetch } from '@/lib/api-client';
import { getCurrentLocale } from '@/lib/i18n/current';
export type AnnouncementAudience = 'going' | 'maybe' | 'waitlisted';
export type AnnouncementPreview = {
  id: string;
  subject: string;
  message: string;
  locale: string;
  audience: AnnouncementAudience[];
  recipientCount: number;
  expiresAt: string;
};
export type AnnouncementHistory = {
  id: string;
  subject: string;
  audience: AnnouncementAudience[];
  recipientCount: number;
  queuedAt: string;
};
const path = (id: string) => `/api/attendance/occurrences/${id}/announcements`;
export const getAttendanceAnnouncements = (id: string) =>
  apiFetch<{ announcements: AnnouncementHistory[] }>(path(id));
export const previewAttendanceAnnouncement = (
  id: string,
  input: { subject: string; message: string; audience: AnnouncementAudience[] },
) =>
  apiFetch<{ preview: AnnouncementPreview }>(`${path(id)}/preview`, {
    method: 'POST',
    body: { ...input, locale: getCurrentLocale() },
  });
export const sendAttendanceAnnouncement = (id: string, announcementId: string) =>
  apiFetch<{ recipientCount: number; duplicate: boolean }>(`${path(id)}/${announcementId}/send`, {
    method: 'POST',
  });
export const testAttendanceAnnouncement = (id: string, announcementId: string) =>
  apiFetch<{ queued: boolean; testRecipient: string }>(`${path(id)}/${announcementId}/test`, {
    method: 'POST',
  });
