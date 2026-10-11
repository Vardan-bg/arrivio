import { config } from '../config';

/**
 * Upload (or overwrite) an object in a public Storage bucket via the Storage
 * REST API using the service role key. The backend bypasses Storage RLS by
 * design (like the DB), so no write policies exist on these buckets.
 */
export async function uploadPublicObject(
  bucket: string,
  path: string,
  body: string,
  opts: { contentType: string; cacheControl?: string },
): Promise<void> {
  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) {
    throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are required to publish files');
  }
  const res = await fetch(`${config.supabaseUrl}/storage/v1/object/${bucket}/${path}`, {
    method: 'POST',
    headers: {
      apikey: config.supabaseServiceRoleKey,
      authorization: `Bearer ${config.supabaseServiceRoleKey}`,
      'content-type': opts.contentType,
      'x-upsert': 'true',
      ...(opts.cacheControl ? { 'cache-control': opts.cacheControl } : {}),
    },
    body,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Storage upload failed (${res.status}): ${text}`);
  }
}
