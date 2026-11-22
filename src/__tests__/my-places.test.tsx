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

const placesApi = () => jest.requireMock('@/lib/api/places');
const ticketsApi = () => jest.requireMock('@/lib/api/tickets');
const attendanceApi = () => jest.requireMock('@/lib/api/attendance');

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

describe('MyPlacesList (bookings and events)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    placesApi().getMyPlaces.mockResolvedValue([]);
    ticketsApi().cancelTicket.mockResolvedValue(undefined);
    attendanceApi().cancelAttendanceRegistration.mockResolvedValue(undefined);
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

  it('shows bookings and events in one list, filtered by type', async () => {
    placesApi().getMyPlaces.mockResolvedValue([booking(), event()]);
    const { getByText, queryByText } = await renderPlaces();

    expect(getByText('Clinic')).toBeTruthy();
    expect(getByText('Jazz Night')).toBeTruthy();

    // Filter to bookings: events are hidden.
    await act(async () => {
      fireEvent.press(getByText('places.bookings'));
    });
    expect(queryByText('Jazz Night')).toBeNull();
    expect(getByText('Clinic')).toBeTruthy();
  });

  it('does not list freed-slot alerts in My places', async () => {
    placesApi().getMyPlaces.mockResolvedValue([booking(), watch()]);
    const { getByText, queryByText } = await renderPlaces();

    expect(getByText('Clinic')).toBeTruthy();
    expect(queryByText('Bank')).toBeNull();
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
