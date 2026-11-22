import { act, render } from '@testing-library/react-native';

import { WatchesList } from '@/components/watches-list';

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  usePathname: () => '/user/watches',
  // Focus effects behave like a mount effect in tests.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useFocusEffect: (cb: () => void | (() => void)) => require('react').useEffect(cb, [cb]),
}));

jest.mock('@/contexts/auth', () => ({ useAuth: () => ({ user: { id: 'test-user' } }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

jest.mock('@/lib/api/freed-slots', () => ({
  listMyWatches: jest.fn(),
  removeSlotWatch: jest.fn(),
}));

jest.mock('@/lib/api/account', () => ({ getAccountSubscription: jest.fn() }));

const api = () => jest.requireMock('@/lib/api/freed-slots');
const accountApi = () => jest.requireMock('@/lib/api/account');

describe('WatchesList (alerts tab)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    api().listMyWatches.mockResolvedValue({ watches: [], quota: { used: 0, limit: 3 } });
    api().removeSlotWatch.mockResolvedValue(undefined);
    accountApi().getAccountSubscription.mockResolvedValue({
      subscription: null,
      features: { freed_slots: true },
    });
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
    const afterFocus = api().listMyWatches.mock.calls.length;
    expect(afterFocus).toBeGreaterThan(0);

    await act(async () => {
      jest.advanceTimersByTime(10_000);
    });
    expect(api().listMyWatches.mock.calls.length).toBeGreaterThan(afterFocus);
  });

  it('shows View and Remove for each alert', async () => {
    api().listMyWatches.mockResolvedValue({
      watches: [
        {
          id: 'w1',
          queue_id: 'q1',
          queue_name: 'Clinic',
          assignment_id: null,
          assignment_name: null,
          range_start: '2026-09-28T00:00:00.000Z',
          range_end: '2026-09-30T23:59:59.000Z',
          auto_apply: false,
        },
      ],
      quota: { used: 1, limit: 3 },
    });
    const { findByText, getByText, queryByText } = await render(<WatchesList />);

    expect(await findByText('Clinic')).toBeTruthy();
    expect(getByText('freedSlots.view')).toBeTruthy();
    expect(getByText('freedSlots.remove')).toBeTruthy();
    // The separate pending-offer claim card is gone.
    expect(queryByText('freedSlots.openOffers')).toBeNull();
  });

  it('marks found / waiting / missed alerts with the right badge', async () => {
    api().listMyWatches.mockResolvedValue({
      watches: [
        {
          id: 'w1',
          queue_id: 'q1',
          queue_name: 'Clinic',
          assignment_id: null,
          assignment_name: null,
          range_start: '2026-09-28T00:00:00.000Z',
          range_end: '2026-09-30T23:59:59.000Z',
          auto_apply: false,
          active: true,
          missed_at: null,
          offer_id: 'o1',
        },
        {
          id: 'w2',
          queue_id: 'q2',
          queue_name: 'Barber',
          assignment_id: null,
          assignment_name: null,
          range_start: '2026-09-28T00:00:00.000Z',
          range_end: '2026-09-30T23:59:59.000Z',
          auto_apply: false,
          active: true,
          missed_at: null,
          offer_id: null,
        },
        {
          id: 'w3',
          queue_id: 'q3',
          queue_name: 'Dentist',
          assignment_id: null,
          assignment_name: null,
          range_start: '2026-09-28T00:00:00.000Z',
          range_end: '2026-09-30T23:59:59.000Z',
          auto_apply: false,
          active: false,
          missed_at: '2026-09-28T10:00:00.000Z',
          offer_id: null,
        },
      ],
      quota: { used: 2, limit: 3 },
    });
    const { findByTestId } = await render(<WatchesList />);

    expect(await findByTestId('alert-badge-found')).toBeTruthy();
    expect(await findByTestId('alert-badge-waiting')).toBeTruthy();
    expect(await findByTestId('alert-badge-missed')).toBeTruthy();
  });

  it('hides the monthly freed-slot quota from accounts without the Personal feature', async () => {
    accountApi().getAccountSubscription.mockResolvedValue({
      subscription: null,
      features: {},
    });
    const { findByText, getByText, queryByText } = await render(<WatchesList />);

    expect(await findByText('freedSlots.locked')).toBeTruthy();
    expect(getByText('freedSlots.noWatches')).toBeTruthy();
    expect(getByText('alerts.placesHint')).toBeTruthy();
    expect(queryByText(/freedSlots\.quota/)).toBeNull();
  });
});
