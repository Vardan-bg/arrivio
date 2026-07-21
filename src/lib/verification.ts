import { supabase } from '@/lib/supabase';

export type VerificationMethod = 'qr' | 'geolocation' | 'otp' | 'none';

export type TicketVerificationPayload = {
  ticketId: string;
  queueId: string;
  confirmationCode: string;
  issuedAt: string;
};

export function buildQrPayload(ticketId: string, queueId: string, code: string): string {
  const payload: TicketVerificationPayload = {
    ticketId,
    queueId,
    confirmationCode: code,
    issuedAt: new Date().toISOString(),
  };
  return JSON.stringify(payload);
}

export function parseQrPayload(data: string): TicketVerificationPayload | null {
  try {
    const parsed = JSON.parse(data) as TicketVerificationPayload;
    if (parsed.ticketId && parsed.queueId && parsed.confirmationCode) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function isWithinGeoRadius(
  ticketLat: number,
  ticketLng: number,
  userLat: number,
  userLng: number,
  radiusMeters = 100,
): boolean {
  const R = 6371e3;
  const dLat = ((userLat - ticketLat) * Math.PI) / 180;
  const dLng = ((userLng - ticketLng) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((ticketLat * Math.PI) / 180) * Math.cos((userLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c <= radiusMeters;
}

export function generateOtp(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export async function verifyOtp(
  ticketId: string,
  otp: string,
): Promise<{ valid: boolean; message: string }> {
  const { data: ticket } = await supabase
    .from('tickets')
    .select('confirmation_code')
    .eq('id', ticketId)
    .single();

  if (!ticket) return { valid: false, message: 'Ticket not found' };
  return {
    valid: ticket.confirmation_code === otp,
    message: ticket.confirmation_code === otp ? 'Verified' : 'Code mismatch',
  };
}

export function verificationMethodLabel(method: VerificationMethod): string {
  const labels: Record<VerificationMethod, string> = {
    qr: 'QR Code',
    geolocation: 'Geo Check-in',
    otp: 'One-Time PIN',
    none: 'None',
  };
  return labels[method];
}
