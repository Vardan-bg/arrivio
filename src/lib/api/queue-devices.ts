import { apiFetch } from '@/lib/api-client';
export type DeviceScope = 'terminal' | 'display';
export type PairedDevice = {
  id: string;
  name: string;
  scope: DeviceScope;
  created_at: string;
  expires_at: string;
  last_seen_at: string | null;
  revoked_at: string | null;
};
export type DeviceSnapshot = {
  queueId: string;
  queueName: string;
  mode: string;
  scope: DeviceScope;
  status: string;
  autoPrint?: boolean;
  scannerEnabled?: boolean;
  tickets?: { ticket_number: string; status: string }[];
  occurrences?: { id: string; starts_at: string; ends_at: string }[];
  services?: { id: string; name: string }[];
};
export const startDevicePairing = (scope: DeviceScope) =>
  apiFetch<{ code: string; pairingToken: string; expiresAt: string }>('/api/device-pairings', {
    method: 'POST',
    token: null,
    body: { scope },
  });
export const exchangeDevicePairing = (pairingToken: string) =>
  apiFetch<{ pending?: boolean; sessionToken?: string; expiresAt?: string }>(
    '/api/device-pairings/exchange',
    { method: 'POST', token: null, body: { pairingToken } },
  );
export const approveDevicePairing = (id: string, code: string, name: string, scope: DeviceScope) =>
  apiFetch(`/api/queues/${id}/device-pairings`, { method: 'POST', body: { code, name, scope } });
export const getPairedDevices = (id: string) =>
  apiFetch<{ sessions: PairedDevice[] }>(`/api/queues/${id}/device-sessions`);
export const revokePairedDevice = (id: string, sessionId: string) =>
  apiFetch(`/api/queues/${id}/device-sessions/${sessionId}`, { method: 'DELETE' });
export const getDeviceSnapshot = (token: string) =>
  apiFetch<DeviceSnapshot>('/api/device-session', { token });
export const deviceCheckIn = (
  token: string,
  input: { code?: string; occurrenceId?: string; qrSecret?: string; operationId?: string },
) =>
  apiFetch<{ admitted: boolean; number: string; attendeeName?: string; duplicate?: boolean }>(
    '/api/device-session/check-in',
    { token, method: 'POST', body: input },
  );
export const deviceWalkIn = (token: string, serviceId: string, operationKey: string) =>
  apiFetch<{ admitted: boolean; number: string; duplicate: boolean }>(
    '/api/device-session/walk-in',
    { token, method: 'POST', body: { serviceId, operationKey } },
  );
