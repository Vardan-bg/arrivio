import { act, render } from '@testing-library/react-native';

import { WatchesList } from '@/components/watches-list';

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  // Focus effects behave like a mount effect in tests.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useFocusEffect: (cb: () => void | (() => void)) => require('react').useEffect(cb, [cb]),
}));

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

jest.mock('@/lib/api/freed-slots', () => ({
  listMyWatches: jest.fn(),
  listMyOffers: jest.fn(),
  claimFreedSlot: jest.fn(),
  declineFreedSlot: jest.fn(),
  removeSlotWatch: jest.fn(),
}));

const api = () => jest.requireMock('@/lib/api/freed-slots');

describe('WatchesList (alerts tab)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    api().listMyWatches.mockResolvedValue({ watches: [], quota: { used: 0, limit: 3 } });
    api().listMyOffers.mockResolvedValue([]);
  });
  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it('re-reads alerts on focus and keeps polling while focused', async () => {
    await render(<WatchesList />);
    await act(async () => {
      await Promise.resolve();
    });
    const afterFocus = api().listMyOffers.mock.calls.length;
    expect(afterFocus).toBeGreaterThan(0);

    await act(async () => {
      jest.advanceTimersByTime(10_000);
    });
    expect(api().listMyOffers.mock.calls.length).toBeGreaterThan(afterFocus);
  });

  it('renders a pending offer with its claim actions', async () => {
    api().listMyOffers.mockResolvedValue([
      {
        id: 'offer-1',
        queue_id: 'q1',
        slot_start: '2026-09-28T08:00:00.000Z',
        expires_at: '2026-09-28T08:20:00.000Z',
        queue_name: 'Pending offer',
      },
    ]);
    const { findByText } = await render(<WatchesList />);
    expect(await findByText('Pending offer')).toBeTruthy();
    expect(await findByText('freedSlots.claim')).toBeTruthy();
    expect(await findByText('freedSlots.decline')).toBeTruthy();
  });
});
