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
jest.mock('@/components/attendance-page-preview', () => ({ AttendancePagePreview: () => null }));
jest.mock('@/lib/api/attendance-page', () => ({
  getPageDraft: jest.fn(),
  savePageDraft: jest.fn(),
  publishPage: jest.fn(),
  restorePage: jest.fn(),
}));
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getPageDraft).mockResolvedValue({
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
it('arranges existing fields without Add, Remove or text inputs, and publishes the latest layout', async () => {
  const onEditEvent = jest.fn();
  const view = await render(
    <AttendancePageEditor
      queueId="queue"
      locale="en"
      sourceLocale="en"
      context={{ queueId: 'queue', title: 'Workshop' }}
      onEditEvent={onEditEvent}
    />,
  );
  await view.findByText('attendancePage.blocksTitle');
  expect(view.queryByText('attendancePage.addBlock')).toBeNull();
  expect(view.queryByText('+ attendancePage.blocks.faq')).toBeNull();
  await act(async () =>
    fireEvent.press(view.getByLabelText('attendancePage.editBlock attendancePage.blocks.title')),
  );
  expect(view.queryByLabelText('attendancePage.heading')).toBeNull();
  expect(view.queryByText('common.remove')).toBeNull();
  await act(async () => fireEvent.press(view.getByText('attendancePage.layout.joinBelow')));
  await act(async () => fireEvent.press(view.getByLabelText('attendancePage.weights.2')));
  await act(async () => fireEvent.press(view.getByText('attendancePage.large')));
  await act(async () => fireEvent.press(view.getByText('1200 px')));
  await act(async () =>
    fireEvent.press(view.getByLabelText('attendancePage.layout.rowUp attendancePage.blocks.title')),
  );
  await act(async () => fireEvent.press(view.getByText('attendancePage.editEvent')));
  expect(onEditEvent).toHaveBeenCalledTimes(1);
  await act(async () => fireEvent.press(view.getByText('attendancePage.publish')));
  await waitFor(() => expect(publishPage).toHaveBeenCalledWith('queue', 2));
  const document = jest.mocked(savePageDraft).mock.calls[0][1];
  expect(document.blocks).toHaveLength(9);
  expect(document.blocks[0]).toMatchObject({
    type: 'title',
    width: 'shared',
    weight: 2,
    size: 'large',
  });
  expect(document.blocks.find((block) => block.type === 'cover')).toMatchObject({
    width: 'full',
    size: 'normal',
  });
  expect(document.theme.maxWidth).toBe(1200);
  expect(JSON.stringify(document)).not.toContain('content');
});

it('keeps zoom and device-preview changes out of saved page data', async () => {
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
  await act(async () => fireEvent.press(view.getByLabelText('attendancePage.zoom.actual')));
  await act(async () => fireEvent.press(view.getByText('attendancePage.phone')));
  await act(async () => fireEvent.press(view.getByText('attendancePage.zoom.fit')));
  await act(async () => fireEvent.press(view.getByText('attendancePage.publish')));
  await waitFor(() => expect(publishPage).toHaveBeenCalledWith('queue', 1));
  expect(savePageDraft).not.toHaveBeenCalled();
});
