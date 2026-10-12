import type { Tables } from '@/types/database';
import { apiFetch } from '@/lib/api-client';

type Organization = Tables<'organizations'>;

/**
 * One account owns exactly one organization (created automatically at
 * registration), so this returns a single organization or null.
 */
export async function getMyOrganization(): Promise<Organization | null> {
  const { org } = await apiFetch<{ org: Organization | null }>('/api/orgs');
  return org;
}

/** @deprecated use getMyOrganization(); kept for compatibility. */
export async function getMyOrganizations(_ownerId?: string): Promise<Organization[]> {
  const org = await getMyOrganization();
  return org ? [org] : [];
}

export async function getOrganizationById(id: string): Promise<Organization | null> {
  const { org } = await apiFetch<{ org: Organization }>(`/api/orgs/${id}`);
  return org;
}

/** The backend whitelists the writable columns, so the whole form value can be
 *  forwarded — cherry-picking here silently dropped the structured address. */
export async function createOrganization(org: Partial<Organization>): Promise<Organization | null> {
  const { org: created } = await apiFetch<{ org: Organization }>('/api/orgs', {
    method: 'POST',
    body: { ...org },
  });
  return created;
}

export async function updateOrganization(
  id: string,
  updates: Partial<Organization>,
): Promise<Organization | null> {
  const { org } = await apiFetch<{ org: Organization }>(`/api/orgs/${id}`, {
    method: 'PATCH',
    body: updates,
  });
  return org;
}

export async function submitOrganizationForConfirmation(id: string): Promise<Organization | null> {
  const { org } = await apiFetch<{ org: Organization }>(`/api/orgs/${id}/submit`, {
    method: 'POST',
  });
  return org;
}

export type PendingOrganization = Organization & { owner_email: string; queue_count: number };

export type ReviewQueue = {
  id: string;
  name: string;
  description: string | null;
  mode: string;
  status: string;
  category: string | null;
  city: string | null;
  address: string | null;
  visibility: string;
  working_hours: unknown;
  cover_image_url: string | null;
  slot_duration: number | null;
  capacity: number | null;
  is_paid: boolean | null;
  ticket_price: number | null;
  currency: string | null;
};

export type ReviewOrgQuery = {
  status?: string;
  category?: string;
  q?: string;
  limit?: number;
  offset?: number;
};

export async function getReviewOrganizations(
  query: ReviewOrgQuery = {},
): Promise<{ orgs: PendingOrganization[]; total: number }> {
  const params: string[] = [];
  if (query.status) params.push(`status=${encodeURIComponent(query.status)}`);
  if (query.category) params.push(`category=${encodeURIComponent(query.category)}`);
  if (query.q) params.push(`q=${encodeURIComponent(query.q)}`);
  if (query.limit != null) params.push(`limit=${query.limit}`);
  if (query.offset != null) params.push(`offset=${query.offset}`);
  const qs = params.length ? `?${params.join('&')}` : '';
  return apiFetch<{ orgs: PendingOrganization[]; total: number }>(`/api/admin/orgs${qs}`);
}

export type NearbyOrganization = {
  id: string;
  name: string;
  status: string;
  city: string | null;
  address: string | null;
  distance_km: number;
};

export async function getOrganizationForReview(
  id: string,
): Promise<{ org: PendingOrganization; queues: ReviewQueue[]; nearby: NearbyOrganization[] }> {
  return apiFetch<{
    org: PendingOrganization;
    queues: ReviewQueue[];
    nearby: NearbyOrganization[];
  }>(`/api/admin/orgs/${id}`);
}

export async function reviewOrganization(
  id: string,
  status: 'confirmed' | 'rejected' | 'pending' | 'draft',
  note?: string,
): Promise<Organization | null> {
  const { org } = await apiFetch<{ org: Organization }>(`/api/admin/orgs/${id}/status`, {
    method: 'PATCH',
    body: { status, note },
  });
  return org;
}

export async function deleteOrganization(id: string): Promise<void> {
  // 1 account = 1 organization: organizations are not deletable on their own.
  await apiFetch(`/api/orgs/${id}`, { method: 'DELETE' });
}

export async function changeSubscription(id: string, planId: string): Promise<Organization | null> {
  const { org } = await apiFetch<{ org: Organization }>(`/api/orgs/${id}/subscription`, {
    method: 'POST',
    body: { planId },
  });
  return org;
}
