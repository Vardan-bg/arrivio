import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import BookQueueScreen from '@/app/[locale]/queues/[id]/book';

const mockUser = { id: 'u1' };
let mockPickerProps: any;

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: { push: jest.fn(), replace: jest.fn() },
  useRouter: () => ({ push: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'q1', locale: 'en' }),
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useFocusEffect: (cb: () => void | (() => void)) => require('react').useEffect(cb, [cb]),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/components/public/queue-content', () => ({ QueueContent: () => null }));
jest.mock('@/lib/queue-page-faq', () => ({ queuePageAnswers: () => [] }));
jest.mock('@/hooks/use-queue-realtime', () => ({ useQueueRealtimeSignal: () => {} }));
jest.mock('@/hooks/use-range-watchers', () => ({ useRangeWatchers: () => null }));
jest.mock('@/lib/api/queues', () => ({ getQueueById: jest.fn() }));
jest.mock('@/lib/api/queue-assignments', () => ({
  getQueueAssignments: jest.fn(),
  getOrgAssignments: jest.fn(),
}));
jest.mock('@/lib/api/account', () => ({ getAccountSubscription: jest.fn() }));
jest.mock('@/lib/api/clients', () => ({ listClients: jest.fn() }));
jest.mock('@/lib/api/schedule', () => ({ getDaySchedule: jest.fn().mockResolvedValue([]) }));
jest.mock('@/lib/api/tickets', () => ({ bookTicket: jest.fn(), checkActiveTicket: jest.fn() }));
jest.mock('@/lib/api/freed-slots', () => ({
  getDayOccupancy: jest.fn().mockResolvedValue([]),
  getSlotOccupancy: jest.fn().mockResolvedValue([]),
  saveSlotWatch: jest.fn(),
}));
jest.mock('@/components/slot-range-picker', () => ({
  SlotRangePicker: (props: any) => {
    mockPickerProps = props;
    return null;
  },
}));

beforeEach(() => {
  mockPickerProps = undefined;
  jest.requireMock('@/lib/api/account').getAccountSubscription.mockResolvedValue({ features: {} });
  jest.requireMock('@/lib/api/queues').getQueueById.mockResolvedValue({
    id: 'q1',
    name: 'Clinic',
    mode: 'booking',
    slot_duration: 30,
    calendar_horizon: 'month',
    working_hours: {},
    organization_id: null,
  });
  jest
    .requireMock('@/lib/api/queue-assignments')
    .getQueueAssignments.mockResolvedValue([
      { id: 'a1', name: 'Checkup', operator_count: 1, parent_id: null },
    ]);
  jest.requireMock('@/lib/api/queue-assignments').getOrgAssignments.mockResolvedValue([]);
});
afterEach(() => jest.clearAllMocks());

it('hides subscriber actions and range controls without an entitlement', async () => {
  const ui = await render(<BookQueueScreen />);
  await fireEvent.press(await ui.findByText('Checkup'));
  await waitFor(() => expect(mockPickerProps?.singleCell).toBe(true));
  expect(ui.queryByText('freedSlots.cta')).toBeNull();
  expect(ui.queryByText('freedSlots.save')).toBeNull();
  await fireEvent.press(await ui.findByText('book.selectThisDay'));
  await waitFor(() => expect(mockPickerProps?.order).toBeUndefined());
  expect(mockPickerProps.singleCell).toBe(true);
  expect(ui.queryByText('freedSlots.save')).toBeNull();
});

it('keeps the subscriber alert action disabled for a single selected day', async () => {
  jest.requireMock('@/lib/api/account').getAccountSubscription.mockResolvedValue({
    features: { freed_slots: true },
  });
  const ui = await render(<BookQueueScreen />);
  await fireEvent.press(await ui.findByText('Checkup'));
  await waitFor(() => expect(mockPickerProps?.singleCell).toBe(false));
  expect(ui.getByRole('button', { name: 'freedSlots.cta' })).toBeDisabled();
  await waitFor(() => expect(mockPickerProps.loading).toBe(false));
  const positions: { col: number; row: number }[] = [];
  for (let row = 0; row < mockPickerProps.rows.length; row++) {
    for (let col = 0; col < mockPickerProps.columns.length; col++) {
      if (mockPickerProps.slotAt(col, row)) positions.push({ col, row });
    }
  }
  await act(async () => mockPickerProps.onChange({ start: positions[0], end: positions[1] }));
  expect(ui.getByRole('button', { name: 'freedSlots.cta' })).toBeEnabled();
});
