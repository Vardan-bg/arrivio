import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { useAuth } from '@/contexts/auth';

import { QueueOccurrencesSection } from '@/components/queue-occurrences';
import type { AttendanceOccurrence } from '@/lib/api/attendance';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');
jest.mock('@/contexts/locale', () => ({
  useLocale: () => ({ locale: 'en', languages: [] }),
}));
jest.mock('@/contexts/auth', () => ({ useAuth: jest.fn(() => ({ profile: { is_admin: true } })) }));
// `useFocusEffect` is an effect in the app; run its callback once on mount here.
jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useFocusEffect: (callback: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { useEffect } = require('react');
    useEffect(() => {
      const cleanup = callback();
      return typeof cleanup === 'function' ? cleanup : undefined;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
  },
}));
jest.mock('@/lib/api/attendance', () => ({
  getQueueOccurrences: jest.fn(),
  createAttendanceOccurrences: jest.fn(),
  updateAttendanceOccurrence: jest.fn(),
  cancelAttendanceOccurrence: jest.fn(),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const attendanceApi = require('@/lib/api/attendance') as {
  getQueueOccurrences: jest.Mock;
  updateAttendanceOccurrence: jest.Mock;
};

function occurrence(overrides: Partial<AttendanceOccurrence>): AttendanceOccurrence {
  return {
    id: 'occ-1',
    queueId: 'queue-1',
    queueName: 'Event',
    description: null,
    category: 'other',
    coverImageUrl: null,
    address: null,
    city: null,
    country: null,
    organizationId: 'org-1',
    organizationName: 'Org',
    startsAt: new Date(2099, 0, 15, 10, 0, 0).toISOString(),
    endsAt: new Date(2099, 0, 15, 12, 0, 0).toISOString(),
    timezone: 'UTC',
    capacity: null,
    goingCount: 0,
    registrationOpenAt: null,
    registrationCloseAt: null,
    status: 'active',
    createdAt: new Date(2026, 0, 1).toISOString(),
    updatedAt: new Date(2026, 0, 1).toISOString(),
    ...overrides,
  };
}

describe('QueueOccurrencesSection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('opens the real event and its date-specific visibility audit', async () => {
    attendanceApi.getQueueOccurrences.mockResolvedValue([occurrence({})]);
    const view = await render(<QueueOccurrencesSection queueId="queue-1" />);
    await view.findByText('common.open');
    await fireEvent.press(view.getByText('common.open'));
    expect(router.push).toHaveBeenLastCalledWith('/en/events/occ-1');
    await fireEvent.press(view.getByText('discoverability.title'));
    expect(router.push).toHaveBeenLastCalledWith('/en/discoverability/event/occ-1');
  });

  it('keeps the public event action but hides visibility audits from attendance owners', async () => {
    jest.mocked(useAuth).mockReturnValueOnce({ profile: { is_admin: false } } as never);
    attendanceApi.getQueueOccurrences.mockResolvedValue([occurrence({})]);
    const view = await render(<QueueOccurrencesSection queueId="queue-1" />);
    await view.findByText('common.open');
    expect(view.queryByText('discoverability.title')).toBeNull();
  });

  it('pins past dates without actions and edits an upcoming one through the API', async () => {
    const upcoming = occurrence({});
    const past = occurrence({
      id: 'occ-past',
      startsAt: new Date(2000, 0, 15, 10, 0, 0).toISOString(),
      endsAt: new Date(2000, 0, 15, 12, 0, 0).toISOString(),
    });
    attendanceApi.getQueueOccurrences.mockResolvedValue([upcoming, past]);
    attendanceApi.updateAttendanceOccurrence.mockResolvedValue(upcoming);

    const { findByText, getAllByText } = await render(
      <QueueOccurrencesSection queueId="queue-1" capacity={5} />,
    );
    await findByText('common.edit');
    // Past dates are pinned history: exactly one row (the upcoming one) has actions.
    expect(getAllByText('common.edit')).toHaveLength(1);

    await act(async () => {
      fireEvent.press(getAllByText('common.edit')[0]);
    });
    await findByText('common.save');

    await act(async () => {
      fireEvent.press(await findByText('common.save'));
    });

    await waitFor(() => expect(attendanceApi.updateAttendanceOccurrence).toHaveBeenCalledTimes(1));
    expect(attendanceApi.updateAttendanceOccurrence).toHaveBeenCalledWith(
      upcoming.id,
      expect.objectContaining({ startsAt: upcoming.startsAt, endsAt: upcoming.endsAt }),
    );
  });
});
