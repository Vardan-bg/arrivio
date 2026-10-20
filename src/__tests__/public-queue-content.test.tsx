import { act, fireEvent, render } from '@testing-library/react-native';
import QueueScreen from '@/app/[locale]/queues/[id]';
import { getQueueById } from '@/lib/api/queues';
import type { Queue } from '@/types/entities';
jest.mock('react-i18next', () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

let mockUser: { id: string } | null = null;
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: { push: (...args: unknown[]) => mockPush(...args) },
  useLocalSearchParams: () => ({ id: 'q1', locale: 'en' }),
  useFocusEffect: (callback: () => void) => {
    const React = jest.requireActual('react');
    React.useEffect(callback, [callback]);
  },
}));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/hooks/use-queue-tickets-realtime', () => ({
  useQueueTicketsRealtime: () => ({ tickets: [], loading: false, refresh: jest.fn() }),
}));
jest.mock('@/lib/api/queues', () => ({ getQueueById: jest.fn() }));
jest.mock('@/lib/api/attendance', () => ({
  getPublicQueueOccurrences: jest.fn().mockResolvedValue([]),
}));
jest.mock('@/lib/api/tickets', () => ({
  cancelTicket: jest.fn(),
  extendCheckInDeadline: jest.fn(),
}));
jest.mock('@/lib/push', () => ({ registerForPush: jest.fn() }));
jest.mock('@/components/qr-code', () => ({ QRCodeDisplay: () => null }));
jest.mock('@/components/public/entity-seo', () => ({ EntitySeo: () => null }));
jest.mock('@/components/public/public-shell', () => ({
  PublicShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('@/components/public-link', () => ({
  PublicLink: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('@/components/refreshable', () => ({
  RefreshableScrollView: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('@/lib/public/entities', () => ({
  localizeByName: () => ({ name: 'Queue', description: 'Authored description' }),
  readInitial: () => ({
    default_locale: 'en',
    queue_translations: [],
    working_hours: { mon: { enabled: true, start: '09:00', end: '17:00' } },
  }),
}));

describe('public queue content before and after live data loads', () => {
  it.each(['queue', 'booking'] as const)(
    'keeps content for anonymous and signed-in visitors in %s mode',
    async (mode) => {
      for (const signedIn of [false, true]) {
        mockUser = signedIn ? { id: 'user1' } : null;
        let resolve!: (value: Queue) => void;
        jest.mocked(getQueueById).mockReturnValue(
          new Promise((done) => {
            resolve = done;
          }),
        );
        const screen = await render(<QueueScreen />);
        expect(screen.getByText('Authored description')).toBeTruthy();
        expect(screen.getByText(/09:00.*17:00/)).toBeTruthy();
        await act(async () =>
          resolve({
            id: 'q1',
            name: 'Queue',
            description: 'Authored description',
            mode,
            status: 'active',
            is_paid: true,
            ticket_price: 12,
            currency: 'USD',
            working_hours: { mon: { enabled: true, start: '09:00', end: '17:00' } },
          } as unknown as Queue),
        );
        expect(screen.getByText('Authored description')).toBeTruthy();
        expect(screen.getByText(/09:00.*17:00/)).toBeTruthy();
        await screen.findByText('queue.bookNow');
        await fireEvent.press(screen.getByText('queue.bookNow'));
        expect(mockPush).toHaveBeenCalledWith(expect.stringContaining('/queues/q1/book'));
        await screen.unmount();
      }
    },
  );
  it('never shows attendance content or booking actions on the queue route', async () => {
    jest
      .mocked(getQueueById)
      .mockResolvedValue({ id: 'q1', mode: 'attendance', name: 'Event' } as Queue);
    const screen = await render(<QueueScreen />);
    await screen.findByText('attendance.dates.empty');
    expect(screen.queryByText('Authored description')).toBeNull();
    expect(screen.queryByText('queue.bookNow')).toBeNull();
    expect(screen.queryByText('Event')).toBeNull();
    await screen.unmount();
  });
});
