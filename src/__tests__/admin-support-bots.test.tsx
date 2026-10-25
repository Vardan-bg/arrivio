import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { AdminSupportBots } from '@/components/admin-support-bots';
import { getAdminSupportBotSettings, setAdminSupportBotsEnabled } from '@/lib/api/admin';
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react') as typeof import('react');
  return {
    useFocusEffect: (callback: () => void | (() => void)) => React.useEffect(callback, [callback]),
  };
});
jest.mock('@/lib/api/admin', () => ({
  getAdminSupportBotSettings: jest.fn(),
  setAdminSupportBotsEnabled: jest.fn(),
}));
beforeEach(() => {
  jest.clearAllMocks();
  jest
    .mocked(getAdminSupportBotSettings)
    .mockReset()
    .mockResolvedValue({ enabled: true, configured: true });
  jest
    .mocked(setAdminSupportBotsEnabled)
    .mockReset()
    .mockImplementation(async (enabled) => ({ enabled, configured: true }));
});
it('loads the stored state and saves both positions of the global switch', async () => {
  const ui = await render(<AdminSupportBots />);
  await ui.findByText('adminSupportBots.on');
  const control = ui.getByLabelText('adminSupportBots.toggle');
  await fireEvent(control, 'valueChange', false);
  await ui.findByText('adminSupportBots.off');
  expect(setAdminSupportBotsEnabled).toHaveBeenCalledWith(false);
  await fireEvent(control, 'valueChange', true);
  await ui.findByText('adminSupportBots.on');
  expect(setAdminSupportBotsEnabled).toHaveBeenCalledWith(true);
});
it('shows the persisted paused state on a fresh mount', async () => {
  jest.mocked(getAdminSupportBotSettings).mockResolvedValue({ enabled: false, configured: true });
  const ui = await render(<AdminSupportBots />);
  await ui.findByText('adminSupportBots.off');
  expect(ui.getByLabelText('adminSupportBots.toggle')).toHaveProp('value', false);
});
it('keeps an unknown state disabled and supports retry after a load error', async () => {
  jest.mocked(getAdminSupportBotSettings).mockRejectedValueOnce(new Error('offline'));
  const ui = await render(<AdminSupportBots />);
  await ui.findByText('adminSupportBots.loadFailed');
  expect(ui.getByLabelText('adminSupportBots.toggle')).toHaveProp('disabled', true);
  await fireEvent.press(ui.getByText('common.retry'));
  await ui.findByText('adminSupportBots.on');
});
it('rechecks the server when a save acknowledgement is lost', async () => {
  jest.mocked(setAdminSupportBotsEnabled).mockRejectedValueOnce(new Error('lost response'));
  const ui = await render(<AdminSupportBots />);
  await ui.findByText('adminSupportBots.on');
  jest.mocked(getAdminSupportBotSettings).mockResolvedValue({ enabled: false, configured: true });
  await fireEvent(ui.getByLabelText('adminSupportBots.toggle'), 'valueChange', false);
  await ui.findByText('adminSupportBots.saveFailed');
  await ui.findByText('adminSupportBots.off');
  await waitFor(() => expect(getAdminSupportBotSettings).toHaveBeenCalledTimes(2));
});
