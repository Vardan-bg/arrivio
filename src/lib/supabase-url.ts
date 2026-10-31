import { devWebOrigin } from '@/lib/api-url';

/**
 * Supabase origin. Development web served by the local dev proxy uses the page
 * origin (the proxy routes `/rest`, `/storage`, `/auth` on the same host), so
 * the same bundle works at `attnd.io` and `pc.tail...`. Native/production use
 * the configured origin. `supabase-js` appends `/rest/v1`, `/storage/v1`, …;
 * the proxy strips nothing, it simply routes those paths.
 */
const configured = process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');

export const SUPABASE_URL = devWebOrigin() ?? configured;
