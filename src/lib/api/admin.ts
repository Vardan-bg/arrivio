import { apiFetch } from '@/lib/api-client';

export type AdminSupportBotSettings = { enabled: boolean; configured: boolean };
export const getAdminSupportBotSettings = () =>
  apiFetch<AdminSupportBotSettings>('/api/admin/support-bot/settings');
export const setAdminSupportBotsEnabled = (enabled: boolean) =>
  apiFetch<AdminSupportBotSettings>('/api/admin/support-bot/settings', {
    method: 'PATCH',
    body: { enabled },
  });

/**
 * Platform operations console API. Admin-only (`profiles.is_admin`) on the
 * backend; the screen redirects non-admins before calling anything.
 */

export type AdminSeriesPoint = {
  date: string;
  users: number;
  orgs: number;
  queues: number;
  bookings: number;
  rsvps: number;
};

export type AdminTotals = {
  users: number;
  orgs: number;
  queues: number;
  active_queues: number;
  bookings_7d: number;
  bookings_30d: number;
  rsvps_7d: number;
  rsvps_30d: number;
};

export type AdminSignals = {
  stuck_payments: number;
  failed_notifications: number;
  notification_backlog: number;
  email_failures: number;
  unstaffed_queues: number;
};

export type AdminSubscriptionRow = {
  plan_id: string;
  kind: string;
  name: string;
  total: number;
  active: number;
};

export type AdminDashboard = {
  days: number;
  series: AdminSeriesPoint[];
  totals: AdminTotals;
  signals: AdminSignals;
  subscriptions: AdminSubscriptionRow[];
};

export async function getAdminDashboard(days = 30): Promise<AdminDashboard> {
  return apiFetch<AdminDashboard>(`/api/admin/dashboard?days=${days}`);
}

export type AdminHealthCheck = {
  name: string;
  status: string;
  lastPing?: string | null;
  lastCheckAt?: string | null;
  updatedAt?: string | null;
};

export type AdminHealthService = {
  id: string;
  name: string;
  status: string;
  code?: string;
  checks: AdminHealthCheck[];
  unresolvedReturned?: number;
  unresolvedLimitReached?: boolean;
  expiresAt?: string;
  domainStatus?: string;
  projectStatus?: string;
  latestDeploymentStatus?: string;
  latestDeploymentAt?: string | null;
  usageCheckedAt?: string | null;
  usage?: {
    metric: AdminHealthUsageMetric;
    used: number;
    limit: number;
    unit: string;
    period: string;
    estimated: boolean;
  }[];
  details?: { metric: string; value: number; unit: string }[];
};

export type AdminHealthUsageMetric =
  | 'r2Storage'
  | 'r2ClassA'
  | 'r2ClassB'
  | 'pagesBuilds'
  | 'resendMonthlyEmails'
  | 'resendDailyEmails'
  | 'sentryLogBytes'
  | 'healthchecksChecks'
  | 'uptimeRobotMonitors';

export type AdminHealthReport = {
  generatedAt: string | null;
  stale: boolean;
  host?: {
    diskFreeBytes: number;
    diskTotalBytes: number;
    memoryFreeBytes: number;
    memoryTotalBytes: number;
    cpuLoad1: number;
    cpuCount: number;
    uptimeSeconds: number;
  };
  backup?: {
    ok: boolean;
    lastSuccessAt: string | null;
    repositoryBytes: number | null;
  };
  r2StorageBytes?: number;
  history: {
    at: string;
    diskFreeBytes: number | null;
    diskTotalBytes: number | null;
    memoryFreeBytes: number | null;
    memoryTotalBytes: number | null;
    cpuLoad1: number | null;
    repositoryBytes: number | null;
    r2StorageBytes: number | null;
    usage?: Partial<Record<AdminHealthUsageMetric, number>>;
  }[];
  services: AdminHealthService[];
};

export async function getAdminHealth(): Promise<AdminHealthReport> {
  return apiFetch<AdminHealthReport>('/api/admin/health');
}

export type AdminUserRow = {
  id: string;
  email: string;
  created_at: string;
  first_name: string | null;
  last_name: string | null;
  locale: string | null;
  is_admin: boolean | null;
  is_reviewer: boolean | null;
  is_queue_owner: boolean | null;
  is_operator: boolean | null;
  location_country_code: string | null;
  location_area: string | null;
  payment_country_code: string | null;
  payment_country_source: 'ameria' | 'mock' | 'admin' | null;
  ticket_count: number;
  active_tickets: number;
  org_name: string | null;
};

