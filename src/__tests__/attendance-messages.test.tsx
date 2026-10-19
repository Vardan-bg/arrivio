import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { AttendanceMessages } from '@/components/attendance-messages';
import {
  getAttendanceMessages,
  retryAttendanceDelivery,
  setAttendanceReminders,
} from '@/lib/api/attendance';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/lib/api/attendance', () => ({
  getAttendanceMessages: jest.fn(),
  retryAttendanceDelivery: jest.fn(),
  setAttendanceReminders: jest.fn(),
}));
const load = jest.mocked(getAttendanceMessages);

beforeEach(() => {
  jest.clearAllMocks();
  load.mockResolvedValue({
    offsetsMinutes: [1440, 60],
    deliveries: [
      {
        id: 'message-1',
        registrationId: 'reg-1',
        type: 'attendance_confirmation',
        status: 'suppressed',
        attempts: 0,
        reason: 'quiet_hours',
        scheduledAt: '2026-10-19T12:00:00Z',
        nextAttemptAt: null,
        sentAt: null,
        recipientName: 'Guest',
        recipientEmail: 'guest@arrivio.test',
      },
    ],
  });
});

it('saves selected reminders and retries a suppressed message', async () => {
  const view = await render(<AttendanceMessages occurrenceId="date-1" />);
  await view.findByText('attendanceMessages.retry');
  await act(async () => {
    fireEvent(view.getAllByRole('switch')[1], 'valueChange', false);
  });
  await act(async () => {
    fireEvent.press(view.getByText('common.save'));
  });
  await waitFor(() => expect(setAttendanceReminders).toHaveBeenCalledWith('date-1', [60]));
  await act(async () => {
    fireEvent.press(view.getByText('attendanceMessages.retry'));
  });
  expect(retryAttendanceDelivery).toHaveBeenCalledWith('message-1');
});

it('shows delivery problems without offering reminder changes for a cancelled/past date', async () => {
  const view = await render(<AttendanceMessages occurrenceId="date-1" editable={false} />);
  await view.findByText('attendanceMessages.retry');
  expect(view.queryByText('common.save')).toBeNull();
  expect(setAttendanceReminders).not.toHaveBeenCalled();
});
