import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useAttendancePageDraft } from '@/hooks/use-attendance-page-draft';
import { getPageDraft, publishPage, savePageDraft } from '@/lib/api/attendance-page';
import { ApiError } from '@/lib/api-client';
import { defaultAttendancePage } from '@/lib/attendance-page';
jest.mock('@/lib/api/attendance-page', () => ({
  getPageDraft: jest.fn(),
  savePageDraft: jest.fn(),
  publishPage: jest.fn(),
  restorePage: jest.fn(),
}));
const load = jest.mocked(getPageDraft),
  save = jest.mocked(savePageDraft),
  publish = jest.mocked(publishPage);
beforeEach(() => {
  jest.clearAllMocks();
  load.mockResolvedValue({
    document: defaultAttendancePage(),
    revision: 1,
    publishedRevision: null,
    revisions: [],
  });
  publish.mockResolvedValue({ revision: 2, publishedAt: '2026-10-19T00:00:00Z' });
  save.mockImplementation(async (_id, document, revision) => ({
    document,
    revision: revision + 1,
  }));
});
it('upgrades a combined legacy cover/title as a saved private edit before publishing', async () => {
  const document = defaultAttendancePage();
  document.blocks = [
    {
      id: 'legacy-hero',
      type: 'hero',
      width: 'full',
      size: 'normal',
      bindings: { title: 'event.title', image: 'event.cover' },
    },
    ...document.blocks.filter((block) => !['cover', 'title'].includes(block.type)),
  ] as unknown as typeof document.blocks;
  const legacy = { ...document, schemaVersion: 1 } as unknown as typeof document;
  load.mockResolvedValue({ document: legacy, revision: 1, publishedRevision: 1, revisions: [] });
  const { result } = await renderHook(() => useAttendancePageDraft('event'));
  await waitFor(() => expect(result.current.document?.blocks[0].type).toBe('cover'));
  expect(result.current.document?.blocks[1].type).toBe('title');
  expect(result.current.publishedRevision).toBe(1);
  await act(async () => result.current.publish());
  expect(save).toHaveBeenCalledWith(
    'event',
    expect.objectContaining({
      blocks: expect.arrayContaining([
        expect.objectContaining({ type: 'cover' }),
        expect.objectContaining({ type: 'title' }),
      ]),
    }),
    1,
  );
  expect(publish).toHaveBeenCalledWith('event', 2);
  expect(document.blocks[0].type).toBe('hero');
});
it('serializes saves and publishes the latest local edits, with undo/redo', async () => {
  const { result } = await renderHook(() => useAttendancePageDraft('event'));
  await waitFor(() => expect(result.current.document).not.toBeNull());
  await act(async () => result.current.change(defaultAttendancePage('class')));
  await act(async () => result.current.undo());
  expect(result.current.document).toEqual(defaultAttendancePage());
  await act(async () => result.current.redo());
  await act(async () => {
    await Promise.all([result.current.save(), result.current.save()]);
  });
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith('event', defaultAttendancePage('class'), 1);
  await act(async () => result.current.publish());
  expect(publish).toHaveBeenCalledWith('event', 2);
});
it('stops autosaving on stale-tab conflict and retains local changes for recovery', async () => {
  const { result } = await renderHook(() => useAttendancePageDraft('event'));
  await waitFor(() => expect(result.current.document).not.toBeNull());
  save.mockRejectedValue(new ApiError('conflict', 409, '/draft', 'page_conflict'));
  await act(async () => result.current.change(defaultAttendancePage('meetup')));
  await act(async () => {
    await result.current.save().catch(() => undefined);
  });
  expect(result.current.status).toBe('conflict');
  expect(result.current.document).toEqual(defaultAttendancePage('meetup'));
  await act(async () => result.current.publish());
  expect(publish).not.toHaveBeenCalled();
  load.mockResolvedValue({
    document: defaultAttendancePage('class'),
    revision: 9,
    publishedRevision: null,
    revisions: [],
  });
  await act(async () => result.current.reload());
  expect(result.current.document).toEqual(defaultAttendancePage('class'));
  await act(async () => result.current.undo());
  expect(result.current.document).toEqual(defaultAttendancePage('meetup'));
});

it('saves edits made while an earlier request is in flight against the returned revision', async () => {
  const { result } = await renderHook(() => useAttendancePageDraft('event'));
  await waitFor(() => expect(result.current.document).not.toBeNull());
  let resolveFirst!: (value: {
    document: ReturnType<typeof defaultAttendancePage>;
    revision: number;
  }) => void;
  save.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveFirst = resolve;
      }),
  );
  await act(async () => result.current.change(defaultAttendancePage('class')));
  let first!: Promise<number>, second!: Promise<number>;
  await act(async () => {
    first = result.current.save();
  });
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  await act(async () => {
    result.current.change(defaultAttendancePage('meetup'));
    second = result.current.save();
  });
  expect(save).toHaveBeenCalledTimes(1);
  await act(async () => {
    resolveFirst({ document: defaultAttendancePage('class'), revision: 2 });
    await Promise.all([first, second]);
  });
  expect(save).toHaveBeenLastCalledWith('event', defaultAttendancePage('meetup'), 2);
  expect(result.current.status).toBe('saved');
});
