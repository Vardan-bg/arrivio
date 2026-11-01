import { analyticsPath, ratePercent } from '@/lib/api/analytics';
import { getQueueIdByPublicCode } from '@/lib/api/queues';
import { queueShortUrl } from '@/lib/public-url';

jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn() } }));
const from = jest.requireMock('@/lib/supabase').supabase.from as jest.Mock;

function queryChain() {
  const query: Record<string, jest.Mock> = {};
  for (const method of ['select', 'eq', 'maybeSingle']) query[method] = jest.fn(() => query);
  from.mockReturnValue(query);
  return query;
}

describe('analytics report scope', () => {
  it('routes the organization and account reports to their own endpoints', () => {
    expect(analyticsPath({ kind: 'org', id: 'org-1' }, 'free', '30d')).toBe(
      '/api/orgs/org-1/analytics/free?period=30d',
    );
    expect(analyticsPath({ kind: 'org', id: 'org-1' }, 'premium', 'all')).toBe(
      '/api/orgs/org-1/analytics/premium?period=all',
    );
    expect(analyticsPath({ kind: 'account' }, 'free', '7d')).toBe(
      '/api/account/analytics/free?period=7d',
    );
    expect(analyticsPath({ kind: 'account' }, 'premium', '24h')).toBe(
      '/api/account/analytics/premium?period=24h',
    );
  });

  it('renders backend ratios as whole percentages', () => {
    expect(ratePercent(0)).toBe(0);
    expect(ratePercent(0.5)).toBe(50);
    expect(ratePercent(0.333)).toBe(33);
    expect(ratePercent(1)).toBe(100);
  });
});

describe('short public queue alias', () => {
  it('resolves a normalized alias through the content view', async () => {
    const query = queryChain();
    query.maybeSingle.mockResolvedValue({ data: { id: 'queue-id' }, error: null });
    await expect(getQueueIdByPublicCode(' Q-ABCDEF123456 ')).resolves.toBe('queue-id');
    expect(from).toHaveBeenCalledWith('queues_with_content');
    expect(query.eq).toHaveBeenCalledWith('public_code', 'q-abcdef123456');
  });

  it('does not query for a malformed alias', async () => {
    from.mockClear();
    await expect(getQueueIdByPublicCode('../../etc/passwd')).resolves.toBeNull();
    expect(from).not.toHaveBeenCalled();
  });

  it('builds a localized short URL for copied/printed links', () => {
    expect(queueShortUrl('q-abcdef123456', 'es')).toMatch(/\/es\/q\/q-abcdef123456$/);
  });
});
