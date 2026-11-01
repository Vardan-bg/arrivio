import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import SlotWatchScreen from '@/app/[locale]/queues/[id]/watch';

let mockParams: { id: string; assignment: string; mode?: string } = {
  id: 'q1',
  assignment: 'a1',
  mode: 'edit',
};
let mockWatch: any;
let latestSignal: (() => void) | null = null;

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => false,
    setParams: jest.fn(),
  },
  // Focus effects behave like a mount effect in tests.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useFocusEffect: (cb: () => void | (() => void)) => require('react').useEffect(cb, [cb]),
  useRouter: () => ({ push: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));

jest.mock('react-native-safe-area-context', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native');
  return {
    SafeAreaView: View,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

jest.mock('@/hooks/use-queue-realtime', () => ({
  useQueueRealtimeSignal: jest.fn(),
}));

jest.mock('@/lib/api/queues', () => ({ getQueueById: jest.fn() }));
jest.mock('@/lib/api/queue-assignments', () => ({
  getQueueAssignments: jest.fn(),
  getOrgAssignments: jest.fn(),
}));
jest.mock('@/lib/api/tickets', () => ({ bookTicket: jest.fn() }));
jest.mock('@/lib/api/freed-slots', () => ({
  getSlotWatch: jest.fn(),
  saveSlotWatch: jest.fn(),
  getSlotOccupancy: jest.fn(),
  claimFreedSlot: jest.fn(),
  searchSlots: jest.fn(),
  removeSlotWatch: jest.fn(),
}));

const api = () => jest.requireMock('@/lib/api/freed-slots');

const HOURS = Object.fromEntries(
  ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((d) => [
    d,
    { enabled: true, start: '09:00', end: '17:00' },
  ]),
);

const now = new Date();
const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
const day = (n: number) =>
  new Date(startOfToday.getFullYear(), startOfToday.getMonth(), startOfToday.getDate() + n);
const at = (d: Date, hour: number) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, 0, 0, 0);

/**
 * The watch screen is one page with two states: claim (pick a slot) and edit
 * (adjust the alert's range). These cover the regression where edit passed
 * `singleCell` and saved one slot, and that switching states is reachable.
 */
describe('slot watch screen', () => {
  beforeEach(() => {
    latestSignal = null;
    (
      jest.requireMock('@/hooks/use-queue-realtime').useQueueRealtimeSignal as jest.Mock
    ).mockImplementation((_queueId: string, cb: () => void) => {
      latestSignal = cb;
    });
    mockParams = { id: 'q1', assignment: 'a1', mode: 'edit' };
    const queue = {
      id: 'q1',
      name: 'Clinic',
      working_hours: HOURS,
      slot_duration: 60,
      calendar_horizon: 'month',
      organization_id: null,
    };
    (jest.requireMock('@/lib/api/queues').getQueueById as jest.Mock).mockResolvedValue(queue);
    (
      jest.requireMock('@/lib/api/queue-assignments').getQueueAssignments as jest.Mock
    ).mockResolvedValue([
      { id: 'a1', name: 'Checkup', operator_count: 1, parent_id: null, sort_order: 0 },
    ]);
    (
      jest.requireMock('@/lib/api/queue-assignments').getOrgAssignments as jest.Mock
    ).mockResolvedValue([]);

    mockWatch = {
      id: 'w1',
      queue_id: 'q1',
      assignment_id: 'a1',
      // A three-day, day-granularity watch (midnight → end of day 3).
      range_start: day(1).toISOString(),
      range_end: new Date(day(3).getTime() + 86399999).toISOString(),
      auto_apply: false,
      active: true,
      fulfilled_at: null,
      created_at: new Date().toISOString(),
    };
    api().getSlotWatch.mockResolvedValue({
      watch: mockWatch,
      offers: [],
      quota: { used: 1, limit: 3 },
    });
    api().getSlotOccupancy.mockResolvedValue(
      [1, 2, 3].flatMap((n) =>
        Array.from({ length: 8 }, (_, i) => ({
          slotStart: at(day(n), 9 + i).toISOString(),
          taken: 1,
          capacity: 1,
        })),
      ),
    );
    api().saveSlotWatch.mockResolvedValue(mockWatch);
    api().searchSlots.mockResolvedValue(0);
    api().removeSlotWatch.mockResolvedValue(undefined);
  });
  afterEach(() => jest.clearAllMocks());

  it('preselects the whole watch range in edit mode and saves it back', async () => {
    const { findByText, getByText } = await render(<SlotWatchScreen />);

    // Range editor (not the claim view): the CTA updates the existing alert.
    await findByText('freedSlots.saveFreedAlert');

    await act(async () => {
      fireEvent.press(getByText('freedSlots.saveFreedAlert'));
    });

    expect(api().saveSlotWatch).toHaveBeenCalledTimes(1);
    const [queueId, range] = api().saveSlotWatch.mock.calls[0];
    expect(queueId).toBe('q1');
    expect(range.assignmentId).toBe('a1');
    // Full three-day span: from the first slot of day 1 to the end of the last
    // slot of day 3 — not a single cell.
    expect(new Date(range.start).getTime()).toBe(at(day(1), 9).getTime());
    expect(new Date(range.end).getTime()).toBe(at(day(3), 17).getTime());
  });

  it('disables booking a range and does not save an alert containing open slots', async () => {
    api().getSlotOccupancy.mockResolvedValue([]);
    const ui = await render(<SlotWatchScreen />);
    await ui.findByText('freedSlots.saveFreedAlert');
    expect(ui.getByRole('button', { name: 'freedSlots.chooseSlot' })).toBeDisabled();
    expect(ui.getByRole('button', { name: 'freedSlots.saveFreedAlert' })).toBeDisabled();
    await fireEvent.press(ui.getByText('freedSlots.chooseSlot'));
    await fireEvent.press(ui.getByText('freedSlots.saveFreedAlert'));
    expect(api().saveSlotWatch).not.toHaveBeenCalled();
    expect(jest.requireMock('@/lib/api/tickets').bookTicket).not.toHaveBeenCalled();
  });

  it('claim state shows Remove / Edit and a Book CTA when nothing is locked; Edit switches to Update', async () => {
    api().getSlotOccupancy.mockResolvedValue([]);
    mockParams = { id: 'q1', assignment: 'a1', mode: 'claim' };
    const { findByText, getByText, queryByText } = await render(<SlotWatchScreen />);

    await findByText('freedSlots.pickSlotTitle');
    expect(getByText('freedSlots.remove')).toBeTruthy();
    expect(getByText('common.edit')).toBeTruthy();
    // No live offer → a plain "Book HH:MM" CTA, not "Claim".
    expect(getByText('freedSlots.bookAt')).toBeTruthy();
    expect(queryByText('freedSlots.claim')).toBeNull();

    await act(async () => {
      fireEvent.press(getByText('common.edit'));
    });

    expect(await findByText('freedSlots.saveFreedAlert')).toBeTruthy();
    expect(queryByText('freedSlots.bookAt')).toBeNull();
  });

  it('shows Claim and Extend while a lock is live', async () => {
    mockParams = { id: 'q1', assignment: 'a1', mode: 'claim' };
    const offer = {
      id: 'o1',
      queue_id: 'q1',
      user_id: 'u1',
      assignment_id: 'a1',
      slot_start: at(day(1), 10).toISOString(),
      slot_end: at(day(1), 11).toISOString(),
      status: 'pending',
      auto: false,
      expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    };
    api().getSlotWatch.mockResolvedValue({
      watch: mockWatch,
      offers: [offer],
      quota: { used: 1, limit: 3 },
    });
    const { findByText } = await render(<SlotWatchScreen />);

    await findByText('freedSlots.claim');
  });

  it('claims the live offer and navigates to the queue', async () => {
    mockParams = { id: 'q1', assignment: 'a1', mode: 'claim' };
    const offer = {
      id: 'o1',
      queue_id: 'q1',
      user_id: 'u1',
      assignment_id: 'a1',
      slot_start: at(day(1), 10).toISOString(),
      slot_end: at(day(1), 11).toISOString(),
      status: 'pending',
      auto: false,
      expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    };
    api().getSlotWatch.mockResolvedValue({
      watch: mockWatch,
      offers: [offer],
      quota: { used: 1, limit: 3 },
    });
    api().claimFreedSlot.mockResolvedValue(undefined);
    const { router } = jest.requireMock('expo-router') as {
      router: { replace: jest.Mock };
    };
    const { findByText } = await render(<SlotWatchScreen />);

    await act(async () => {
      fireEvent.press(await findByText('freedSlots.claim'));
    });

    expect(api().claimFreedSlot).toHaveBeenCalledWith('o1', undefined);
    expect(router.replace).toHaveBeenCalledWith(expect.stringContaining('/queues/q1'));
  });

  it('moves the selection to an offer that arrives after the screen loaded', async () => {
    mockParams = { id: 'q1', assignment: 'a1', mode: 'claim' };
    const offer = {
      id: 'o1',
      queue_id: 'q1',
      user_id: 'u1',
      assignment_id: 'a1',
      slot_start: at(day(1), 10).toISOString(),
      slot_end: at(day(1), 11).toISOString(),
      status: 'pending',
      auto: false,
      expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    };
    api().getSlotWatch.mockResolvedValue({
      watch: mockWatch,
      offers: [],
      quota: { used: 1, limit: 3 },
    });
    api().getSlotOccupancy.mockResolvedValue([
      { slotStart: at(day(1), 9).toISOString(), taken: 0, capacity: 1 },
      { slotStart: at(day(1), 10).toISOString(), taken: 1, capacity: 1 },
      ...Array.from({ length: 7 }, (_, i) => ({
        slotStart: at(day(1), 11 + i).toISOString(),
        taken: 0,
        capacity: 1,
      })),
    ]);

    const ui = await render(<SlotWatchScreen />);
    await ui.findByText('freedSlots.pickSlotTitle');
    expect(ui.queryByText('freedSlots.claim')).toBeNull();

    // The realtime signal delivers the offer after the view already selected
    // the first free cell (09:00).
    api().getSlotWatch.mockResolvedValue({
      watch: mockWatch,
      offers: [offer],
      quota: { used: 1, limit: 3 },
    });
    await act(async () => {
      latestSignal?.();
    });
    await waitFor(() => expect(ui.getByText('freedSlots.claim')).toBeTruthy());
    await act(async () => {
      fireEvent.press(ui.getByText('freedSlots.claim'));
    });

    // Claiming without a target spends the reservation on the offered slot,
    // not on the cell that happened to be selected before the offer arrived.
    expect(api().claimFreedSlot).toHaveBeenCalledWith('o1', undefined);
  });

  it('disables the re-alert switch while auto-claim is on', async () => {
    // The load mock captured this object reference, so mutate in place.
    mockWatch.auto_apply = true;
    mockWatch.re_alert = true;
    const { findByText, getByTestId } = await render(<SlotWatchScreen />);

    await findByText('freedSlots.saveFreedAlert');
    expect(getByTestId('re-alert-switch').props.disabled).toBe(true);
  });

  it('leaves the re-alert switch enabled when auto-claim is off', async () => {
    mockWatch.auto_apply = false;
    mockWatch.re_alert = false;
    const { findByText, getByTestId } = await render(<SlotWatchScreen />);

    await findByText('freedSlots.saveFreedAlert');
    expect(getByTestId('re-alert-switch').props.disabled).toBe(false);
  });
});
