import { act, render, waitFor } from '@testing-library/react-native';
import { Redirect } from 'expo-router';
import { AttendanceQueueRedirect } from '@/components/attendance-queue-redirect';
import { attendancePublicHref, attendancePublicOccurrence } from '@/lib/attendance-public-route';
import { getPublicQueueOccurrences, type AttendanceOccurrence } from '@/lib/api/attendance';

jest.mock('expo-router', () => ({ Redirect: jest.fn(() => null) }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/lib/api/attendance', () => ({ getPublicQueueOccurrences: jest.fn() }));
jest.mock('@/components/no-index-head', () => ({ NoIndexHead: () => null }));
jest.mock('@/components/public/public-shell', () => ({
  PublicShell: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/components/public-link', () => ({
  PublicLink: ({ children }: { children: React.ReactNode }) => children,
}));
const now = Date.parse('2026-10-20T10:00:00Z');
const date = (id: string, offset: number, status = 'active') =>
  ({
    id,
    status,
    startsAt: new Date(now + offset * 3_600_000).toISOString(),
    endsAt: new Date(now + (offset + 1) * 3_600_000).toISOString(),
  }) as AttendanceOccurrence;
beforeEach(() => jest.clearAllMocks());

it('resolves the closest active date without mutating the list or selecting a cancelled date', () => {
  const dates = [
    date('later', 10),
    date('cancelled', 1, 'cancelled'),
    date('next', 2),
    date('past', -2),
  ];
  expect(attendancePublicOccurrence(dates, now)?.id).toBe('next');
  expect(dates[0].id).toBe('later');
});
it('retains access to the most recent historical date when no active date remains', () => {
  expect(
    attendancePublicOccurrence([date('old', -20), date('recent', -2, 'closed')], now)?.id,
  ).toBe('recent');
  expect(attendancePublicOccurrence([], now)).toBeNull();
  expect(attendancePublicOccurrence([{ ...date('bad', 2), startsAt: 'invalid' }], now)).toBeNull();
});
it('uses the requested locale and returns an event address rather than a queue address', async () => {
  jest.mocked(getPublicQueueOccurrences).mockResolvedValue([date('event', -2)]);
  expect(await attendancePublicHref('series', 'es')).toBe('/es/events/event');
  expect(getPublicQueueOccurrences).toHaveBeenCalledWith('series', 'es');
});
it('redirects a legacy attendance URL directly to the real event', async () => {
  jest.mocked(getPublicQueueOccurrences).mockResolvedValue([date('event', -2)]);
  const view = await render(<AttendanceQueueRedirect queueId="series" locale="es" />);
  await waitFor(() =>
    expect(Redirect).toHaveBeenCalledWith(
      expect.objectContaining({ href: '/es/events/event' }),
      undefined,
    ),
  );
  expect(view.queryByText('queue.bookNow')).toBeNull();
});
it('offers browse when the series has no date, without inventing an event or a booking screen', async () => {
  jest.mocked(getPublicQueueOccurrences).mockResolvedValue([]);
  const view = await render(<AttendanceQueueRedirect queueId="empty" locale="en" />);
  await view.findByText('attendance.dates.empty');
  expect(view.getByText('browse.title')).toBeTruthy();
  expect(Redirect).not.toHaveBeenCalled();
});
it('ignores an old date lookup after navigation changes the series', async () => {
  let finish!: (rows: AttendanceOccurrence[]) => void;
  jest
    .mocked(getPublicQueueOccurrences)
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce([date('new-event', -2)]);
  const view = await render(<AttendanceQueueRedirect queueId="old" locale="en" />);
  await view.rerender(<AttendanceQueueRedirect queueId="new" locale="es" />);
  await waitFor(() =>
    expect(Redirect).toHaveBeenLastCalledWith(
      expect.objectContaining({ href: '/es/events/new-event' }),
      undefined,
    ),
  );
  await act(async () => finish([date('old-event', -2)]));
  expect(
    jest.mocked(Redirect).mock.calls.every(([props]) => props.href === '/es/events/new-event'),
  ).toBe(true);
});
