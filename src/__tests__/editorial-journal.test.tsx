import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { AdminEditorialJournal } from '@/components/admin-editorial-journal';
import {
  editorialAdminWrite,
  getEditorialDecisions,
  type EditorialDecision,
} from '@/lib/api/editorial';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/components/external-link', () => ({
  ExternalLink: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/lib/api/editorial', () => ({
  getEditorialDecisions: jest.fn(),
  editorialAdminWrite: jest.fn(),
}));
jest.mock('react-i18next', () => {
  const t = (key: string) => key;
  return {
    useTranslation: () => ({ t, i18n: { resolvedLanguage: 'en', language: 'en' } }),
  };
});

const accepted: EditorialDecision = {
  id: '00000000-0000-4000-8000-000000000001',
  facts: {
    title: '2027 Orbit Science Forum',
    description: 'A forum about astronomy.',
    country: 'AM',
    start: '2027-02-10',
    sourceUrl: 'https://official.example/orbit',
    officialUrl: 'https://official.example/orbit',
  },
  outcome: 'accepted',
  reason: 'published',
  matched_event_id: null,
  event_id: '00000000-0000-4000-8000-000000000010',
  event_status: 'published',
  evidence: {},
  created_at: '2026-10-28T10:00:00Z',
};
const duplicate: EditorialDecision = {
  ...accepted,
  id: '00000000-0000-4000-8000-000000000002',
  facts: {
    ...accepted.facts,
    title: 'Orbit Science Forum 2027',
    sourceUrl: 'https://listing.example/science-forum',
  },
  outcome: 'duplicate',
  reason: 'edition_title',
  event_id: null,
  event_status: null,
  matched_event_id: accepted.event_id,
  evidence: {
    matchedTitle: accepted.facts.title,
    matchedUrl: accepted.facts.sourceUrl,
    matchedStart: accepted.facts.start,
    titleOverlap: 0.9,
  },
};

beforeEach(() => {
  jest
    .mocked(getEditorialDecisions)
    .mockReset()
    .mockResolvedValue({
      decisions: [accepted, duplicate],
      total: 2,
    });
  jest.mocked(editorialAdminWrite).mockReset().mockResolvedValue({ status: 'draft' });
});

it('shows accepted and rejected candidates with both sources, matching reason and similarity', async () => {
  const view = await render(<AdminEditorialJournal />);
  await view.findByText(duplicate.facts.title);
  expect(view.getByText(accepted.facts.title)).toBeTruthy();
  expect(view.getByText(/https:\/\/listing.example\/science-forum/)).toBeTruthy();
  expect(view.getAllByText(/https:\/\/official.example\/orbit/)).toHaveLength(2);
  expect(view.getByText(/editorial.journal.reasons.edition_title/)).toBeTruthy();
  expect(view.getByText(/90%/)).toBeTruthy();
  expect(view.queryByDisplayValue(duplicate.facts.title)).toBeNull();
  expect(getEditorialDecisions).toHaveBeenCalledWith({ outcome: 'all', q: '', offset: 0 });
});

it('creates one explicitly requested draft from a rejected duplicate and refreshes the journal', async () => {
  const view = await render(<AdminEditorialJournal />);
  await view.findByText(duplicate.facts.title);
  const reads = jest.mocked(getEditorialDecisions).mock.calls.length;
  await fireEvent.press(view.getByText('editorial.journal.generateDraft'));
  await waitFor(() =>
    expect(editorialAdminWrite).toHaveBeenCalledWith(
      `decisions/${duplicate.id}/draft`,
      { allowDuplicate: true },
      'POST',
    ),
  );
  await view.findByText('editorial.journal.draftCreated');
  await waitFor(() =>
    expect(jest.mocked(getEditorialDecisions).mock.calls.length).toBeGreaterThan(reads),
  );
  expect(editorialAdminWrite).toHaveBeenCalledTimes(1);
});

it('disables an accepted publication without submitting changes to its source facts', async () => {
  const view = await render(<AdminEditorialJournal />);
  await view.findByText(accepted.facts.title);
  await fireEvent.press(view.getByText('editorial.journal.disable'));
  await waitFor(() =>
    expect(editorialAdminWrite).toHaveBeenCalledWith(`events/${accepted.event_id}`, {
      status: 'disabled',
    }),
  );
  await view.findByText('editorial.journal.updated');
  expect(editorialAdminWrite).toHaveBeenCalledTimes(1);
});

it('loads subsequent pages and resets pagination when the debounced search changes', async () => {
  jest.useFakeTimers();
  try {
    jest.mocked(getEditorialDecisions).mockResolvedValue({ decisions: [accepted], total: 61 });
    const view = await render(<AdminEditorialJournal />);
    await view.findByText(accepted.facts.title);
    await fireEvent.press(view.getByText('editorial.journal.next'));
    await waitFor(() =>
      expect(getEditorialDecisions).toHaveBeenLastCalledWith({ outcome: 'all', q: '', offset: 30 }),
    );
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(getEditorialDecisions).toHaveBeenLastCalledWith({ outcome: 'all', q: '', offset: 30 });
    await fireEvent.changeText(view.getByLabelText('editorial.journal.search'), '   ');
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(getEditorialDecisions).toHaveBeenLastCalledWith({ outcome: 'all', q: '', offset: 30 });
    await fireEvent.changeText(view.getByLabelText('editorial.journal.search'), '  Orbit  ');
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await waitFor(() =>
      expect(getEditorialDecisions).toHaveBeenLastCalledWith({
        outcome: 'all',
        q: 'Orbit',
        offset: 0,
      }),
    );
  } finally {
    jest.useRealTimers();
  }
});

it('shows a readable action failure without displaying a raw provider error', async () => {
  jest.mocked(editorialAdminWrite).mockRejectedValueOnce(new Error('private-provider-response'));
  const view = await render(<AdminEditorialJournal />);
  await view.findByText(duplicate.facts.title);
  await fireEvent.press(view.getByText('editorial.journal.generateDraft'));
  await view.findByText('editorial.journal.error');
  expect(view.queryByText(/private-provider-response/)).toBeNull();
});
