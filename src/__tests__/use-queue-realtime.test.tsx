import { act, render } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { useQueueRealtimeSignal } from '@/hooks/use-queue-realtime';
jest.mock('@/lib/token-store', () => ({ getToken: async () => 'token' }));
jest.mock('@/lib/api-url', () => ({ WS_URL: 'ws://localhost/ws' }));
class Socket {
  static OPEN = 1;
  static instances: Socket[] = [];
  readyState = 1;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  send = jest.fn();
  close = jest.fn();
  constructor() {
    Socket.instances.push(this);
  }
}
const original = global.WebSocket;
let resume: (value: AppStateStatus) => void;
const remove = jest.fn();
function Probe({ onSignal }: { onSignal: jest.Mock }) {
  useQueueRealtimeSignal('q', onSignal);
  return null;
}
beforeEach(() => {
  Socket.instances = [];
  global.WebSocket = Socket as unknown as typeof WebSocket;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    resume = listener;
    return { remove };
  });
});
afterEach(() => {
  global.WebSocket = original;
  jest.restoreAllMocks();
});
it('invalidates on shift events, reconnect and foreground without opening another socket', async () => {
  const signal = jest.fn();
  const ui = await render(<Probe onSignal={signal} />);
  const ws = Socket.instances[0];
  await act(async () => {
    ws.onopen?.();
  });
  expect(ws.send).toHaveBeenCalledWith(
    JSON.stringify({ type: 'subscribe', queueId: 'q', token: 'token' }),
  );
  await act(async () => {
    ws.onmessage?.({ data: JSON.stringify({ type: 'subscribed' }) });
    ws.onmessage?.({ data: JSON.stringify({ type: 'shift' }) });
    resume('active');
  });
  expect(signal.mock.calls.map((call) => call[0])).toEqual(['reconnect', 'shift', 'reconnect']);
  expect(Socket.instances).toHaveLength(1);
  await ui.unmount();
  expect(remove).toHaveBeenCalled();
  expect(ws.close).toHaveBeenCalled();
});
