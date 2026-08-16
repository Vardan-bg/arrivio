import { apiFetch } from '@/lib/api-client';
import type { PendingInvitation } from '@/lib/api/operators';

export type { PendingInvitation };

export async function getMyPendingInvitations(): Promise<PendingInvitation[]> {
  const { invitations } = await apiFetch<{ invitations: PendingInvitation[] }>('/api/invitations/mine');
  return invitations;
}

export async function checkQueueInvitation(email: string, queueId: string): Promise<boolean> {
  const { invited } = await apiFetch<{ invited: boolean }>(
    `/api/invitations/check?email=${encodeURIComponent(email)}&queueId=${encodeURIComponent(queueId)}`,
  );
  return invited;
}

export async function redeemInvitation(token: string): Promise<'ok' | 'error'> {
  try {
    await apiFetch('/api/invitations/redeem', {
      method: 'POST',
      body: { token },
    });
    return 'ok';
  } catch {
    return 'error';
  }
}