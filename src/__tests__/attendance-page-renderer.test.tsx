import { act, fireEvent, render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { AttendancePageRenderer, attendanceTimeRange } from '@/components/attendance-page-renderer';
import { defaultAttendancePage } from '@/lib/attendance-page';
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/components/public-link', () => ({
  PublicLink: ({ children }: { children: React.ReactNode }) => children,
}));

const context = {
  queueId: 'queue',
  title: 'Workshop',
  description: 'Original description',
  organizer: 'Community',
  startsAt: '2026-01-01T21:00:00Z',
  endsAt: '2026-01-01T22:00:00Z',
  timezone: 'Asia/Yerevan',
};
it('renders only original public fields and preserves plain text and the existing RSVP', async () => {
  const view = await render(
    <AttendancePageRenderer
      document={defaultAttendancePage()}
      context={{
        ...context,
        description: '<script>Bound description</script>',
        venue: 'Main hall',
        capacity: 12,
      }}
      locale="es"
      rsvpSlot={<Text>Existing RSVP</Text>}
    />,
  );
  expect(view.getByText('<script>Bound description</script>')).toBeTruthy();
  expect(view.getByText('Main hall')).toBeTruthy();
  expect(view.getByText('Existing RSVP')).toBeTruthy();
  expect(attendanceTimeRange(context, 'en')).toContain('Jan 2, 2026');
  expect(attendanceTimeRange(context, 'en')).toContain('Asia/Yerevan');
});
it('stacks half-width blocks on phones, expands on desktop and omits hidden optional content', async () => {
  const document = defaultAttendancePage();
  document.blocks.find((block) => block.type === 'event-details')!.width = 'half';
  document.blocks.find((block) => block.type === 'about')!.hidden = true;
  const view = await render(
    <AttendancePageRenderer
      document={document}
      context={context}
      locale="en"
      rsvpSlot={<Text>RSVP</Text>}
    />,
  );
  expect(view.queryByText('Original description')).toBeNull();
  const width = () =>
    view
      .getByTestId('page-block-event-details-3')
      .props.style.find((s: { width?: unknown }) => s.width)?.width;
  expect(width()).toBe('100%');
  await act(async () => {
    fireEvent(view.getByTestId('attendance-page'), 'layout', {
      nativeEvent: { layout: { width: 760 } },
    });
  });
  expect(width()).toBe(370);
  await act(async () => {
    fireEvent(view.getByTestId('attendance-page'), 'layout', {
      nativeEvent: { layout: { width: 350 } },
    });
  });
  expect(width()).toBe('100%');
});

it('falls back safely for a malformed future document and keeps live availability out of static HTML', async () => {
  const malformed = { schemaVersion: 99 } as unknown as ReturnType<typeof defaultAttendancePage>;
  const view = await render(
    <AttendancePageRenderer
      document={malformed}
      context={{ ...context, capacity: 10, goingCount: 4 }}
      locale="en"
      showAvailability={false}
      rsvpSlot={<Text>Live form</Text>}
    />,
  );
  expect(view.getByText('Workshop')).toBeTruthy();
  expect(view.getByText('Live form')).toBeTruthy();
  expect(view.queryByText(/attendance.spotsLeft/)).toBeNull();
});

it('caps the public container and lays the same blocks out in shared or full lines without changing content', async () => {
  const document = defaultAttendancePage();
  document.theme.maxWidth = 1200;
  document.blocks = document.blocks.map((block, index) => ({
    ...block,
    width: index === 0 ? 'full' : 'shared',
  }));
  const view = await render(
    <AttendancePageRenderer
      document={document}
      context={context}
      locale="en"
      rsvpSlot={<Text>Existing form</Text>}
    />,
  );
  expect(view.getByTestId('attendance-page')).toHaveStyle({ maxWidth: 1200, alignSelf: 'center' });
  await act(async () => {
    fireEvent(view.getByTestId('attendance-page'), 'layout', {
      nativeEvent: { layout: { width: 1600 } },
    });
  });
  const details = view.getByTestId('page-block-event-details-3');
  const about = view.getByTestId('page-block-about-5');
  expect(details.parent).toBe(about.parent);
  expect(details.parent).toHaveStyle({ alignItems: 'stretch' });
  expect(view.getByTestId('page-block-cover-1')).toHaveStyle({ width: '100%' });
  expect(view.getByTestId('page-block-title-2')).toBeTruthy();
  expect(details).toHaveStyle({ width: 300 });
  expect(view.getByText('Existing form')).toBeTruthy();
  await act(async () => {
    fireEvent(view.getByTestId('attendance-page'), 'layout', {
      nativeEvent: { layout: { width: 390 } },
    });
  });
  expect(view.getByTestId('page-block-event-details-3')).toHaveStyle({ width: '100%' });
  expect(view.getByText('Original description')).toBeTruthy();
});