export type AdminUserQuery = { q?: string; limit?: number; offset?: number };

export async function getAdminUsers(query: AdminUserQuery = {}): Promise<{
  users: AdminUserRow[];
  total: number;
}> {
  const params: string[] = [];
  if (query.q) params.push(`q=${encodeURIComponent(query.q)}`);
  if (query.limit != null) params.push(`limit=${query.limit}`);
  if (query.offset != null) params.push(`offset=${query.offset}`);
  const qs = params.length ? `?${params.join('&')}` : '';
  return apiFetch<{ users: AdminUserRow[]; total: number }>(`/api/admin/users${qs}`);
}

export type AdminQueueRow = {
  id: string;
  name: string;
  mode: string;
  status: string;
  visibility: string;
  created_at: string;
  city: string | null;
  owner_email: string;
  active_tickets: number;
  staffed: boolean;
};

export type AdminQueueQuery = { status?: string; q?: string; limit?: number; offset?: number };

export async function getAdminQueues(query: AdminQueueQuery = {}): Promise<{
  queues: AdminQueueRow[];
  total: number;
}> {
  const params: string[] = [];
  if (query.status) params.push(`status=${encodeURIComponent(query.status)}`);
  if (query.q) params.push(`q=${encodeURIComponent(query.q)}`);
  if (query.limit != null) params.push(`limit=${query.limit}`);
  if (query.offset != null) params.push(`offset=${query.offset}`);
  const qs = params.length ? `?${params.join('&')}` : '';
  return apiFetch<{ queues: AdminQueueRow[]; total: number }>(`/api/admin/queues${qs}`);
}

export type AdminPromoCampaign = {
  id: string;
  label: string;
  kind: 'owner' | 'consumer';
  plan_id: string;
  plan_name: string;
  delay_days: number;
  duration_days: number;
  title: string | null;
  body: string | null;
  enabled: boolean;
  created_at: string;
  updated_at: string;
  granted_count: number;
  pending_count: number;
};

/** Write responses return the row only; counts/name come from the list call. */
export type AdminPromoCampaignBase = Omit<
  AdminPromoCampaign,
  'plan_name' | 'granted_count' | 'pending_count'
>;

export type AdminPromoInput = {
  label: string;
  kind: 'owner' | 'consumer';
  planId: string;
  delayDays: number;
  durationDays: number;
  title?: string | null;
  body?: string | null;
  enabled?: boolean;
};

export async function getAdminPromotions(): Promise<AdminPromoCampaign[]> {
  const { campaigns } = await apiFetch<{ campaigns: AdminPromoCampaign[] }>(
    '/api/admin/promotions',
  );
  return campaigns;
}

export async function createAdminPromotion(
  input: AdminPromoInput,
): Promise<AdminPromoCampaignBase> {
  const { campaign } = await apiFetch<{ campaign: AdminPromoCampaignBase }>(
    '/api/admin/promotions',
    { method: 'POST', body: input },
  );
  return campaign;
}

export async function updateAdminPromotion(
  id: string,
  input: Partial<AdminPromoInput>,
): Promise<AdminPromoCampaignBase> {
  const { campaign } = await apiFetch<{ campaign: AdminPromoCampaignBase }>(
    `/api/admin/promotions/${id}`,
    { method: 'PATCH', body: input },
  );
  return campaign;
}

export async function deleteAdminPromotion(id: string): Promise<void> {
  await apiFetch<{ success: boolean }>(`/api/admin/promotions/${id}`, { method: 'DELETE' });
}

