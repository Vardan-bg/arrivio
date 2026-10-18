import { fireEvent, render } from '@testing-library/react-native';
import { OperationsApplyConfiguration } from '@/components/operations-apply-configuration';
import { apiFetch, ApiError } from '@/lib/api-client';
jest.mock('@/lib/api-client', () => {
  class ApiError extends Error {
    code?: string;
    constructor(message: string, _status: number, _path: string, code: string) {
      super(message);
      this.code = code;
    }
  }
  return { apiFetch: jest.fn(), ApiError };
});
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
const changes = [{ operatorId: 'op', add: ['a'], remove: ['b'] }];
const preview = {
  revision: 'current-revision',
  changed: true,
  affectedQueues: 2,
  operators: [
    {
      operatorId: 'op',
      name: 'Alex',
      add: [{ id: 'a', name: 'Banking' }],
      remove: [{ id: 'b', name: 'Insurance' }],
    },
  ],
};
beforeEach(() => {
  jest.mocked(apiFetch).mockReset();
});
it('does not write until live review and explicit confirmation, then refreshes', async () => {
  const onApplied = jest.fn();
  jest.mocked(apiFetch).mockResolvedValueOnce(preview).mockResolvedValueOnce({ applied: true });
  const ui = await render(
    <OperationsApplyConfiguration queueId="queue" changes={changes} onApplied={onApplied} />,
  );
  expect(apiFetch).not.toHaveBeenCalled();
  await fireEvent.press(ui.getByRole('button', { name: 'operations.apply.review' }));
  expect(apiFetch).toHaveBeenCalledWith('/api/queues/queue/operations/configuration/preview', {
    method: 'POST',
    body: { changes },
  });
  expect(ui.getByText('Alex')).toBeTruthy();
  expect(ui.getByText('Banking')).toBeTruthy();
  expect(ui.getByText('operations.apply.shared')).toBeTruthy();
  await fireEvent.press(ui.getByRole('button', { name: 'operations.apply.confirm' }));
  expect(apiFetch).toHaveBeenLastCalledWith('/api/queues/queue/operations/configuration/apply', {
    method: 'POST',
    body: { changes, revision: 'current-revision' },
  });
  expect(onApplied).toHaveBeenCalledTimes(1);
  expect(ui.getByText('operations.apply.success')).toBeTruthy();
});
it('discards an old review when edits change, and Cancel never writes', async () => {
  jest.mocked(apiFetch).mockResolvedValue(preview);
  const onApplied = jest.fn();
  const ui = await render(
    <OperationsApplyConfiguration queueId="queue" changes={changes} onApplied={onApplied} />,
  );
  await fireEvent.press(ui.getByRole('button', { name: 'operations.apply.review' }));
  await fireEvent.press(ui.getByRole('button', { name: 'common.cancel' }));
  expect(apiFetch).toHaveBeenCalledTimes(1);
  await fireEvent.press(ui.getByRole('button', { name: 'operations.apply.review' }));
  await ui.rerender(
    <OperationsApplyConfiguration
      queueId="queue"
      changes={[{ operatorId: 'op', add: ['c'], remove: [] }]}
      onApplied={onApplied}
    />,
  );
  expect(ui.queryByRole('button', { name: 'operations.apply.confirm' })).toBeNull();
  expect(onApplied).not.toHaveBeenCalled();
});
it('blocks no-op apply and reports a stale live configuration without claiming success', async () => {
  const onApplied = jest.fn();
  jest.mocked(apiFetch).mockResolvedValueOnce({ ...preview, changed: false });
  const ui = await render(
    <OperationsApplyConfiguration queueId="queue" changes={changes} onApplied={onApplied} />,
  );
  await fireEvent.press(ui.getByRole('button', { name: 'operations.apply.review' }));
  expect(ui.getByRole('button', { name: 'operations.apply.confirm' })).toBeDisabled();
  await fireEvent.press(ui.getByRole('button', { name: 'common.cancel' }));
  jest
    .mocked(apiFetch)
    .mockResolvedValueOnce(preview)
    .mockRejectedValueOnce(new ApiError('changed', 409, '', 'configuration_changed'));
  await fireEvent.press(ui.getByRole('button', { name: 'operations.apply.review' }));
  await fireEvent.press(ui.getByRole('button', { name: 'operations.apply.confirm' }));
  expect(ui.getByText('operations.apply.configuration_changed')).toBeTruthy();
  expect(onApplied).not.toHaveBeenCalled();
});
