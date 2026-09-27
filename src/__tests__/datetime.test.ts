import { formatDateTime } from '@/lib/datetime';

describe('formatDateTime', () => {
  it('drops the seconds from the time', () => {
    const out = formatDateTime(new Date(2026, 9, 1, 9, 5, 30));
    expect(out).not.toMatch(/:\d{2}:\d{2}/);
  });

  it('keeps the date and the hour:minute', () => {
    const out = formatDateTime(new Date(2026, 9, 1, 9, 5));
    expect(out).toContain('2026');
    expect(out).toMatch(/9:05|09:05/);
  });

  it('accepts an ISO string', () => {
    expect(formatDateTime('2026-10-01T09:05:00.000Z')).toContain('2026');
  });
});
