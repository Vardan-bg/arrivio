/** @jest-environment jsdom */
import { Crisp } from 'crisp-sdk-web';
import { supportChat } from '@/lib/support-chat.web';
import { CRISP_WEBSITE_ID } from '@/lib/support-config';

jest.mock('crisp-sdk-web', () => ({
  Crisp: {
    configure: jest.fn(),
    load: jest.fn(),
    session: {
      reset: jest.fn(),
      onLoaded: jest.fn(),
      getIdentifier: jest.fn(() => null),
      setData: jest.fn(),
    },
    chat: { show: jest.fn(), open: jest.fn(), close: jest.fn(), hide: jest.fn() },
  },
}));
jest.mock('@/lib/api-client', () => ({ apiFetch: jest.fn() }));

it('shows the bubble without opening chat, then resets after injection and before opening', async () => {
  supportChat.reset();
  expect(Crisp.load).not.toHaveBeenCalled();
  await supportChat.show('es');
  expect(Crisp.chat.show).toHaveBeenCalledTimes(1);
  expect(Crisp.chat.open).not.toHaveBeenCalled();
  await supportChat.open('es');
  expect(Crisp.configure).toHaveBeenCalledWith(CRISP_WEBSITE_ID, { autoload: false, locale: 'es' });
  expect(jest.mocked(Crisp.load).mock.invocationCallOrder[0]).toBeLessThan(
    jest.mocked(Crisp.session.reset).mock.invocationCallOrder[0],
  );
  expect(jest.mocked(Crisp.session.reset).mock.invocationCallOrder[0]).toBeLessThan(
    jest.mocked(Crisp.chat.open).mock.invocationCallOrder[0],
  );
  await supportChat.open('es');
  expect(Crisp.configure).toHaveBeenCalledTimes(1);
  supportChat.reset();
  expect(Crisp.chat.close).toHaveBeenCalledTimes(1);
  expect(Crisp.chat.hide).not.toHaveBeenCalled();
  expect(Crisp.session.reset).toHaveBeenCalledTimes(2);
});
