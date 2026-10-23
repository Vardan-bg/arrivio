import { apiFetch, apiFetchText } from '@/lib/api-client';

/**
 * J4 — Pro workspace. A consumer "Pro" subscriber keeps a private address book
 * of people they book for (no attnd.io account) and books slots on their behalf.
 * All access is backend-only (the `clients` table has no RLS policies), so every
 * call is gated on the Pro entitlement server-side.
 */
export type Client = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
};

export type ClientBooking = {
  id: string;
  ticket_number: string | null;
  queue_id: string;
  queue_name: string | null;
  slot_start: string | null;
  status: string;
  client_paid: boolean | null;
};

export async function listClients(): Promise<Client[]> {
  const { clients } = await apiFetch<{ clients: Client[] }>('/api/clients');
  return clients;
}

export async function getClient(
  id: string,
): Promise<{ client: Client; tickets: ClientBooking[] }> {
  return apiFetch<{ client: Client; tickets: ClientBooking[] }>(`/api/clients/${id}`);
}

export async function createClient(input: {
  name: string;
  phone?: string;
  email?: string;
  note?: string;
}): Promise<Client> {
  const { client } = await apiFetch<{ client: Client }>('/api/clients', {
    method: 'POST',
    body: input,
  });
  return client;
}

export async function updateClient(
  id: string,
  input: { name?: string; phone?: string; email?: string; note?: string },
): Promise<Client> {
  const { client } = await apiFetch<{ client: Client }>(`/api/clients/${id}`, {
    method: 'PATCH',
    body: input,
  });
  return client;
}

export async function deleteClient(id: string): Promise<void> {
  await apiFetch(`/api/clients/${id}`, { method: 'DELETE' });
}

/** CSV of every booking the pro made on a client's behalf. */
export function exportClientsCsv(): Promise<string> {
  return apiFetchText('/api/clients/export');
}
