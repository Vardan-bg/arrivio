import { act, render, waitFor } from '@testing-library/react-native';
import QueueOperationsScreen from '@/app/[locale]/(app)/owner/queues/[id]/operations';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getQueueById } from '@/lib/api/queues';
import { operationsPreview } from '@/lib/operations-preview';

let mockQueueId = 'first';
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: mockQueueId }),
  useFocusEffect: (callback: () => void) =>
    jest.requireActual('react').useEffect(callback, [callback]),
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
  (apiFetch as jest.Mock).mockReset();
  (getQueueById as jest.Mock).mockReset().mockResolvedValue({ organization_id: 'org' });
});

it('shows the Pro restriction without substituting sample data', async () => {
  (apiFetch as jest.Mock).mockRejectedValue(new ApiError('premium_required', 402, ''));
  const ui = await render(<QueueOperationsScreen />);
  await waitFor(() => expect(ui.getByText('operations.room.premiumRequired')).toBeTruthy());
  expect(ui.queryByText('sample-org')).toBeNull();
  expect(apiFetch).toHaveBeenCalledWith('/api/orgs/org/operations/timeline?queueId=first');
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
