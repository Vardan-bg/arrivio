import { render, waitFor } from '@testing-library/react-native';
import OperatorQueueScreen from '@/app/[locale]/(app)/operator/queues/[id]';
const mockProfile = { id: 'operator' };
const mockRefresh = jest.fn();
const mockTickets = [
  {
    id: 'serving',
    ticket_number: 'S001',
    assignment_id: 'removed',
    status: 'in_progress',
    slot_start: null,
    position: 1,
  },
  {
    id: 'other',
    ticket_number: 'S002',
    assignment_id: 'removed',
    status: 'in_progress',
    slot_start: null,
    position: 2,
  },
];
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: 'queue' }),
  useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
}));
jest.mock('@/contexts/auth', () => ({ useAuth: () => ({ profile: mockProfile }) }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/hooks/use-queue-tickets-realtime', () => ({
  useQueueTicketsRealtime: () => ({ tickets: mockTickets, refresh: mockRefresh }),
}));
jest.mock('@/hooks/use-queue-realtime', () => ({ useQueueRealtimeSignal: jest.fn() }));
jest.mock('@/hooks/use-records-view', () => ({ useRecordsView: () => ['list', jest.fn()] }));
jest.mock('@/components/operator-shift-controls', () => ({ OperatorShiftControls: () => null }));
jest.mock('@/components/attendance-staff-console', () => ({ AttendanceStaffConsole: () => null }));
jest.mock('@/components/qr-scanner', () => ({ QRScanner: () => null }));
jest.mock('@/lib/api/queues', () => ({
  getQueueById: async () => ({
    id: 'queue',
    name: 'Test queue',
    mode: 'booking',
    status: 'active',
    organization_id: 'org',
  }),
}));
jest.mock('@/lib/api/operators', () => ({
  getMyOperatorWorkScope: async () => ({ assignmentIds: [], servingTicketIds: ['serving'] }),
  getQueueOperators: async () => [],
}));
jest.mock('@/lib/api/queue-assignments', () => ({ getQueueAssignments: async () => [] }));
jest.mock('@/lib/supabase', () => ({
  supabase: {
    channel: () => ({
      on() {
        return this;
      },
      subscribe() {
        return this;
      },
    }),
    removeChannel: jest.fn(),
  },
}));
it('keeps only the participating operator’s ongoing service visible after all categories were removed, even without a booked slot', async () => {
  const ui = await render(<OperatorQueueScreen />);
  await waitFor(() => expect(ui.getByText('S001')).toBeTruthy());
  expect(ui.queryByText('S002')).toBeNull();
  expect(ui.getByText('queue.complete')).toBeTruthy();
});
