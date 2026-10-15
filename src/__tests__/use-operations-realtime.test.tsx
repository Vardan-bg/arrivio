import { act, render } from '@testing-library/react-native';
import { useOperationsRealtimeSignal } from '@/hooks/use-operations-realtime';
import { getToken } from '@/lib/token-store';
jest.mock('@/lib/token-store', () => ({ getToken: jest.fn().mockResolvedValue('token') }));
class Socket {
  static OPEN = 1;
  static instances: Socket[] = [];
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  send = jest.fn();
  close = jest.fn();
  constructor() {
    Socket.instances.push(this);
  }
}
const originalSocket = global.WebSocket;
function Probe({ org = 'org', onSignal }: { org?: string; onSignal: () => void }) {
  useOperationsRealtimeSignal(org, onSignal);
  return null;
}
beforeEach(() => {
  jest.useFakeTimers();
  Socket.instances = [];
  global.WebSocket = Socket as unknown as typeof WebSocket;
});
afterEach(() => {
  global.WebSocket = originalSocket;
  jest.useRealTimers();
});
it('subscribes once, refreshes on reconnect acknowledgement and coalesces a burst', async () => {
  try {
    const signal = jest.fn();
    const ui = await render(<Probe onSignal={signal} />);
    const ws = Socket.instances[0];
    await act(async () => {
      ws.onopen?.();
    });
    expect(getToken).toHaveBeenCalled();
    expect(ws.send).toHaveBeenCalledWith(
      JSON.stringify({ type: 'subscribe_operations', orgId: 'org', token: 'token' }),
    );
    await act(async () => {
      ws.onmessage?.({ data: JSON.stringify({ type: 'subscribed_operations' }) });
      ws.onmessage?.({ data: JSON.stringify({ type: 'operations' }) });
      ws.onmessage?.({ data: JSON.stringify({ type: 'operations' }) });
      jest.advanceTimersByTime(50);
    });
    expect(signal).toHaveBeenCalledTimes(1);
    const newSignal = jest.fn();
    await ui.rerender(<Probe onSignal={newSignal} />);
    expect(Socket.instances).toHaveLength(1);
    await act(async () => {
      ws.onmessage?.({ data: JSON.stringify({ type: 'operations' }) });
      jest.advanceTimersByTime(50);
    });
    expect(newSignal).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});
it('closes an old scope and cancels pending refreshes on unmount', async () => {
  try {
    const signal = jest.fn();
    const ui = await render(<Probe onSignal={signal} />);
    const ws = Socket.instances[0];
    await ui.rerender(<Probe org="another" onSignal={signal} />);
    expect(ws.close).toHaveBeenCalled();
    expect(Socket.instances).toHaveLength(2);
    await act(async () => {
      Socket.instances[1].onmessage?.({ data: JSON.stringify({ type: 'operations' }) });
    });
    await ui.unmount();
    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    expect(signal).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});
