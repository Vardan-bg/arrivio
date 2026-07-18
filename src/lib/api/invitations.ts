import { supabase } from '@/lib/supabase';

export type PendingInvitation = {
  id: string;
  queue_id: string;
  queue_name: string;
  org_name: string;
  invited_by_name: string;
  token: string;
  created_at: string;
};

export async function getMyPendingInvitations(): Promise<PendingInvitation[]> {
  const { data: user } = await supabase.auth.getUser();
  const email = user.user?.email;
  if (!email) return [];

  const { data } = await (supabase.rpc as any)('get_pending_invitations', {
    p_email: email,
  });
  return (data ?? []) as PendingInvitation[];
}

export async function checkQueueInvitation(email: string, queueId: string): Promise<boolean> {
  const { data } = await (supabase.rpc as any)('check_queue_invitation', {
    p_email: email,
    p_queue_id: queueId,
  });
  return !!data;
}

export async function redeemInvitation(token: string): Promise<'ok' | 'error'> {
  const { error } = await (supabase.rpc as any)('redeem_invitation', {
    p_token: token,
  });
  return error ? 'error' : 'ok';
}
