import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CreateQueueScreen from '@/app/[locale]/(app)/queues/create';
import { createQueue } from '@/lib/api/queues';
import { geocodeAddress } from '@/lib/api/geo';

const mockUser = { id: 'owner' };
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/auth', () => ({
  useAuth: () => ({ user: mockUser, refreshProfile: jest.fn().mockResolvedValue(undefined) }),
}));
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
jest.mock('@/lib/api/geo', () => ({ geocodeAddress: jest.fn() }));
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

async function fillManualAddress(ui: Awaited<ReturnType<typeof render>>) {
  await fireEvent.press(ui.getByText('queue.modeBooking'));
  await fireEvent.changeText(ui.getByLabelText('queue.name'), 'Clinic');
  await fireEvent.changeText(ui.getByLabelText('queue.address'), '1 Main Street');
  await fireEvent.press(ui.getByRole('button', { name: 'queue.selectCountry' }));
  await fireEvent.changeText(ui.getByLabelText('picker.search'), 'AM');
  await fireEvent.press(ui.getByRole('button', { name: 'Armenia' }));
  await fireEvent.changeText(ui.getByLabelText('queue.city'), 'A village outside the city list');
}

it('saves a manually entered address and arbitrary city without coordinates', async () => {
  const ui = await render(<CreateQueueScreen />);
  await fillManualAddress(ui);
  await fireEvent.press(ui.getByText('common.next'));
  expect(ui.getByText('queue.workingHours')).toBeTruthy();
  await fireEvent.press(ui.getByText('common.next'));
  await fireEvent.press(ui.getByText('queue.create'));
  await waitFor(() =>
    expect(createQueue).toHaveBeenCalledWith(
      expect.objectContaining({
        address: '1 Main Street',
        city: 'A village outside the city list',
        country_code: 'AM',
        latitude: null,
        longitude: null,
      }),
    ),
  );
});

it('allows proceeding when address lookup fails', async () => {
  jest.mocked(geocodeAddress).mockResolvedValueOnce(null);
  const ui = await render(<CreateQueueScreen />);
  await fillManualAddress(ui);
  await fireEvent.press(ui.getByRole('button', { name: 'org.locate' }));
  expect(await ui.findByText('org.locateFailed')).toBeTruthy();
  await fireEvent.press(ui.getByText('common.next'));
  expect(ui.getByText('queue.workingHours')).toBeTruthy();
});

it('clears an old map pin after an address edit and ignores a lookup for the old address', async () => {
  let resolveLookup!: (value: any) => void;
  jest.mocked(geocodeAddress).mockReturnValueOnce(
    new Promise((resolve) => {
      resolveLookup = resolve;
    }),
  );
  const ui = await render(<CreateQueueScreen />);
  await fillManualAddress(ui);
  await fireEvent.press(ui.getByText('Pick location'));
  await waitFor(() => expect(ui.getByLabelText('queue.address').props.value).toBe('1 Main Street'));
  const lookupPress = fireEvent.press(ui.getByRole('button', { name: 'org.locate' }));
  await waitFor(() => expect(geocodeAddress).toHaveBeenCalled());
  await fireEvent.changeText(ui.getByLabelText('queue.address'), '2 Other Street');
  await act(async () => resolveLookup({ latitude: 41, longitude: 45 }));
  await lookupPress;
  await waitFor(() => expect(ui.getByRole('button', { name: 'org.locate' })).not.toBeDisabled());
  await fireEvent.press(ui.getByText('common.next'));
  await fireEvent.press(ui.getByText('common.next'));
  await fireEvent.press(ui.getByText('queue.create'));
  await waitFor(() =>
    expect(createQueue).toHaveBeenCalledWith(
      expect.objectContaining({
        address: '2 Other Street',
        latitude: null,
        longitude: null,
      }),
    ),
  );
});

