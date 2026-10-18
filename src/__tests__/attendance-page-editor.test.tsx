import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { AttendancePageEditor } from '@/components/attendance-page-editor';
import { getPageDraft, publishPage, savePageDraft } from '@/lib/api/attendance-page';
import { defaultAttendancePage } from '@/lib/attendance-page';
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/components/public-link', () => ({
  PublicLink: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/components/queue-cover-picker', () => ({ QueueCoverPicker: () => null }));
jest.mock('@/lib/api/attendance-page', () => ({
  getPageDraft: jest.fn(),
  savePageDraft: jest.fn(),
  publishPage: jest.fn(),
  restorePage: jest.fn(),
}));
beforeEach(() => {
  jest.clearAllMocks();
  jest
    .mocked(getPageDraft)
    .mockResolvedValue({
      document: defaultAttendancePage(),
      revision: 1,
      publishedRevision: null,
      revisions: [],
    });
  jest
    .mocked(savePageDraft)
    .mockImplementation(async (_id, document, revision) => ({ document, revision: revision + 1 }));
  jest.mocked(publishPage).mockResolvedValue({ revision: 2, publishedAt: '2026-10-19T00:00:00Z' });
});
it('adds localized information, moves and resizes it, and publishes the latest draft', async () => {
  const view = await render(
    <AttendancePageEditor
      queueId="queue"
      locale="en"
      sourceLocale="en"
      context={{ queueId: 'queue', title: 'Workshop' }}
      onEditEvent={jest.fn()}
    />,
  );
  await view.findByText('attendancePage.blocksTitle');
  await act(async () => fireEvent.press(view.getByText('+ attendancePage.blocks.information')));
  await act(async () =>
    fireEvent.changeText(view.getByLabelText('attendancePage.heading'), 'Bring a notebook'),
  );
  await act(async () => fireEvent.press(view.getByText('ES')));
  await act(async () =>
    fireEvent.changeText(view.getByLabelText('attendancePage.heading'), 'Trae un cuaderno'),
  );
  await act(async () => fireEvent.press(view.getByText('attendancePage.half')));
  await act(async () => fireEvent.press(view.getByText('attendancePage.large')));
  await act(async () =>
    fireEvent.press(view.getByLabelText('attendancePage.moveUp attendancePage.blocks.information')),
  );
  await act(async () => fireEvent.press(view.getByText('attendancePage.publish')));
  await waitFor(() => expect(publishPage).toHaveBeenCalledWith('queue', 2));
  const document = jest.mocked(savePageDraft).mock.calls[0][1];
  const info = document.blocks[4];
  expect(info.type).toBe('information');
  expect(info.width).toBe('half');
  expect(info.size).toBe('large');
  expect(info.content?.translations).toEqual({
    en: { heading: 'Bring a notebook' },
    es: { heading: 'Trae un cuaderno' },
  });
  expect(document.blocks.filter((block) => block.type === 'rsvp')).toHaveLength(1);
});
