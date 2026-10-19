import { act, render } from '@testing-library/react-native';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { Text } from 'react-native';
import { AttendancePageRenderer } from '@/components/attendance-page-renderer';
import { defaultAttendancePage } from '@/lib/attendance-page';
import en from '@/i18n/locales/en.json';
jest.unmock('react-i18next');
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/components/public-link', () => ({
  PublicLink: ({ children }: { children: React.ReactNode }) => children,
}));
const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  });
});
const page = () => {
  const document = defaultAttendancePage();
  document.blocks[5].hidden = true;
  return document;
};
const props = {
  context: { queueId: 'queue', title: 'Workshop', capacity: 12, goingCount: 5 },
  locale: 'en',
  rsvpSlot: <Text>RSVP form</Text>,
};
it('shows live places left by default, hides total, and clamps full events at zero', async () => {
  const document = page();
  const view = await render(
    <I18nextProvider i18n={i18n}>
      <AttendancePageRenderer {...props} document={document} />
    </I18nextProvider>,
  );
  expect(view.getByText('7 spots left')).toBeTruthy();
  expect(view.queryByTestId('registration-total')).toBeNull();
  await act(async () => {
    await view.rerender(
      <I18nextProvider i18n={i18n}>
        <AttendancePageRenderer
          {...props}
          document={document}
          context={{ ...props.context, goingCount: 20 }}
        />
      </I18nextProvider>,
    );
  });
  expect(view.getByText('0 spots left')).toBeTruthy();
});
it('toggles remaining and total separately, and omits a stale remaining claim in static output', async () => {
  const document = page();
  document.blocks[8].registration = { showRemaining: false, showTotal: true };
  const view = await render(
    <I18nextProvider i18n={i18n}>
      <AttendancePageRenderer {...props} document={document} />
    </I18nextProvider>,
  );
  expect(view.queryByTestId('registration-remaining')).toBeNull();
  expect(view.getByText('Capacity: 12')).toBeTruthy();
  const next = {
    ...document,
    blocks: document.blocks.map((block) =>
      block.type === 'rsvp'
        ? { ...block, registration: { showRemaining: true, showTotal: true } }
        : block,
    ),
  };
  await view.rerender(
    <I18nextProvider i18n={i18n}>
      <AttendancePageRenderer {...props} document={next} showAvailability={false} />
    </I18nextProvider>,
  );
  expect(view.queryByTestId('registration-remaining')).toBeNull();
  expect(view.getByText('Capacity: 12')).toBeTruthy();
});
it('does not infer remaining places from missing counts, and describes an explicit unlimited total', async () => {
  const document = page();
  const view = await render(
    <I18nextProvider i18n={i18n}>
      <AttendancePageRenderer
        {...props}
        document={document}
        context={{ ...props.context, goingCount: undefined }}
      />
    </I18nextProvider>,
  );
  expect(view.queryByTestId('registration-remaining')).toBeNull();
  document.blocks[8].registration = { showTotal: true };
  await view.rerender(
    <I18nextProvider i18n={i18n}>
      <AttendancePageRenderer
        {...props}
        document={document}
        context={{ ...props.context, capacity: null }}
      />
    </I18nextProvider>,
  );
  expect(view.getByText('Unlimited capacity')).toBeTruthy();
  expect(view.queryByTestId('registration-remaining')).toBeNull();
});
