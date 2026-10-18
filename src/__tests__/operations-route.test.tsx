import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import QueueOperationsScreen from '@/app/[locale]/(app)/owner/queues/[id]/operations';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getQueueById } from '@/lib/api/queues';
import { operationsPreview } from '@/lib/operations-preview';

let mockQueueId = 'first';
let mockDate: string | undefined;
let mockSetParams: jest.Mock;
let mockLanguage = 'en';
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: mockLanguage } }),
}));
jest.mock('expo-router', () => ({
  Stack: {
    Screen: ({ options }: { options: { headerTitle?: () => ReactNode } }) =>
      options.headerTitle?.() ?? null,
  },
  useLocalSearchParams: () => (mockDate ? { id: mockQueueId, date: mockDate } : { id: mockQueueId }),
  useRouter: () => ({
    setParams: (params: { date?: string }) => mockSetParams(params),
  }),
  useFocusEffect: (callback: () => void) =>
    jest.requireActual('react').useEffect(callback, [callback]),
}));
jest.mock('@/components/date-input', () => ({
  DateInput: ({
    value,
    onChange,
    accessibilityLabel,
  }: {
    value: string;
    onChange: (value: string) => void;
    accessibilityLabel: string;
  }) =>
    jest.requireActual('react').createElement(jest.requireActual('react-native').TextInput, {
      value,
      onChangeText: onChange,
      accessibilityLabel,
    }),
}));
jest.mock('@/hooks/use-operations-realtime', () => ({ useOperationsRealtimeSignal: jest.fn() }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/lib/api/queues', () => ({ getQueueById: jest.fn() }));
jest.mock('@/lib/api-client', () => {
  class ApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return { apiFetch: jest.fn(), ApiError };
});
jest.mock('@/components/operations-room', () => ({
  OperationsRoom: ({ model }: { model: { orgId: string } }) =>
    jest
      .requireActual('react')
      .createElement(jest.requireActual('react-native').Text, null, model.orgId),
}));
beforeEach(() => {
  mockQueueId = 'first';
  mockDate = undefined;
  mockSetParams = jest.fn((params: { date?: string }) => {
    mockDate = params.date;
  });
  mockLanguage = 'en';
  (apiFetch as jest.Mock).mockReset();
  (getQueueById as jest.Mock).mockReset().mockResolvedValue({ organization_id: 'org' });
});

it('places date navigation in the centered screen header', async () => {
  (apiFetch as jest.Mock).mockResolvedValue({
    ...operationsPreview('2026-10-15'),
    date: '2026-10-15',
    today: '2026-10-16',
  });
  const ui = await render(<QueueOperationsScreen />);
  const header = within(ui.getByTestId('operations-header'));
  await waitFor(() => expect(header.getByLabelText('operations.room.selectDate')).toBeTruthy());
  expect(header.getByRole('button', { name: 'operations.room.previousDay' })).toBeTruthy();
  expect(header.getByRole('button', { name: 'operations.room.nextDay' })).toBeTruthy();
  expect(ui.getAllByLabelText('operations.room.selectDate')).toHaveLength(1);
});

it('reloads localized historical configuration when the UI language changes', async () => {
  (apiFetch as jest.Mock).mockResolvedValue(operationsPreview('2026-10-15'));
  const ui = await render(<QueueOperationsScreen />);
  await waitFor(() =>
    expect(apiFetch).toHaveBeenCalledWith(
      '/api/orgs/org/operations/timeline?queueId=first&locale=en',
    ),
  );
  mockLanguage = 'es';
  await ui.rerender(<QueueOperationsScreen />);
  await waitFor(() =>
    expect(apiFetch).toHaveBeenLastCalledWith(
      '/api/orgs/org/operations/timeline?queueId=first&locale=es',
    ),
  );
});

it('automatically refreshes the default day when opening time arrives', async () => {
  const previous = {
    ...operationsPreview('2026-10-15'),
    orgId: 'before-opening',
    date: '2026-10-15',
    today: '2026-10-16',
    latestDate: '2026-10-15',
    serverNow: '2026-10-16T08:59:59+04:00',
    nextDayAvailableAt: '2026-10-16T09:00:00+04:00',
  };
  const opened = {
    ...operationsPreview('2026-10-16'),
    orgId: 'after-opening',
    date: '2026-10-16',
    today: '2026-10-16',
    latestDate: '2026-10-16',
    serverNow: '2026-10-16T09:00:01+04:00',
  };
  (apiFetch as jest.Mock).mockResolvedValueOnce(previous).mockResolvedValueOnce(opened);
  jest.useFakeTimers();
  const ui = await render(<QueueOperationsScreen />);
  try {
    await waitFor(() => expect(ui.getByText('before-opening')).toBeTruthy());
    await act(async () => {
      jest.advanceTimersByTime(2001);
    });
    await waitFor(() => expect(ui.getByText('after-opening')).toBeTruthy());
    expect(ui.getByLabelText('operations.room.selectDate').props.value).toBe('2026-10-16');
  } finally {
    await ui.unmount();
    jest.useRealTimers();
  }
});

it('defaults to the latest started day and blocks next until opening', async () => {
  (apiFetch as jest.Mock).mockResolvedValue({
    ...operationsPreview('2026-10-15'),
    date: '2026-10-15',
    today: '2026-10-16',
    latestDate: '2026-10-15',
    serverNow: '2026-10-16T00:30:00+04:00',
    nextDayAvailableAt: '2026-10-16T09:00:00+04:00',
  });
  const ui = await render(<QueueOperationsScreen />);
  await waitFor(() =>
    expect(ui.getByLabelText('operations.room.selectDate').props.value).toBe('2026-10-15'),
  );
  expect(ui.getByLabelText('operations.room.nextDay')).toBeDisabled();
  await fireEvent.changeText(ui.getByLabelText('operations.room.selectDate'), '2026-10-16');
  expect(apiFetch).toHaveBeenCalledTimes(1);
});

it('shows the Pro restriction without substituting sample data', async () => {
  (apiFetch as jest.Mock).mockRejectedValue(new ApiError('premium_required', 402, ''));
  const ui = await render(<QueueOperationsScreen />);
  await waitFor(() => expect(ui.getByText('operations.room.premiumRequired')).toBeTruthy());
  expect(ui.queryByText('sample-org')).toBeNull();
  expect(apiFetch).toHaveBeenCalledWith(
    '/api/orgs/org/operations/timeline?queueId=first&locale=en',
  );
});

it('keeps standalone queues explicit while the organization dashboard is being implemented', async () => {
  (getQueueById as jest.Mock).mockResolvedValue({ organization_id: null });
  const ui = await render(<QueueOperationsScreen />);
  await waitFor(() => expect(ui.getByText('operations.room.standalone')).toBeTruthy());
  expect(apiFetch).not.toHaveBeenCalled();
});

it('ignores an old response when the owner changes queues', async () => {
  let finish: (value: unknown) => void = () => {};
  (apiFetch as jest.Mock)
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValueOnce({ ...operationsPreview('2026-10-15'), orgId: 'new-org' });
  const ui = await render(<QueueOperationsScreen />);
  await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
  mockQueueId = 'second';
  await ui.rerender(<QueueOperationsScreen />);
  await waitFor(() => expect(ui.getByText('new-org')).toBeTruthy());
  await act(async () => {
    finish({ ...operationsPreview('2026-10-15'), orgId: 'old-org' });
  });
  expect(ui.getByText('new-org')).toBeTruthy();
  expect(ui.queryByText('old-org')).toBeNull();
});

it('fetches only the selected date and ignores stale day responses while returning to today', async () => {
  const today = {
    ...operationsPreview('2026-10-16'),
    date: '2026-10-16',
    today: '2026-10-16',
    orgId: 'today-org',
  };
  let finish: (value: unknown) => void = () => {};
  (apiFetch as jest.Mock)
    .mockResolvedValueOnce(today)
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValueOnce({ ...today, orgId: 'returned-today' });
  const ui = await render(<QueueOperationsScreen />);
  await waitFor(() => expect(ui.getByText('today-org')).toBeTruthy());
  await fireEvent.press(ui.getByLabelText('operations.room.previousDay'));
  expect(mockSetParams).toHaveBeenCalledWith({ date: '2026-10-15' });
  await ui.rerender(<QueueOperationsScreen />);
  await waitFor(() =>
    expect(apiFetch).toHaveBeenNthCalledWith(
      2,
      '/api/orgs/org/operations/timeline?queueId=first&locale=en&date=2026-10-15',
    ),
  );
  expect(ui.queryByText('today-org')).toBeNull();
  await fireEvent.press(ui.getByLabelText('operations.room.nextDay'));
  // Returning to the latest day clears the URL param instead of pinning it.
  expect(mockSetParams).toHaveBeenLastCalledWith({ date: undefined });
  await ui.rerender(<QueueOperationsScreen />);
  await waitFor(() => expect(ui.getByText('returned-today')).toBeTruthy());
  await act(async () => {
    finish({
      ...operationsPreview('2026-10-15'),
      date: '2026-10-15',
      today: '2026-10-16',
      orgId: 'stale-history',
    });
  });
  expect(ui.queryByText('stale-history')).toBeNull();
  expect(ui.getByLabelText('operations.room.nextDay')).toBeDisabled();
});

it('opens the day carried by the URL so a reload stays on it', async () => {
  mockDate = '2026-10-15';
  (apiFetch as jest.Mock).mockResolvedValue({
    ...operationsPreview('2026-10-15'),
    date: '2026-10-15',
    today: '2026-10-16',
    orgId: 'url-day',
  });
  const ui = await render(<QueueOperationsScreen />);
  await waitFor(() =>
    expect(apiFetch).toHaveBeenCalledWith(
      '/api/orgs/org/operations/timeline?queueId=first&locale=en&date=2026-10-15',
    ),
  );
  expect(ui.getByText('url-day')).toBeTruthy();
  expect(ui.getByLabelText('operations.room.selectDate').props.value).toBe('2026-10-15');
});

it('encodes the URL date so it cannot inject extra query parameters', async () => {
  // The date is user-editable on web; a raw & would append a backend param.
  mockDate = '2026-10-15&queueId=5cc406cf-d74a-4b5d-9aee-a6773074c92b';
  (apiFetch as jest.Mock).mockResolvedValue(operationsPreview('2026-10-15'));
  await render(<QueueOperationsScreen />);
  await waitFor(() => expect(apiFetch).toHaveBeenCalled());
  expect(apiFetch).toHaveBeenCalledWith(
    '/api/orgs/org/operations/timeline?queueId=first&locale=en&date=2026-10-15%26queueId%3D5cc406cf-d74a-4b5d-9aee-a6773074c92b',
  );
});

it('offers a way back to today when a stale URL date is rejected', async () => {
  mockDate = '2099-01-01';
  (apiFetch as jest.Mock).mockRejectedValue(new ApiError('invalid_date', 400, ''));
  const ui = await render(<QueueOperationsScreen />);
  await waitFor(() => expect(ui.getByText('operations.room.loadFailed')).toBeTruthy());
  await fireEvent.press(ui.getByText('operations.room.backToToday'));
  expect(mockSetParams).toHaveBeenCalledWith({ date: undefined });
});
