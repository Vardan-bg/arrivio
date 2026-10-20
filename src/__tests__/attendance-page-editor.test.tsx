import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { AttendancePageEditor } from '@/components/attendance-page-editor';
import { AttendancePagePreview } from '@/components/attendance-page-preview';
import { getPageDraft, publishPage, savePageDraft } from '@/lib/api/attendance-page';
import { defaultAttendancePage } from '@/lib/attendance-page';
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/components/public-link', () => ({
  PublicLink: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/components/attendance-page-preview', () => ({
  AttendancePagePreview: jest.fn(() => null),
}));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 1200, height: 900, scale: 1, fontScale: 1 }),
}));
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
  expect(document.blocks).toHaveLength(10);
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

it('offers FAQ layout and appearance controls while keeping it visible through publish', async () => {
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
  await fireEvent.press(
    view.getByLabelText('attendancePage.editBlock attendancePage.blocks.discovery-faq'),
  );
  expect(view.getByText('attendancePage.faq.requiredHint')).toBeTruthy();
  expect(view.queryByText('attendancePage.hide')).toBeNull();
  expect(view.queryByText('common.remove')).toBeNull();
  await fireEvent.press(view.getAllByText('attendancePage.compact')[0]);
  await fireEvent(
    view.getByLabelText('attendancePage.appearance.background'),
    'valueChange',
    false,
  );
  await fireEvent.press(
    view.getByLabelText('attendancePage.layout.rowUp attendancePage.blocks.discovery-faq'),
  );
  await fireEvent.press(view.getByText('attendancePage.publish'));
  await waitFor(() => expect(publishPage).toHaveBeenCalledWith('queue', 2));
  const saved = jest.mocked(savePageDraft).mock.calls[0][1];
  expect(saved.blocks.filter((block) => block.type === 'discovery-faq')).toEqual([
    expect.objectContaining({ size: 'compact', appearance: { background: false } }),
  ]);
  expect(saved.blocks.at(-2)?.type).toBe('discovery-faq');
  expect(saved.blocks.find((block) => block.type === 'discovery-faq')?.hidden).not.toBe(true);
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

it('synchronizes tool and preview selection locally, with a bounded independent tools scroller', async () => {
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
  expect(view.getByTestId('attendance-page-tools')).toHaveStyle({ maxHeight: 620 });
  await act(async () =>
    fireEvent.press(view.getByLabelText('attendancePage.editBlock attendancePage.blocks.cover')),
  );
  expect(jest.mocked(AttendancePagePreview).mock.calls.at(-1)?.[0].selectedBlockId).toBe('cover-1');
  await act(async () =>
    jest.mocked(AttendancePagePreview).mock.calls.at(-1)?.[0].onSelectBlock?.('title-2'),
  );
  expect(view.getByLabelText('attendancePage.appearance.background')).toBeTruthy();
  expect(jest.mocked(AttendancePagePreview).mock.calls.at(-1)?.[0].selectedBlockId).toBe('title-2');
  await act(async () => fireEvent.press(view.getByText('attendancePage.publish')));
  await waitFor(() => expect(publishPage).toHaveBeenCalledWith('queue', 1));
  expect(savePageDraft).not.toHaveBeenCalled();
});
it('saves cover edge/fit settings and the individual title switches in the latest document', async () => {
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
  await act(async () =>
    fireEvent.press(view.getByLabelText('attendancePage.editBlock attendancePage.blocks.cover')),
  );
  await act(async () => fireEvent.press(view.getByText('attendancePage.coverDisplay.edge')));
  await act(async () => fireEvent.press(view.getByText('attendancePage.coverDisplay.fits.fill')));
  await act(async () =>
    jest.mocked(AttendancePagePreview).mock.calls.at(-1)?.[0].onSelectBlock?.('title-2'),
  );
  await act(async () =>
    fireEvent(view.getByLabelText('attendancePage.appearance.background'), 'valueChange', false),
  );
  await act(async () => fireEvent.press(view.getByText('attendancePage.publish')));
  await waitFor(() => expect(publishPage).toHaveBeenCalledWith('queue', 2));
  const saved = jest.mocked(savePageDraft).mock.calls[0][1];
  expect(saved.blocks[0]).toMatchObject({
    type: 'cover',
    cover: { fit: 'fill' },
    appearance: { padding: false, border: false },
    bindings: { image: 'event.cover' },
  });
  expect(saved.blocks[1]).toMatchObject({ type: 'title', appearance: { background: false } });
});

it('defaults registration places-left on and total off, and saves each checkbox independently', async () => {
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
  await act(async () =>
    fireEvent.press(view.getByLabelText('attendancePage.editBlock attendancePage.blocks.rsvp')),
  );
  expect(
    view.getByLabelText('attendancePage.registrationDisplay.showRemaining').props.accessibilityState
      .checked,
  ).toBe(true);
  expect(
    view.getByLabelText('attendancePage.registrationDisplay.showTotal').props.accessibilityState
      .checked,
  ).toBe(false);
  await act(async () =>
    fireEvent.press(view.getByLabelText('attendancePage.registrationDisplay.showRemaining')),
  );
  await act(async () =>
    fireEvent.press(view.getByLabelText('attendancePage.registrationDisplay.showTotal')),
  );
  await act(async () => fireEvent.press(view.getByText('attendancePage.publish')));
  await waitFor(() => expect(publishPage).toHaveBeenCalledWith('queue', 2));
  expect(jest.mocked(savePageDraft).mock.calls[0][1].blocks[8].registration).toEqual({
    showRemaining: false,
    showTotal: true,
  });
});
