import type { checkIn } from './attendance';
type Admission = Extract<Awaited<ReturnType<typeof checkIn>>, { ok: true }>;

/** Keep staff and paired-terminal admission integrations on the same contract. */
export function attendanceCheckInWebhookData(
  result: Admission,
  method: 'qr' | 'recovery_code' | 'manual',
) {
  return {
    registrationId: result.registration.id,
    name: result.registration.guestName,
    email: result.registration.guestEmail,
    checkedInAt: result.registration.checkedInAt,
    operationId: result.operationId,
    method,
  };
}
