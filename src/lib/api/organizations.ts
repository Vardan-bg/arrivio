import type { Tables } from '@/types/database';
import { apiFetch } from '@/lib/api-client';

type Organization = Tables<'organizations'>;

export async function getMyOrganizations(_ownerId?: string): Promise<Organization[]> {
  const { orgs } = await apiFetch<{ orgs: Organization[] }>('/api/orgs');
  return orgs;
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

export async function deleteOrganization(id: string): Promise<void> {
  await apiFetch(`/api/orgs/${id}`, { method: 'DELETE' });
}

export async function changeSubscription(id: string, planId: string): Promise<Organization | null> {
  const { org } = await apiFetch<{ org: Organization }>(`/api/orgs/${id}/subscription`, {
    method: 'POST',
    body: { planId },
  });
  return org;
}