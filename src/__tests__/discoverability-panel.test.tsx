import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { DiscoverabilityPanel } from '@/components/discoverability-panel';
import { useAuth } from '@/contexts/auth';
import {
  getDiscoveryReport,
  createDiscoveryRun,
  getDiscoveryRun,
  recordDiscoveryObservation,
  type DiscoveryReport,
} from '@/lib/api/discoverability';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/locale', () => ({ useLocale: () => ({ locale: 'en' }) }));
jest.mock('@/contexts/auth', () => ({ useAuth: jest.fn() }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/lib/api/discoverability', () => ({
  getDiscoveryReport: jest.fn(),
  createDiscoveryRun: jest.fn(),
  getDiscoveryRun: jest.fn(),
  recordDiscoveryObservation: jest.fn(),
}));
const report: DiscoveryReport = {
  document: {
    schemaVersion: 1,
    kind: 'queue',
    id: 'queue',
    locale: 'en',
    sourceLocale: 'en',
    entityId: 'https://example.test/queues/queue#entity',
    url: 'https://example.test/en/queues/queue',
    title: 'Workshop',
    facts: [],
    links: [],
    issues: [],
    eligible: true,
  },
  answers: [],
  publication: { state: 'not_configured', verifiedAt: null, id: null },
  channels: [],
  runs: [],
};
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useAuth).mockReturnValue({ profile: { is_admin: true } } as never);
});

it.each(['organization', 'queue', 'event'] as const)(
  'does not mount or fetch the %s audit for a non-admin',
  async (kind) => {
    jest.mocked(useAuth).mockReturnValue({ profile: { is_admin: false } } as never);
    const screen = await render(<DiscoverabilityPanel kind={kind} id="private-audit" />);
    expect(screen.toJSON()).toBeNull();
    expect(getDiscoveryReport).not.toHaveBeenCalled();
  },
);

it('shows unconfigured publication and unknown external metrics instead of fake zeroes', async () => {
  jest.mocked(getDiscoveryReport).mockResolvedValue(report);
  const screen = await render(<DiscoverabilityPanel kind="queue" id="queue" />);
  await waitFor(() => expect(screen.getByText('discoverability.notConfigured')).toBeTruthy());
  expect(screen.getByText('discoverability.unknownMetrics')).toBeTruthy();
  expect(screen.queryByText('0%')).toBeNull();
});

it('does not replace a new page report with a late response from the previous page', async () => {
  let complete!: (value: DiscoveryReport) => void;
  jest
    .mocked(getDiscoveryReport)
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    )
    .mockResolvedValueOnce({
      ...report,
      document: { ...report.document, id: 'second', title: 'Second page' },
    });
  const screen = await render(<DiscoverabilityPanel kind="queue" id="queue" />);
  await screen.rerender(<DiscoverabilityPanel kind="queue" id="second" />);
  await waitFor(() => expect(screen.getByText('Second page')).toBeTruthy());
  await act(async () => complete(report));
  await waitFor(() => expect(screen.queryByText('Workshop')).toBeNull());
});

it('records an observation with unknown mentions left unknown and no invented checks', async () => {
  jest.mocked(getDiscoveryReport).mockResolvedValue(report);
  const run = {
    id: 'run',
    queries: [{ id: 'branded-1', group: 'branded', text: 'What is Workshop?' }],
    surfaces: ['chatgpt-search'],
    reference_domains: [],
    expected_document: report.document,
    publication_id: null,
    previous_run_id: null,
  };
  const metrics = {
    expectedAnswers: 1,
    recorded: 0,
    answered: 0,
    failed: 0,
    pending: 1,
    citationRate: null,
    siteCitationRate: null,
    brandMentions: null,
    brandMentionChecks: 0,
    shareOfCitation: null,
    checkedFacts: 0,
    accuracy: null,
  };
  jest
    .mocked(createDiscoveryRun)
    .mockResolvedValue({ run: run as never, source: 'unpublished-snapshot' });
  jest
    .mocked(getDiscoveryRun)
    .mockResolvedValue({ run: run as never, observations: [], metrics, bySurface: {} });
  jest
    .mocked(recordDiscoveryObservation)
    .mockResolvedValue({ id: 'observation', observations: [], metrics, bySurface: {} });
  const screen = await render(<DiscoverabilityPanel kind="queue" id="queue" />);
  await waitFor(() => expect(screen.getByText('discoverability.startAudit')).toBeTruthy());
  await fireEvent.press(screen.getByText('discoverability.startAudit'));
  await waitFor(() => expect(screen.getByLabelText('discoverability.answerText')).toBeTruthy());
  await fireEvent.changeText(screen.getByLabelText('discoverability.answerText'), 'A workshop.');
  await fireEvent.press(screen.getByText('discoverability.recordAnswer'));
  await waitFor(() => expect(recordDiscoveryObservation).toHaveBeenCalled());
  expect(jest.mocked(recordDiscoveryObservation).mock.calls[0][1]).toMatchObject({
    answerText: 'A workshop.',
    assertedFacts: [],
    citations: [],
  });
  expect(jest.mocked(recordDiscoveryObservation).mock.calls[0][1].brandMentioned).toBeUndefined();
});
