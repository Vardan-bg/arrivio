import { act, render } from '@testing-library/react-native';

import { LoadingBar } from '@/components/loading-bar';
import { beginRequest, endRequest } from '@/lib/net-activity';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

describe('LoadingBar (navigation progress)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('stays hidden for quick requests and appears for slow ones', async () => {
    const { queryByTestId } = await render(<LoadingBar />);
    expect(queryByTestId('loading-bar')).toBeNull();

    await act(async () => {
      beginRequest();
    });
    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    // Still under the show-delay: fast calls must not flash.
    expect(queryByTestId('loading-bar')).toBeNull();

    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    expect(queryByTestId('loading-bar')).toBeTruthy();

    await act(async () => {
      endRequest();
    });
    expect(queryByTestId('loading-bar')).toBeNull();
  });
});
