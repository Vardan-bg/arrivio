import { fireEvent, render, waitFor } from '@testing-library/react-native';
import QueueManageScreen from '@/app/[locale]/(app)/owner/queues/[id]/manage';
import { getQueueById, updateQueue } from '@/lib/api/queues';

const mockUser = { id: 'owner' };
const mockSaveContent = jest.fn();
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/hooks/use-localized-entity-name', () => ({
  useLocalizedEntityName: (_kind: string, _id: string, name: string) => name,
}));
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'q1' }),
  useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));
jest.mock('@/components/translation-editor', () => {
  const React = jest.requireActual('react');
  const { TextInput } = jest.requireActual('react-native');
  return {
    TranslationEditor: React.forwardRef(function Editor(_props: unknown, ref: unknown) {
      const [draft, setDraft] = React.useState('Clinic');
      React.useImperativeHandle(ref, () => ({ saveAll: async () => mockSaveContent(draft) }));
      return <TextInput accessibilityLabel="Edit name" value={draft} onChangeText={setDraft} />;
    }),
  };
});
jest.mock('@/components/entity-translations-status', () => ({
  EntityTranslationsStatus: () => null,
}));
jest.mock('@/components/queue-cover-picker', () => ({ QueueCoverPicker: () => null }));
jest.mock('@/components/queue-printing-settings', () => ({ QueuePrintingSettings: () => null }));
jest.mock('@/components/queue-occurrences', () => ({ QueueOccurrencesSection: () => null }));
jest.mock('@/components/premium', () => ({ PremiumButton: () => null }));
jest.mock('@/components/discoverability-link', () => ({ DiscoverabilityLink: () => null }));
jest.mock('@/lib/sound', () => ({ SOUND_NAMES: [], playCallSound: jest.fn() }));
jest.mock('@/lib/api/queues', () => ({
  getQueueById: jest.fn(),
  updateQueue: jest.fn(),
  duplicateQueue: jest.fn(),
}));
jest.mock('@/lib/api/organizations', () => ({
  getMyOrganization: jest.fn().mockResolvedValue(null),
}));
jest.mock('@/lib/api/queue-assignments', () => ({
  getQueueAssignments: jest.fn().mockResolvedValue([]),
  getOrgAssignments: jest.fn().mockResolvedValue([]),
}));
jest.mock('@/lib/api/monitors', () => ({
  getQueueMonitorCredentials: jest.fn().mockResolvedValue(null),
  createQueueMonitor: jest.fn(),
  changeMonitorPassword: jest.fn(),
}));
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');

const queue = {
  id: 'q1',
  name: 'Clinic',
  mode: 'booking',
  status: 'paused',
  category: 'education',
  capacity: 20,
  slot_duration: 30,
  working_hours: {
    mon: { start: '09:00', end: '17:00' },
    overrides: { '2026-12-25': { closed: true } },
  },
};
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getQueueById).mockResolvedValue(queue as never);
  jest.mocked(updateQueue).mockResolvedValue(queue as never);
});

it('saves collapsed content drafts, preserves holidays and leaves omitted weekdays closed', async () => {
  const ui = await render(<QueueManageScreen />);
  await ui.findByLabelText('Edit name');
  expect(ui.queryByLabelText('queue.capacity')).toBeNull();
  await fireEvent.changeText(ui.getByLabelText('Edit name'), 'Updated clinic');
  await fireEvent.press(ui.getByText('queue.form.details'));
  await fireEvent.press(ui.getByText('common.save'));
  await ui.findByText('queue.form.saved');
  expect(mockSaveContent).toHaveBeenCalledWith('Updated clinic');
  expect(updateQueue).toHaveBeenCalledWith(
    'q1',
    expect.objectContaining({ working_hours: queue.working_hours }),
  );
  expect(jest.mocked(updateQueue).mock.calls[0][1]).not.toHaveProperty('capacity');
});

it('rejects a partially parsed capacity before changing the queue', async () => {
  jest.mocked(getQueueById).mockResolvedValue({ ...queue, mode: 'attendance' } as never);
  const ui = await render(<QueueManageScreen />);
  await ui.findByLabelText('queue.capacity');
  await fireEvent.changeText(ui.getByLabelText('queue.capacity'), '4people');
  await fireEvent.press(ui.getByText('common.save'));
  await waitFor(() => expect(ui.getAllByText('queue.errCapacity').length).toBeGreaterThan(0));
  expect(updateQueue).not.toHaveBeenCalled();
});

it('saves automatic printing under Entrance monitor and points to setup on that machine', async () => {
  const ui = await render(<QueueManageScreen />);
  await ui.findByLabelText('Edit name');
  await fireEvent.press(ui.getByText('queue.monitor'));
  const checkbox = ui.getByRole('checkbox', { name: 'queue.printing.autoPrint' });
  expect(checkbox).not.toBeChecked();
  expect(ui.queryByText('queue.printing.monitorSetupHint')).toBeNull();
  await fireEvent.press(checkbox);
  expect(ui.getByText('queue.printing.monitorSetupHint')).toBeTruthy();
  expect(ui.getByText(/\/monitor\/q1\/printer$/)).toBeTruthy();
  expect(ui.queryByText('queue.printing.selectPrinter')).toBeNull();
  expect(ui.queryByText('queue.printing.chooseAndTest')).toBeNull();
  await fireEvent.press(ui.getByText('common.save'));
  await waitFor(() =>
    expect(updateQueue).toHaveBeenCalledWith(
      'q1',
      expect.objectContaining({ monitor_auto_print: true }),
    ),
  );
});

it.each([undefined, true])(
  'loads and saves the entrance QR scanner option (stored=%s)',
  async (stored) => {
    jest.mocked(getQueueById).mockResolvedValue({ ...queue, monitor_qr_scanner: stored } as never);
    const ui = await render(<QueueManageScreen />);
    await ui.findByLabelText('Edit name');
    await fireEvent.press(ui.getByText('queue.monitor'));
    const checkbox = ui.getByRole('checkbox', { name: 'queue.monitorQrScanner' });
    expect(checkbox.props.accessibilityState.checked).toBe(stored === true);
    if (stored) expect(checkbox).toBeChecked();
    else expect(checkbox).not.toBeChecked();
    await fireEvent.press(checkbox);
    await fireEvent.press(ui.getByText('common.save'));
    await waitFor(() =>
      expect(updateQueue).toHaveBeenCalledWith(
        'q1',
        expect.objectContaining({ monitor_qr_scanner: stored !== true }),
      ),
    );
  },
);
