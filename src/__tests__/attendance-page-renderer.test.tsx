import { act, fireEvent, render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { AttendancePageRenderer, attendanceTimeRange } from '@/components/attendance-page-renderer';
import { createPageBlock, defaultAttendancePage } from '@/lib/attendance-page';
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
it('renders public fields and translated custom content without interpreting markup', async () => {
  const document = defaultAttendancePage();
  const block = createPageBlock('information', 'info');
  block.content!.translations.en = { heading: '<script>alert(1)</script>', text: 'Source text' };
  block.content!.translations.es = { text: 'Texto español' };
  document.blocks.push(block);
  const view = await render(
    <AttendancePageRenderer
      document={document}
      context={context}
      locale="es"
      rsvpSlot={<Text>Existing RSVP</Text>}
    />,
  );
  expect(view.getByText('<script>alert(1)</script>')).toBeTruthy();
  expect(view.getByText('Texto español')).toBeTruthy();
  expect(view.getByText('Original description')).toBeTruthy();
  expect(view.getByText('Existing RSVP')).toBeTruthy();
  expect(attendanceTimeRange(context, 'en')).toContain('Jan 2, 2026');
  expect(attendanceTimeRange(context, 'en')).toContain('Asia/Yerevan');
});
it('stacks half-width blocks on phones, expands on desktop and omits hidden optional content', async () => {
  const document = defaultAttendancePage();
  document.blocks[1].width = 'half';
  document.blocks[2].hidden = true;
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
      .getByTestId('page-block-event-details-2')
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