it.each([2, 3, 4])('requires an explicit type before jumping to step %i', async (step) => {
  const ui = await render(<CreateQueueScreen />);
  expect(ui.getByText('queue.pickMode')).toBeTruthy();
  expect(ui.getAllByRole('radio', { checked: false })).toHaveLength(2);
  expect(ui.queryByText('queue.scopeOrg')).toBeNull();
  await fireEvent.press(ui.getByLabelText(`queue.form.step${step}`));
  expect(ui.getByText('queue.pickMode')).toBeTruthy();
  expect(ui.getByText('queue.errNoMode')).toBeTruthy();
  expect(ui.queryByLabelText('queue.name')).toBeNull();
  expect(createQueue).not.toHaveBeenCalled();
});

it('clears the type error on selection and still prevents skipping required details', async () => {
  const ui = await render(<CreateQueueScreen />);
  await fireEvent.press(ui.getByLabelText('queue.form.step2'));
  await fireEvent.press(ui.getByText('queue.modeBooking'));
  expect(ui.queryByText('queue.errNoMode')).toBeNull();
  expect(ui.getByLabelText('queue.name')).toBeTruthy();
  await fireEvent.press(ui.getByLabelText('queue.form.step4'));
  expect(ui.getByText('queue.errNoName')).toBeTruthy();
  expect(createQueue).not.toHaveBeenCalled();
});

it('switches booking payment and schedule fields to attendance fields when the type changes', async () => {
  const ui = await render(<CreateQueueScreen />);
  await fireEvent.press(ui.getByText('queue.modeBooking'));
  expect(ui.getByText('queue.paidQueue')).toBeTruthy();
  expect(ui.queryByLabelText('queue.capacity')).toBeNull();
  await fireEvent.changeText(ui.getByLabelText('queue.name'), 'Community day');
  await fireEvent.press(ui.getByText('Pick location'));
  await waitFor(() => expect(ui.getByLabelText('queue.address').props.value).toBe('1 Main Street'));
  await fireEvent.press(ui.getByText('common.next'));
  expect(ui.getByText('queue.workingHours')).toBeTruthy();
  expect(ui.getByText('queue.slotConfig')).toBeTruthy();
  expect(ui.queryByText('attendance.eventTime')).toBeNull();
  await fireEvent.press(ui.getByLabelText('queue.form.step1'));
  expect(ui.getByRole('radio', { name: /queue.modeBooking/, checked: true })).toBeTruthy();
  await fireEvent.press(ui.getByText('queue.modeAttendance'));
  expect(ui.getByLabelText('queue.capacity')).toBeTruthy();
  expect(ui.getByLabelText('queue.name').props.value).toBe('Community day');
  expect(ui.queryByText('queue.paidQueue')).toBeNull();
  await fireEvent.press(ui.getByText('common.next'));
  expect(ui.getByText('attendance.eventTime')).toBeTruthy();
  expect(ui.queryByText('queue.workingHours')).toBeNull();
  expect(ui.queryByText('queue.slotConfig')).toBeNull();
});

it('does not carry attendance capacity into a booking when the owner changes type', async () => {
  const ui = await render(<CreateQueueScreen />);
  await fireEvent.press(ui.getByText('queue.modeAttendance'));
  await fireEvent.changeText(ui.getByLabelText('queue.capacity'), '25');
  await fireEvent.changeText(ui.getByLabelText('queue.name'), 'Clinic');
  await fireEvent.press(ui.getByText('Pick location'));
  await waitFor(() => expect(ui.getByLabelText('queue.address').props.value).toBe('1 Main Street'));
  await fireEvent.press(ui.getByLabelText('queue.form.step1'));
  await fireEvent.press(ui.getByText('queue.modeBooking'));
  await fireEvent.press(ui.getByText('common.next'));
  await fireEvent.press(ui.getByText('common.next'));
  expect(ui.queryByText('queue.capacity')).toBeNull();
  await fireEvent.press(ui.getByLabelText('queue.form.step3'));
  expect(ui.getByRole('checkbox', { name: 'queue.addSelfAsOperator' })).toBeChecked();
  await fireEvent.press(ui.getByRole('checkbox', { name: 'queue.addSelfAsOperator' }));
  await fireEvent.press(ui.getByText('common.next'));
  await fireEvent.press(ui.getByText('queue.create'));
  await waitFor(() =>
    expect(createQueue).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'booking',
        capacity: null,
        monitor_qr_scanner: false,
        add_self_as_operator: false,
      }),
    ),
  );
});

