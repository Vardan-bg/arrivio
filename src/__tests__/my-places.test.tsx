import { act, fireEvent, render } from '@testing-library/react-native';

import { MyPlacesList } from '@/components/my-places';
import type { Place } from '@/lib/api/places';

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  usePathname: () => '/my',
  // Focus effects behave like a mount effect in tests.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useFocusEffect: (cb: () => void | (() => void)) => require('react').useEffect(cb, [cb]),
}));

jest.mock('@/contexts/auth', () => ({ useAuth: () => ({ user: { id: 'test-user' } }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

jest.mock('@/lib/i18n/href', () => ({ lhref: () => '/' }));

jest.mock('@/lib/api/places', () => ({ getMyPlaces: jest.fn() }));
jest.mock('@/lib/api/tickets', () => ({ cancelTicket: jest.fn() }));
jest.mock('@/lib/api/attendance', () => ({ cancelAttendanceRegistration: jest.fn() }));
jest.mock('@/lib/api/freed-slots', () => ({
  claimFreedSlot: jest.fn(),
  removeSlotWatch: jest.fn(),
}));

const placesApi = () => jest.requireMock('@/lib/api/places');
const ticketsApi = () => jest.requireMock('@/lib/api/tickets');
const attendanceApi = () => jest.requireMock('@/lib/api/attendance');
const freedApi = () => jest.requireMock('@/lib/api/freed-slots');

function booking(over: Partial<Place> = {}): Place {
  return {
    id: 'booking:t1',
    kind: 'booking',
    sourceId: 't1',
    queueId: 'q1',
    title: 'Clinic',
    organizationName: 'Org',
    startsAt: '2026-11-01T09:00:00.000Z',
    endsAt: '2026-11-01T09:30:00.000Z',
    status: 'waiting',
    archived: false,
    reminder: true,
    offer: null,
    actions: ['cancel'],
    occurrenceId: null,
    assignmentId: null,
    booking: { ticketNumber: 'TKT-1', position: 3, clientName: null },
    event: null,
    watch: null,
    ...over,
  };
}

function event(over: Partial<Place> = {}): Place {
  return {
    id: 'event:r1',
    kind: 'event',
    sourceId: 'r1',
    queueId: 'q2',
    title: 'Jazz Night',
    organizationName: 'Venue',
    startsAt: '2026-11-05T20:00:00.000Z',
    endsAt: '2026-11-05T22:00:00.000Z',
    status: 'going',
    archived: false,
    reminder: true,
    offer: null,
    actions: ['cancel'],
    occurrenceId: 'o1',
    assignmentId: null,
    booking: null,
    event: {
      rsvpStatus: 'going',
      attendanceStatus: 'not_checked_in',
      coverImageUrl: null,
      city: null,
      address: null,
    },
    watch: null,
    ...over,
  };
}

function watch(over: Partial<Place> = {}): Place {
  return {
    id: 'watch:w1',
    kind: 'watch',
    sourceId: 'w1',
    queueId: 'q3',
    title: 'Bank',
    organizationName: null,
    startsAt: '2026-11-02T09:00:00.000Z',
    endsAt: '2026-11-02T17:00:00.000Z',
    status: 'waiting',
    archived: false,
    reminder: false,
    offer: null,
    actions: ['manage', 'cancel'],
    occurrenceId: null,
    assignmentId: 'a1',
    booking: null,
    event: null,
    watch: { assignmentName: 'Teller', autoApply: false, missed: false },
    ...over,
  };
}

describe('MyPlacesList (unified My Places tab)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    placesApi().getMyPlaces.mockResolvedValue([]);
    ticketsApi().cancelTicket.mockResolvedValue(undefined);
    attendanceApi().cancelAttendanceRegistration.mockResolvedValue(undefined);
    freedApi().claimFreedSlot.mockResolvedValue(undefined);
    freedApi().removeSlotWatch.mockResolvedValue(undefined);
  });
  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  /** Render and let the focus-load promise settle. */
  async function renderPlaces() {
    const result = await render(<MyPlacesList locale="en" />);
    await act(async () => {
      await Promise.resolve();
    });
    return result;
  }

  it('shows bookings, events and alerts in one list, filtered by type', async () => {
    placesApi().getMyPlaces.mockResolvedValue([booking(), event(), watch()]);
    const { getByText, queryByText } = await renderPlaces();

    expect(getByText('Clinic')).toBeTruthy();
    expect(getByText('Jazz Night')).toBeTruthy();
    expect(getByText('Bank — Teller')).toBeTruthy();

    // Filter to bookings: the other kinds are hidden.
    await act(async () => {
      fireEvent.press(getByText('places.bookings'));
    });
    expect(queryByText('Jazz Night')).toBeNull();
    expect(queryByText('Bank — Teller')).toBeNull();
    expect(getByText('Clinic')).toBeTruthy();
  });

  it('claims a freed-slot offer from the entry', async () => {
    placesApi().getMyPlaces.mockResolvedValue([
      watch({
        status: 'ready',
        offer: { id: 'offer1', slotStart: null, expiresAt: '2026-11-02T10:00:00.000Z', auto: false },
        actions: ['claim', 'manage'],
      }),
    ]);
    const { getByText } = await renderPlaces();

    await act(async () => {
      fireEvent.press(getByText('places.claim'));
      await Promise.resolve();
    });
    expect(freedApi().claimFreedSlot).toHaveBeenCalledWith('offer1');
  });

  it('cancels a booking from the entry', async () => {
    placesApi().getMyPlaces.mockResolvedValue([booking()]);
    const { getByText } = await renderPlaces();

    await act(async () => {
      fireEvent.press(getByText('queue.cancelBooking'));
      await Promise.resolve();
    });
    expect(ticketsApi().cancelTicket).toHaveBeenCalledWith('t1');
  });

  it('keeps past bookings behind the "show past" toggle', async () => {
    placesApi().getMyPlaces.mockResolvedValue([
      booking({ id: 'booking:now', sourceId: 'now', title: 'Now' }),
      booking({
        id: 'booking:old',
        sourceId: 'old',
        title: 'Old',
        archived: true,
        status: 'completed',
        actions: [],
      }),
    ]);
    const { getByText, queryByText } = await renderPlaces();

    expect(getByText('Now')).toBeTruthy();
    expect(queryByText('Old')).toBeNull();

    await act(async () => {
      fireEvent.press(getByText('places.showPast'));
    });
    expect(getByText('Old')).toBeTruthy();
    expect(queryByText('Now')).toBeNull();
  });
});
