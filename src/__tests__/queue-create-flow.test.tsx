import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CreateQueueScreen from '@/app/[locale]/(app)/queues/create';
import { createQueue } from '@/lib/api/queues';

const mockUser = { id: 'owner' };
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/contexts/locale', () => ({
  useLocale: () => ({ locale: 'en', languages: [{ code: 'en' }] }),
}));
jest.mock('@/lib/guards', () => ({
  RequireRole: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: { replace: jest.fn() },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));
jest.mock('@/components/queue-cover-picker', () => ({ QueueCoverPicker: () => null }));
jest.mock('@/components/date-input', () => ({ DateInput: () => null }));
jest.mock('@/components/occurrence-dates-editor', () => ({ OccurrenceDatesEditor: () => null }));
jest.mock('@/components/location-picker', () => ({
  LocationPicker: ({ onLocationSelect }: { onLocationSelect: (...args: unknown[]) => void }) => {
    const { Button } = jest.requireActual('react-native');
    return (
      <Button
        title="Pick location"
        onPress={() =>
          onLocationSelect(40.18, 44.51, {
            address: '1 Main Street',
            city: 'Yerevan',
            country: 'Armenia',
            countryCode: 'AM',
          })
        }
      />
    );
  },
}));
jest.mock('@/lib/geocode', () => ({ translateGeoAddress: async (value: unknown) => value }));
jest.mock('@/lib/api/organizations', () => ({
  getMyOrganization: async () => ({
    id: 'org',
    category: 'education',
    status: 'confirmed',
    name: 'Centre',
  }),
}));
jest.mock('@/lib/api/queues', () => ({ createQueue: jest.fn() }));
jest.mock('@/lib/api/translations', () => ({
  generateCreateTranslations: jest.fn().mockResolvedValue(null),
}));
jest.mock('@/lib/api/monitors', () => ({ createQueueMonitor: jest.fn().mockResolvedValue(null) }));
jest.mock('@/lib/print-receipt', () => ({ canSelectPrinter: false, printReceipt: jest.fn() }));
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  jest.mocked(createQueue).mockResolvedValue({ id: 'created' } as never);
});

it('starts with the mode and prevents skipping required details', async () => {
  const ui = await render(<CreateQueueScreen />);
  expect(ui.getByText('queue.pickMode')).toBeTruthy();
  expect(ui.queryByText('queue.scopeOrg')).toBeNull();
  await fireEvent.press(ui.getByLabelText('queue.form.step4'));
  expect(ui.getByText('queue.errNoName')).toBeTruthy();
  expect(createQueue).not.toHaveBeenCalled();
});

it('creates attendance dates with queue-wide automatic printing and no printer setup', async () => {
  const ui = await render(<CreateQueueScreen />);
  await fireEvent.press(ui.getByText('queue.modeAttendance'));
  await fireEvent.changeText(ui.getByLabelText('queue.name'), 'Community day');
  await fireEvent.press(ui.getByText('Pick location'));
  await waitFor(() => expect(ui.getByLabelText('queue.address').props.value).toBe('1 Main Street'));
  await fireEvent.press(ui.getByText('common.next'));
  expect(ui.getByText('attendance.eventTime')).toBeTruthy();
  expect(ui.queryByText('queue.workingHours')).toBeNull();
  expect(ui.queryByText('queue.slotConfig')).toBeNull();
  expect(ui.queryByText('queue.printing.chooseAndTest')).toBeNull();
  await fireEvent.press(ui.getByRole('checkbox', { name: 'queue.printing.autoPrint' }));
  await fireEvent.press(ui.getByText('common.next'));
  expect(ui.getByText('queue.form.sharing')).toBeTruthy();
  await fireEvent.press(ui.getByText('queue.create'));
  await waitFor(() =>
    expect(createQueue).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'attendance',
        monitor_auto_print: true,
        status: 'active',
        visibility: 'unlisted',
        name: 'Community day',
        occurrences: expect.arrayContaining([
          expect.objectContaining({ startsAt: expect.any(String), endsAt: expect.any(String) }),
        ]),
      }),
    ),
  );
});
