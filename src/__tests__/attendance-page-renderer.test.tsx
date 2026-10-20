import { act, fireEvent, render, within } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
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
  expect(within(view.getByTestId('page-block-location-4')).getByText('Main hall')).toBeTruthy();
  expect(view.getByText('Existing RSVP')).toBeTruthy();
  expect(attendanceTimeRange(context, 'en')).toContain('Jan 2, 2026');
  expect(attendanceTimeRange(context, 'en')).toContain('Asia/Yerevan');
});

it('keeps the generated FAQ inside its movable frame, refreshes its facts and recovers an old layout', async () => {
  const page = defaultAttendancePage();
  const faq = page.blocks.find((block) => block.type === 'discovery-faq')!;
  page.blocks = [faq, ...page.blocks.filter((block) => block !== faq)];
  const screen = (venue: string, document = page) => (
    <AttendancePageRenderer
      document={document}
      context={{ ...context, venue }}
      locale="en"
      rsvpSlot={<Text>Form</Text>}
    />
  );
  const view = await render(screen('Original venue'));
  const block = within(view.getByTestId('page-block-' + faq.id));
  expect(block.getByTestId('discovery-questions')).toBeTruthy();
  expect(block.getByText('Original venue')).toBeTruthy();
  expect(view.getAllByTestId('discovery-questions')).toHaveLength(1);
  await view.rerender(screen('Changed venue'));
  expect(block.queryByText('Original venue')).toBeNull();
  expect(block.getByText('Changed venue')).toBeTruthy();
  const old = { ...page, blocks: page.blocks.filter((item) => item !== faq) };
  await view.rerender(screen('Changed venue', old));
  expect(
    within(view.getByTestId('page-block-discovery-faq')).getByText('Changed venue'),
  ).toBeTruthy();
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

it('renders an edge-to-edge cover and plain title without card padding, borders or accent', async () => {
  const document = defaultAttendancePage();
  document.theme.palette = 'ocean';
  document.blocks[0].cover = { padding: false, fit: 'fill', positionX: 0 };
  document.blocks[1].plain = true;
  const props = {
    document,
    context: { ...context, coverImageUrl: 'https://cdn/cover.jpg' },
    locale: 'en',
    rsvpSlot: <Text>Form</Text>,
  };
  const view = await render(<AttendancePageRenderer {...props} />);
  expect(view.getByTestId('page-block-cover-1')).toHaveStyle({
    padding: 0,
    borderWidth: 0,
    borderTopWidth: 0,
  });
  expect(view.getByTestId('entity-cover-image').props).toMatchObject({ contentFit: 'fill' });
  expect(view.getByTestId('entity-cover-image')).toHaveStyle({
    flex: 1,
    minHeight: 240,
    borderRadius: 16,
  });
  expect(view.getByTestId('page-block-title-2')).toHaveStyle({
    padding: 0,
    borderWidth: 0,
    borderTopWidth: 0,
    backgroundColor: 'transparent',
    borderRadius: 0,
  });
  expect(view.queryAllByTestId(/^preview-select-/)).toHaveLength(0);
  expect(view.getByText('Workshop')).toBeTruthy();
});
it('outlines a selected preview field and reports clicks without changing public styles or layout', async () => {
  const document = defaultAttendancePage();
  const onSelectBlock = jest.fn();
  const props = { document, context, locale: 'en', rsvpSlot: <Text>Form</Text>, onSelectBlock };
  const view = await render(<AttendancePageRenderer {...props} selectedBlockId="title-2" />);
  expect(view.getByTestId('preview-select-title-2').props.accessibilityState.selected).toBe(true);
  await act(async () => fireEvent.press(view.getByTestId('preview-select-cover-1')));
  expect(onSelectBlock).toHaveBeenCalledWith('cover-1');
  await view.rerender(<AttendancePageRenderer {...props} selectedBlockId="cover-1" />);
  expect(view.getByTestId('preview-select-cover-1').props.accessibilityState.selected).toBe(true);
  expect(view.getByTestId('preview-select-title-2').props.accessibilityState.selected).toBe(false);
  expect(view.getByTestId('page-block-cover-1')).toHaveStyle({ padding: 18, borderWidth: 1 });
});

it('switches title background, border and padding independently while preserving heading text', async () => {
  const document = defaultAttendancePage();
  document.theme.palette = 'ocean';
  document.blocks[1].titleStyle = { background: false, border: true, padding: true };
  const props = { document, context, locale: 'en', rsvpSlot: <Text>Form</Text> };
  const view = await render(<AttendancePageRenderer {...props} />);
  expect(view.getByTestId('page-block-title-2')).toHaveStyle({
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderTopWidth: 3,
    padding: 18,
  });
  const next = {
    ...document,
    blocks: document.blocks.map((block) =>
      block.type === 'title'
        ? { ...block, titleStyle: { background: true, border: false, padding: false } }
        : block,
    ),
  };
  await view.rerender(<AttendancePageRenderer {...props} document={next} />);
  expect(view.getByTestId('page-block-title-2')).toHaveStyle({
    borderWidth: 0,
    borderTopWidth: 0,
    padding: 0,
  });
  expect(view.getByTestId('page-block-title-2').props.style[1].backgroundColor).not.toBe(
    'transparent',
  );
  expect(view.getByText('Workshop')).toBeTruthy();
});

it('applies independent frame controls to every existing block', async () => {
  const document = defaultAttendancePage();
  document.blocks = document.blocks.map((block) => ({
    ...block,
    hidden: false,
    appearance: { background: false, border: false, padding: false },
  }));
  const view = await render(
    <AttendancePageRenderer
      document={document}
      context={{ ...context, venue: 'Hall', capacity: 12, category: 'music' }}
      locale="en"
      rsvpSlot={<Text>RSVP</Text>}
    />,
  );
  for (const block of document.blocks) {
    const frame = view.getByTestId('page-block-' + block.id);
    expect(StyleSheet.flatten(frame.props.style)).toMatchObject({
      padding: 0,
      borderWidth: 0,
      borderTopWidth: 0,
      backgroundColor: 'transparent',
    });
  }
});
