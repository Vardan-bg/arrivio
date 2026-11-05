import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { OwnerQueueSections } from '@/components/owner-queues';
import { useOwnerQueues } from '@/hooks/use-owner-queues';
import { getMyOperatorQueues } from '@/lib/api/queues';
import { setCurrentLocale } from '@/lib/i18n/current';

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
}));
const mockUser = { id: 'owner' };
jest.mock('@/contexts/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, args?: { name?: string }) => (args?.name ? `${key}:${args.name}` : key),
  }),
}));
jest.mock('@/lib/api/organizations', () => ({ getMyOrganization: async () => null }));
jest.mock('@/lib/api/queues', () => ({
  getMyQueues: async () => [
    { id: 'booking', name: 'Clinic', status: 'active', mode: 'booking' },
    { id: 'event', name: 'Concert', status: 'active', mode: 'attendance' },
    { id: 'paused', name: 'Paused', status: 'paused' },
    { id: 'closed', name: 'Closed', status: 'closed' },
    { id: 'other', name: 'Other', status: 'active' },
  ],
  getMyOperatorQueues: jest.fn(),
  getQueuesLiveCounts: async () => ({}),
}));
const mockOpenQueue = jest.fn();
function Dashboard() {
  const data = useOwnerQueues();
  return <OwnerQueueSections {...data} queueHref={(id) => `/hy/owner/queues/${id}`} />;
}
beforeEach(() => {
  jest.clearAllMocks();
  setCurrentLocale('hy');
  jest
    .mocked(getMyOperatorQueues)
    .mockResolvedValue([
      { id: 'booking' },
      { id: 'event' },
      { id: 'paused' },
      { id: 'closed' },
    ] as never);
});
afterEach(() => setCurrentLocale('en'));
it('opens the assigned active booking or event in the current locale, independently from management', async () => {
  const ui = await render(<Dashboard />);
  await waitFor(() => expect(ui.getAllByText('queue.operate')).toHaveLength(2));
  await fireEvent.press(ui.getByLabelText('queue.operateQueue:Clinic'));
  expect(router.push).toHaveBeenLastCalledWith('/hy/operator/queues/booking');
  await fireEvent.press(ui.getByLabelText('queue.operateQueue:Concert'));
  expect(router.push).toHaveBeenLastCalledWith('/hy/operator/queues/event');
  expect(mockOpenQueue).not.toHaveBeenCalled();
  expect(ui.queryByLabelText('queue.operateQueue:Other')).toBeNull();
  expect(ui.queryByLabelText('queue.operateQueue:Paused')).toBeNull();
  expect(ui.queryByLabelText('queue.operateQueue:Closed')).toBeNull();
  await fireEvent.press(ui.getByLabelText('Clinic, queue.statusName.active'));
  expect(router.push).toHaveBeenLastCalledWith('/hy/owner/queues/booking');
});
it('keeps owner management available if the assignment lookup fails', async () => {
  jest.mocked(getMyOperatorQueues).mockRejectedValue(new Error('offline'));
  const ui = await render(<Dashboard />);
  await waitFor(() => expect(ui.getByText('Clinic')).toBeTruthy());
  expect(ui.queryByText('queue.operate')).toBeNull();
});