it('creates attendance dates with queue-wide automatic printing and no printer setup', async () => {
  const ui = await render(<CreateQueueScreen />);
  await fireEvent.press(ui.getByText('queue.modeAttendance'));
  await fireEvent.changeText(ui.getByLabelText('queue.capacity'), '25');
  await fireEvent.changeText(ui.getByLabelText('queue.name'), 'Community day');
  await fireEvent.press(ui.getByText('Pick location'));
  await waitFor(() => expect(ui.getByLabelText('queue.address').props.value).toBe('1 Main Street'));
  await fireEvent.press(ui.getByText('common.next'));
  expect(ui.getByText('attendance.eventTime')).toBeTruthy();
  expect(ui.queryByText('queue.workingHours')).toBeNull();
  expect(ui.queryByText('queue.slotConfig')).toBeNull();
  expect(ui.queryByText('queue.printing.chooseAndTest')).toBeNull();
  expect(ui.getByRole('checkbox', { name: 'queue.addSelfAsOperator' })).toBeChecked();
  await fireEvent.press(ui.getByText('launch.wizard.equipment'));
  const scannerCheckbox = ui.getByRole('checkbox', { name: 'queue.monitorQrScanner' });
  expect(scannerCheckbox).not.toBeChecked();
  await fireEvent.press(scannerCheckbox);
  await fireEvent.press(ui.getByRole('checkbox', { name: 'queue.printing.autoPrint' }));
  await fireEvent.press(ui.getByText('common.next'));
  expect(ui.getByText('queue.form.sharing')).toBeTruthy();
  await fireEvent.press(ui.getByText('queue.create'));
  await waitFor(() =>
    expect(createQueue).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'attendance',
        add_self_as_operator: true,
        monitor_auto_print: true,
        monitor_qr_scanner: true,
        status: 'active',
        visibility: 'unlisted',
        name: 'Community day',
        capacity: 25,
        occurrences: expect.arrayContaining([
          expect.objectContaining({
            startsAt: expect.any(String),
            endsAt: expect.any(String),
            capacity: 25,
          }),
        ]),
      }),
    ),
  );
});

it('defaults listed organization queues to no operator while preserving an explicit choice', async () => {
  const ui = await render(<CreateQueueScreen />);
  await fireEvent.press(ui.getByText('queue.modeBooking'));
  await fireEvent.changeText(ui.getByLabelText('queue.name'), 'Clinic');
  await fireEvent.press(ui.getByText('Pick location'));
  await waitFor(() => expect(ui.getByLabelText('queue.address').props.value).toBe('1 Main Street'));
  await fireEvent.press(ui.getByText('common.next'));
  expect(ui.getByRole('checkbox', { name: 'queue.addSelfAsOperator' })).toBeChecked();
  await fireEvent.press(ui.getByText('common.next'));
  await fireEvent.press(ui.getByText('queue.scopeOrg'));
  await fireEvent.press(ui.getByLabelText('queue.form.step3'));
  expect(ui.getByRole('checkbox', { name: 'queue.addSelfAsOperator' })).not.toBeChecked();
  await fireEvent.press(ui.getByRole('checkbox', { name: 'queue.addSelfAsOperator' }));
  await fireEvent.press(ui.getByText('common.next'));
  await fireEvent.press(ui.getByText('queue.create'));
  await waitFor(() =>
    expect(createQueue).toHaveBeenCalledWith(
      expect.objectContaining({
        organization_id: 'org',
        visibility: 'listed',
        add_self_as_operator: true,
      }),
    ),
  );
});
