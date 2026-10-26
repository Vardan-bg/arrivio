import { sql } from '../db';

/** A private random bearer token, never an email, public account ID or model input. */
export async function supportChatIdentity(
  userId: string,
  websiteId: string,
): Promise<{ token: string; email: string | null }> {
  await sql`insert into support_chat_identities (user_id, website_id)
    values (${userId}, ${websiteId}) on conflict (user_id, website_id) do nothing`;
  const [identity] = await sql`select identity.token, account.email
    from support_chat_identities identity join auth.users account on account.id=identity.user_id
    where identity.user_id=${userId} and identity.website_id=${websiteId}`;
  return { token: identity.token, email: identity.email };
}
