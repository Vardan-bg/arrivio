import { supabase } from '@/lib/supabase';

export type FeeBreakdown = {
  ticketPrice: number;
  commissionRate: number;
  flatFee: number;
  platformFee: number;
  orgPayout: number;
  currency: string;
};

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

export async function getOrgCommissionRates(
  orgId: string,
): Promise<{ commissionRate: number; flatFee: number }> {
  const { data } = await supabase
    .from('organizations')
    .select('commission_rate, flat_fee')
    .eq('id', orgId)
    .single();
  return {
    commissionRate: data?.commission_rate ?? 0.03,
    flatFee: data?.flat_fee ?? 0.5,
  };
}

export async function calculateFees(
  ticketPrice: number,
  currency: string,
  orgId: string,
): Promise<FeeBreakdown> {
  const { commissionRate, flatFee } = await getOrgCommissionRates(orgId);
  const { platformFee, orgPayout } = calculateFeesStatic(ticketPrice, commissionRate, flatFee);
  return {
    ticketPrice,
    commissionRate,
    flatFee,
    platformFee,
    orgPayout,
    currency,
  };
}
