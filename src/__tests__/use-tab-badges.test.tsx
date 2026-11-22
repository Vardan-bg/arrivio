import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useTabBadges } from '@/hooks/use-tab-badges';
import type { Place } from '@/lib/api/places';

jest.mock('@/contexts/auth', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));
jest.mock('@/lib/api/places', () => ({ getMyPlaces: jest.fn() }));

const places = () => jest.requireMock('@/lib/api/places').getMyPlaces as jest.Mock;

function place(overrides: Partial<Place>): Place {
  return {
    id: 'place',
    kind: 'booking',
    sourceId: 'source',
    queueId: 'queue',
    title: 'Queue',
    organizationName: null,
    startsAt: null,
    endsAt: null,
    status: 'waiting',
    archived: false,
    reminder: false,
    offer: null,
    actions: [],
    occurrenceId: null,
    assignmentId: null,
    booking: null,
    event: null,
    watch: null,
    ...overrides,
  };
}

const future = new Date(Date.now() + 60_000).toISOString();
const past = new Date(Date.now() - 60_000).toISOString();

describe('useTabBadges', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    places().mockResolvedValue([]);
  });

  it('lights My places for a non-archived booking ticket', async () => {
    places().mockResolvedValue([place({ kind: 'booking' })]);
    const { result, unmount } = await renderHook(() =>
      useTabBadges({ places: true, alerts: true }),
    );
    await waitFor(() => expect(result.current.places).toBe(true));
    expect(result.current.alerts).toBe(false);
    await unmount();
  });

  it('does not light My places for an archived ticket', async () => {
    places().mockResolvedValue([place({ kind: 'booking', archived: true })]);
    const { result, unmount } = await renderHook(() => useTabBadges({ places: true }));
    await waitFor(() => expect(places()).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.places).toBe(false);
    await unmount();
  });

  it('lights Alerts for a waiting watch whose range has not ended', async () => {
    places().mockResolvedValue([
      place({
        kind: 'watch',
        status: 'waiting',
        endsAt: future,
        watch: { assignmentName: null, autoApply: false, missed: false },
      }),
    ]);
    const { result, unmount } = await renderHook(() =>
      useTabBadges({ places: true, alerts: true }),
    );
    await waitFor(() => expect(result.current.alerts).toBe(true));
    expect(result.current.places).toBe(false);
    await unmount();
  });

  it('lights Alerts for a live offer', async () => {
    places().mockResolvedValue([
      place({
        kind: 'watch',
        status: 'ready',
        endsAt: future,
        offer: { id: 'o1', slotStart: null, expiresAt: future, auto: false },
        watch: { assignmentName: null, autoApply: false, missed: false },
      }),
    ]);
    const { result, unmount } = await renderHook(() => useTabBadges({ alerts: true }));
    await waitFor(() => expect(result.current.alerts).toBe(true));
    await unmount();
  });

  it('does not light Alerts for a missed or past alert', async () => {
    places().mockResolvedValue([
      place({
        kind: 'watch',
        status: 'missed',
        endsAt: past,
        watch: { assignmentName: null, autoApply: false, missed: true },
      }),
      place({
        kind: 'watch',
        status: 'waiting',
        endsAt: past,
        watch: { assignmentName: null, autoApply: false, missed: false },
      }),
    ]);
    const { result, unmount } = await renderHook(() => useTabBadges({ alerts: true }));
    await waitFor(() => expect(places()).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.alerts).toBe(false);
    await unmount();
  });

  it('does not read anything when both dots are disabled', async () => {
    const { result, unmount } = await renderHook(() => useTabBadges({}));
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current).toEqual({ places: false, alerts: false });
    expect(places()).not.toHaveBeenCalled();
    await unmount();
  });
});
