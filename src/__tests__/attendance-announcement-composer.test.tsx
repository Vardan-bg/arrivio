import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { AttendanceAnnouncementComposer } from '@/components/attendance-announcement-composer';
import {
  getAttendanceAnnouncements,
  previewAttendanceAnnouncement,
  sendAttendanceAnnouncement,
  testAttendanceAnnouncement,
} from '@/lib/api/attendance-announcements';
import { ApiError } from '@/lib/api-client';
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/lib/api/attendance-announcements', () => ({
  getAttendanceAnnouncements: jest.fn(),
  previewAttendanceAnnouncement: jest.fn(),
  sendAttendanceAnnouncement: jest.fn(),
  testAttendanceAnnouncement: jest.fn(),
}));
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getAttendanceAnnouncements).mockResolvedValue({ announcements: [] });
  jest.mocked(previewAttendanceAnnouncement).mockResolvedValue({
    preview: {
      id: 'preview',
      subject: 'Side door',
      message: 'Use the side door',
      audience: ['going'],
      locale: 'en',
      recipientCount: 3,
      expiresAt: '2026-10-19T12:00:00Z',
    },
  });
  jest
    .mocked(testAttendanceAnnouncement)
    .mockResolvedValue({ queued: true, testRecipient: 'owner@attndio.test' });
  jest
    .mocked(sendAttendanceAnnouncement)
    .mockResolvedValue({ recipientCount: 2, duplicate: false });
});
async function ready() {
  const changed = jest.fn();
  const view = await render(
    <AttendanceAnnouncementComposer occurrenceId="event" onQueued={changed} />,
  );
  await act(async () =>
    fireEvent.changeText(view.getByLabelText('attendanceAnnouncement.subject'), 'Side door'),
  );
  await act(async () =>
    fireEvent.changeText(
      view.getByLabelText('attendanceAnnouncement.message'),
      'Use the side door',
    ),
  );
  await act(async () => fireEvent.press(view.getByText('attendanceAnnouncement.preview')));
  await view.findByTestId('announcement-preview');
  return { view, changed };
}
it('previews before sending, queues an owner test and prevents repeated send clicks', async () => {
  const { view, changed } = await ready();
  expect(sendAttendanceAnnouncement).not.toHaveBeenCalled();
  expect(previewAttendanceAnnouncement).toHaveBeenCalledWith('event', {
    subject: 'Side door',
    message: 'Use the side door',
    audience: ['going'],
  });
  await act(async () => fireEvent.press(view.getByText('attendanceAnnouncement.test')));
  expect(testAttendanceAnnouncement).toHaveBeenCalledWith('event', 'preview');
  await act(async () => fireEvent.press(view.getByText('attendanceAnnouncement.send')));
  expect(sendAttendanceAnnouncement).toHaveBeenCalledWith('event', 'preview');
  expect(changed).toHaveBeenCalledTimes(2);
  await act(async () => fireEvent.press(view.getByText('attendanceAnnouncement.send')));
  expect(sendAttendanceAnnouncement).toHaveBeenCalledTimes(1);
});
it('requires a new preview after edits', async () => {
  const { view } = await ready();
  await act(async () =>
    fireEvent.changeText(view.getByLabelText('attendanceAnnouncement.subject'), 'Main door'),
  );
  expect(view.queryByTestId('announcement-preview')).toBeNull();
  expect(view.queryByText('attendanceAnnouncement.send')).toBeNull();
});
it('clears an expired preview while retaining the message', async () => {
  const { view } = await ready();
  jest
    .mocked(sendAttendanceAnnouncement)
    .mockRejectedValue(new ApiError('stale', 409, '/send', 'preview_expired'));
  await act(async () => fireEvent.press(view.getByText('attendanceAnnouncement.send')));
  await waitFor(() => expect(view.queryByTestId('announcement-preview')).toBeNull());
  expect(view.getByLabelText('attendanceAnnouncement.message').props.value).toBe(
    'Use the side door',
  );
  expect(view.getByRole('alert')).toBeTruthy();
});
