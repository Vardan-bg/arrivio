/**
 * Platform fee calculation. Keep in sync with src/lib/payment/fees.ts until
 * the client stops calculating fees entirely.
 */
export function calculateFeesStatic(
  ticketPrice: number,
  commissionRate: number,
  flatFee: number,
): { platformFee: number; orgPayout: number } {
  const percentage = ticketPrice * commissionRate;
  const platformFee = Math.round((percentage + flatFee) * 100) / 100;
  const orgPayout = Math.round((ticketPrice - platformFee) * 100) / 100;
  return { platformFee, orgPayout };
}