/** Country evidence only: the payment provider does not supply a billing address. */
export type AdminUserPayments = {
  user: { id: string; email: string | null };
  location: {
    country_code: string;
    city: string | null;
    source: 'manual' | 'gps' | 'ip';
    updated_at: string;
  } | null;
  bankCountry: {
    country_code: string;
    source: 'ameria' | 'mock' | 'admin';
    verified_at: string;
  } | null;
  lastCountryChange?: {
    previous_country_code: string | null;
    country_code: string;
    reason: string;
    changed_at: string;
  } | null;
  payments: AdminPaymentRow[];
  total: number;
};
export type AdminPaymentRow = {
  id: string;
  order_id: number;
  plan_name: string | null;
  kind: string | null;
  status: 'pending' | 'processing' | 'authorized' | 'completed' | 'failed';
  payment_flow: 'single' | 'two_step';
  agreed_amount: number;
  authorized_amount: number | null;
  currency: string;
  selected_country: string | null;
  issuer_country: string | null;
  created_at: string;
  expires_at: string | null;
  capture_requested_at: string | null;
  cancel_requested_at: string | null;
  refund_requested_at: string | null;
  confirmed_at: string | null;
  released_at: string | null;
};
export function getAdminUserPayments(userId: string, offset = 0, limit = 10) {
  return apiFetch<AdminUserPayments>(
    `/api/admin/users/${encodeURIComponent(userId)}/payments?limit=${limit}&offset=${offset}`,
  );
}

export function updateAdminUserPaymentCountry(
  userId: string,
  input: { countryCode: string; expectedCountryCode: string | null; reason: string },
) {
  return apiFetch<{ bankCountry: NonNullable<AdminUserPayments['bankCountry']>; changed: boolean }>(
    `/api/admin/users/${encodeURIComponent(userId)}/payment-country`,
    { method: 'PATCH', body: input },
  );
}

export type AdminPricingBand = {
  id: string;
  label: string;
  coefficient: number;
  isDefault: boolean;
  sortOrder: number;
};

export type AdminPricingOverride = {
  id: string;
  planId: string;
  countryCode: string | null;
  amount: number;
  label: string | null;
  startsAt: string | null;
  endsAt: string | null;
  enabled: boolean;
};

export type AdminPricingDiscount = {
  id: string;
  code: string;
  label: string | null;
  kind: 'percent' | 'amount';
  value: number;
  planId: string | null;
  subscriptionKind: 'owner' | 'consumer' | null;
  countryCodes: string[];
  startsAt: string | null;
  endsAt: string | null;
  maxRedemptions: number | null;
  priority: number;
  enabled: boolean;
  redemptions: number;
  createdAt: string;
};

export type AdminPricing = {
  version: string;
  discountsEnabled: boolean;
  bands: AdminPricingBand[];
  countryBands: Record<string, string>;
  overrides: AdminPricingOverride[];
  discounts: AdminPricingDiscount[];
  plans: { id: string; name: string; kind: string; price_monthly: number | string }[];
};

export function getAdminPricing() {
  return apiFetch<AdminPricing>('/api/admin/pricing');
}

export function saveAdminPricingBands(input: {
  bands: AdminPricingBand[];
  countryBands: Record<string, string>;
}) {
  return apiFetch<{ ok: boolean; version: string }>('/api/admin/pricing/bands', {
    method: 'PUT',
    body: input,
  });
}

export function createAdminPricingOverride(input: Record<string, unknown>) {
  return apiFetch<{ id: string }>('/api/admin/pricing/overrides', {
    method: 'POST',
    body: input,
  });
}

export function updateAdminPricingOverride(id: string, input: Record<string, unknown>) {
  return apiFetch<{ ok: boolean }>(`/api/admin/pricing/overrides/${id}`, {
    method: 'PATCH',
    body: input,
  });
}

export function deleteAdminPricingOverride(id: string) {
  return apiFetch<{ ok: boolean }>(`/api/admin/pricing/overrides/${id}`, { method: 'DELETE' });
}

export function updateAdminPricingConfig(input: { discountsEnabled: boolean }) {
  return apiFetch<{ ok: boolean; version: string }>('/api/admin/pricing/config', {
    method: 'PATCH',
    body: input,
  });
}

export function createAdminPricingDiscount(input: Record<string, unknown>) {
  return apiFetch<{ id: string }>('/api/admin/pricing/discounts', {
    method: 'POST',
    body: input,
  });
}

export function updateAdminPricingDiscount(id: string, input: Record<string, unknown>) {
  return apiFetch<{ ok: boolean }>(`/api/admin/pricing/discounts/${id}`, {
    method: 'PATCH',
    body: input,
  });
}

export function deleteAdminPricingDiscount(id: string) {
  return apiFetch<{ ok: boolean }>(`/api/admin/pricing/discounts/${id}`, { method: 'DELETE' });
}

export function saveAdminPricingPlans(plans: { id: string; priceMonthly: number }[]) {
  return apiFetch<{ ok: boolean; version: string }>('/api/admin/pricing/plans', {
    method: 'PUT',
    body: { plans },
  });
}
