/** A cancelled RSVP may still be shown for history, but never as a live pass. */
export function isActiveRegistration(status: string | null | undefined): boolean {
  return status !== 'cancelled';
}

/** QR/recovery credentials are only useful while the registration is live. */
export function showRegistrationCredentials(
  canRsvp: boolean,
  status: string | null | undefined,
): boolean {
  return canRsvp && isActiveRegistration(status);
}
