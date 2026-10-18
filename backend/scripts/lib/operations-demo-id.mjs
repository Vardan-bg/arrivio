import { createHash } from 'node:crypto';
// Stable local-only identifiers. Never change the namespace for an existing demo.
export function whatIfId(key) {
  const bytes = createHash('sha256').update(`arrivio-local-what-if-v1:${key}`).digest();
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
