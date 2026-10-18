import { apiFetch } from '@/lib/api-client';

/**
 * Platform operations console API. Admin-only (`profiles.is_admin`) on the
 * backend; the screen redirects non-admins before calling anything.
 */

export type AdminSeriesPoint = {
  date: string;
  users: number;
  orgs: number;
  queues: number;
  bookings: number;
  rsvps: number;
};

export type AdminTotals = {
  users: number;
  orgs: number;
  queues: number;
  active_queues: number;
  bookings_7d: number;
  bookings_30d: number;
  rsvps_7d: number;
  rsvps_30d: number;
};

export type AdminSignals = {
  stuck_payments: number;
  failed_notifications: number;
  notification_backlog: number;
  email_failures: number;
  unstaffed_queues: number;
};

export type AdminSubscriptionRow = {
  plan_id: string;
  kind: string;
  name: string;
  total: number;
  active: number;
};

export type AdminDashboard = {
  days: number;
  series: AdminSeriesPoint[];
  totals: AdminTotals;
  signals: AdminSignals;
  subscriptions: AdminSubscriptionRow[];
};

export async function getAdminDashboard(days = 30): Promise<AdminDashboard> {
  return apiFetch<AdminDashboard>(`/api/admin/dashboard?days=${days}`);
}

export type AdminUserRow = {
  id: string;
  email: string;
  created_at: string;
  first_name: string | null;
  last_name: string | null;
  locale: string | null;
  is_admin: boolean | null;
  is_reviewer: boolean | null;
  is_queue_owner: boolean | null;
  is_operator: boolean | null;
  ticket_count: number;
  active_tickets: number;
  org_name: string | null;
};

export type AdminUserQuery = { q?: string; limit?: number; offset?: number };

export async function getAdminUsers(query: AdminUserQuery = {}): Promise<{
  users: AdminUserRow[];
  total: number;
}> {
  const params: string[] = [];
  if (query.q) params.push(`q=${encodeURIComponent(query.q)}`);
  if (query.limit != null) params.push(`limit=${query.limit}`);
  if (query.offset != null) params.push(`offset=${query.offset}`);
  const qs = params.length ? `?${params.join('&')}` : '';
  return apiFetch<{ users: AdminUserRow[]; total: number }>(`/api/admin/users${qs}`);
}

export type AdminQueueRow = {
  id: string;
  name: string;
  mode: string;
  status: string;
  visibility: string;
  created_at: string;
  city: string | null;
  owner_email: string;
  active_tickets: number;
  staffed: boolean;
};

export type AdminQueueQuery = { status?: string; q?: string; limit?: number; offset?: number };

export async function getAdminQueues(query: AdminQueueQuery = {}): Promise<{
  queues: AdminQueueRow[];
  total: number;
}> {
  const params: string[] = [];
  if (query.status) params.push(`status=${encodeURIComponent(query.status)}`);
  if (query.q) params.push(`q=${encodeURIComponent(query.q)}`);
  if (query.limit != null) params.push(`limit=${query.limit}`);
  if (query.offset != null) params.push(`offset=${query.offset}`);
  const qs = params.length ? `?${params.join('&')}` : '';
  return apiFetch<{ queues: AdminQueueRow[]; total: number }>(`/api/admin/queues${qs}`);
}
