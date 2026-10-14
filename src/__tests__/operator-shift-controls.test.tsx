import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { OperatorShiftControls } from '@/components/operator-shift-controls';
import { apiFetch, ApiError } from '@/lib/api-client';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => void) =>
    jest.requireActual('react').useEffect(callback, [callback]),
}));
jest.mock('@/lib/api-client', () => {
  class ApiError extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  }
  return { apiFetch: jest.fn(), ApiError };
});
const fetchMock = apiFetch as jest.Mock;
beforeEach(() => fetchMock.mockReset());

it('starts a shift and shows server-confirmed availability', async () => {
  fetchMock
    .mockResolvedValueOnce({ shift: null })
    .mockResolvedValueOnce({ ok: true })
    .mockResolvedValueOnce({ shift: { id: 's', available: true } });
  const ui = await render(<OperatorShiftControls queueId="q" />);
  await waitFor(() => expect(ui.getByText('operations.shift.start')).toBeTruthy());
  fireEvent.press(ui.getByText('operations.shift.start'));
  await waitFor(() => expect(ui.getByText('operations.shift.available')).toBeTruthy());
  expect(fetchMock).toHaveBeenCalledWith('/api/queues/q/operations/shift', {
    method: 'POST',
    body: { action: 'start' },
  });
});

it('keeps active shift visible when a serving operator cannot end it', async () => {
  fetchMock
    .mockResolvedValueOnce({ shift: { id: 's', available: true } })
    .mockRejectedValueOnce(new ApiError('operator_serving', 409, ''))
    .mockResolvedValueOnce({ shift: { id: 's', available: true } });
  const ui = await render(<OperatorShiftControls queueId="q" />);
  await waitFor(() => expect(ui.getByText('operations.shift.end')).toBeTruthy());
  fireEvent.press(ui.getByText('operations.shift.end'));
  await waitFor(() => expect(ui.getByText('operations.shift.serving')).toBeTruthy());
  expect(ui.getByText('operations.shift.available')).toBeTruthy();
});

it('does not invent an off-shift state when loading fails', async () => {
  fetchMock.mockRejectedValueOnce(new Error('offline'));
  const ui = await render(<OperatorShiftControls queueId="q" />);
  await waitFor(() => expect(ui.getByText('operations.shift.failed')).toBeTruthy());
  expect(ui.queryByText('operations.shift.start')).toBeNull();
});

it('distinguishes currently serving from available on shift', async () => {
  fetchMock.mockResolvedValueOnce({ shift: { id: 's', available: true, serving: true } });
  const ui = await render(<OperatorShiftControls queueId="q" />);
  await waitFor(() => expect(ui.getByText('operations.shift.busy')).toBeTruthy());
  expect(ui.queryByText('operations.shift.available')).toBeNull();
});
