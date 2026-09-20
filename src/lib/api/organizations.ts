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

export async function createOrganization(org: Partial<Organization>): Promise<Organization | null> {
  const { org: created } = await apiFetch<{ org: Organization }>('/api/orgs', {
    method: 'POST',
    body: {
      name: org.name,
      description: org.description ?? null,
      address: org.address ?? null,
      logo_svg: org.logo_svg ?? null,
    },
  });
  return created;
}

export async function updateOrganization(id: string, updates: Partial<Organization>): Promise<Organization | null> {
  const { org } = await apiFetch<{ org: Organization }>(`/api/orgs/${id}`, {
    method: 'PATCH',
    body: updates,
  });
  return org;
}

export async function submitOrganizationForConfirmation(id: string): Promise<Organization | null> {
  const { org } = await apiFetch<{ org: Organization }>(`/api/orgs/${id}/submit`, { method: 'POST' });
  return org;
}

export async function getPendingOrganizations(): Promise<(Organization & { owner_email: string })[]> {
  const { orgs } = await apiFetch<{ orgs: (Organization & { owner_email: string })[] }>(
    '/api/admin/orgs?status=pending',
  );
  return orgs;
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