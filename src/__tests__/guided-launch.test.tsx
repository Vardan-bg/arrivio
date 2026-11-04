import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import QueueLaunchScreen from '@/app/[locale]/(app)/owner/queues/[id]/launch';
import { ProcessGuide } from '@/components/process-guide';
import { PrinterAssistant } from '@/components/printer-assistant';
import { getQueueLaunch, setupOwnService, type LaunchData } from '@/lib/api/queue-launch';
import { ApiError } from '@/lib/api-client';
jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: 'queue' }),
  useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/auth', () => ({
  useAuth: () => ({ refreshProfile: jest.fn().mockResolvedValue(undefined) }),
}));
jest.mock('@/lib/api/queue-launch', () => ({
  getQueueLaunch: jest.fn(),
  setupOwnService: jest.fn().mockResolvedValue({}),
}));
jest.mock('@/lib/api/queues', () => ({ updateQueue: jest.fn() }));
jest.mock('@/components/queue-printing-settings', () => ({
  QueuePrintingSettings: () => {
    const { Text } = jest.requireActual('react-native');
    return <Text>Printer controls</Text>;
  },
}));
jest.mock('@/components/kiosk-launcher-downloads', () => ({ KioskLauncherDownloads: () => null }));
const data = (): LaunchData => ({
  queue: {
    id: 'queue',
    name: 'Clinic',
    mode: 'booking',
    status: 'paused',
    visibility: 'unlisted',
    working_hours: { mon: { start: '09:00', end: '17:00' } },
  } as never,
  services: [],
  operators: [],
  occurrences: [],
  publication: null,
  ownUserId: 'owner',
});
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getQueueLaunch).mockResolvedValue(data());
});
it('guides the owner through explicit solo service assignment and refreshes readiness', async () => {
  const ui = await render(<QueueLaunchScreen />);
  await ui.findByText('Clinic');
  expect(ui.getByText('launch.staffRequired')).toBeTruthy();
  expect(ui.queryByText('launch.activate')).toBeNull();
  await fireEvent.changeText(ui.getByLabelText('launch.solo.name'), 'Consultation');
  const updated = data();
  updated.services = [{ id: 's', name: 'Consultation', parent_id: null, operator_count: 1 }];
  jest.mocked(getQueueLaunch).mockResolvedValue(updated);
  await fireEvent.press(ui.getByText('launch.solo.action'));
  await waitFor(() => expect(setupOwnService).toHaveBeenCalledWith('queue', 'Consultation'));
  await ui.findByText('launch.activate');
  expect(ui.queryByText('launch.staffRequired')).toBeNull();
  await fireEvent.press(ui.getByText('launch.workplaces'));
  expect(router.push).toHaveBeenCalledWith('/en/owner/queues/queue/workplaces');
});
it('offers retry instead of reporting a failed load as missing configuration', async () => {
  jest.mocked(getQueueLaunch).mockRejectedValue(new Error('offline'));
  const ui = await render(<QueueLaunchScreen />);
  await ui.findByText('launch.loadError');
  expect(ui.queryByText('launch.staffRequired')).toBeNull();
});
it('explains an existing service hierarchy instead of falsely completing setup', async () => {
  jest
    .mocked(setupOwnService)
    .mockRejectedValueOnce(
      new ApiError('Hierarchy', 409, '/setup-service', 'service_has_children'),
    );
  const ui = await render(<QueueLaunchScreen />);
  await ui.findByText('Clinic');
  await fireEvent.changeText(ui.getByLabelText('launch.solo.name'), 'Consultation');
  await fireEvent.press(ui.getByText('launch.solo.action'));
  await ui.findByText('launch.solo.hierarchy');
  expect(ui.queryByText('launch.activate')).toBeNull();
});
it('demonstrates the process without invoking any mutation API', async () => {
  const ui = await render(<ProcessGuide mode="attendance" />);
  expect(ui.getByText('launch.demo.attendance.0')).toBeTruthy();
  await fireEvent.press(ui.getByText('common.next'));
  expect(ui.getByText('launch.demo.attendance.1')).toBeTruthy();
  expect(setupOwnService).not.toHaveBeenCalled();
  expect(getQueueLaunch).not.toHaveBeenCalled();
});
it('keeps printing optional and labels physical-test confirmation as self-reported', async () => {
  const onAutomaticPrintChange = jest.fn();
  function Setup() {
    const [enabled, setEnabled] = require('react').useState(false);
    return <PrinterAssistant queueId="q" queueName="Clinic" initialAutomaticPrint={enabled} onAutomaticPrintChange={value => {onAutomaticPrintChange(value);setEnabled(value);}} />;
  }
  const ui = await render(<Setup />);
  expect(onAutomaticPrintChange).not.toHaveBeenCalled();
  expect(ui.queryByText('Printer controls')).toBeNull();
  await fireEvent.press(ui.getByText('launch.print.method.system'));
  expect(onAutomaticPrintChange).toHaveBeenLastCalledWith(true);
  expect(ui.getByText('Printer controls')).toBeTruthy();
  expect(ui.getByText('launch.print.selfReported')).toBeTruthy();
  await fireEvent.press(ui.getByText('launch.print.confirm'));
  expect(ui.getByRole('checkbox', { checked: true })).toBeTruthy();
  await fireEvent.press(ui.getByText('launch.print.method.none'));
  expect(onAutomaticPrintChange).toHaveBeenLastCalledWith(false);
});
