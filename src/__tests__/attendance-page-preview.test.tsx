import { act, render, waitFor, within } from '@testing-library/react-native';
import { createInstance } from 'i18next';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { Text } from 'react-native';
import { AttendancePagePreview } from '@/components/attendance-page-preview';
import { defaultAttendancePage } from '@/lib/attendance-page';
import { ensureLocaleResources } from '@/lib/i18n/runtime';
import en from '@/i18n/locales/en.json';
import es from '@/__tests__/fixtures/published-spanish.json';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/components/public-link', () => ({
  PublicLink: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/lib/i18n/runtime', () => ({ ensureLocaleResources: jest.fn() }));
beforeEach(() => jest.mocked(ensureLocaleResources).mockResolvedValue(false));

function PageControls() {
  const { t } = useTranslation();
  return <Text testID="page-controls">{t('attendancePage.publish')}</Text>;
}
const context = {
  queueId: 'queue',
  title: 'Workshop',
  category: 'education',
  capacity: 12,
  goingCount: 2,
};
async function appI18n() {
  const instance = createInstance();
  await instance.init({
    lng: 'en',
    fallbackLng: 'en',
    resources: { en: { translation: en }, es: { translation: es } },
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });
  return instance;
}

it('translates preview labels, categories and registration without changing the surrounding page language', async () => {
  const app = await appI18n();
  const changeLanguage = jest.spyOn(app, 'changeLanguage');
  const screen = (locale: string) => (
    <I18nextProvider i18n={app}>
      <PageControls />
      <AttendancePagePreview document={defaultAttendancePage()} context={context} locale={locale} />
    </I18nextProvider>
  );
  const view = await render(screen('es'));
  const preview = within(view.getByTestId('attendance-page'));
  expect(preview.getByText(es.attendancePage.when)).toBeTruthy();
  expect(preview.getByText(es.queue.category.education)).toBeTruthy();
  expect(preview.getByText(es.attendance.rsvpTitle)).toBeTruthy();
  expect(preview.getByText(es.attendancePage.registrationHint)).toBeTruthy();
  expect(preview.getByText(es.attendance.rsvpButton)).toBeTruthy();
  expect(view.getByTestId('page-controls')).toHaveTextContent(en.attendancePage.publish);
  expect(app.language).toBe('en');
  expect(changeLanguage).not.toHaveBeenCalled();

  await view.rerender(screen('en'));
  expect(
    within(view.getByTestId('attendance-page')).getByText(en.attendancePage.when),
  ).toBeTruthy();
  expect(view.getByTestId('page-controls')).toHaveTextContent(en.attendancePage.publish);
  expect(changeLanguage).not.toHaveBeenCalled();
});

it('updates a published runtime locale when its resources arrive, retaining English fallback for missing labels', async () => {
  const app = await appI18n();
  let finish!: (added: boolean) => void;
  jest.mocked(ensureLocaleResources).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const view = await render(
    <I18nextProvider i18n={app}>
      <PageControls />
      <AttendancePagePreview document={defaultAttendancePage()} context={context} locale="hy" />
    </I18nextProvider>,
  );
  expect(ensureLocaleResources).toHaveBeenCalledWith('hy');
  expect(
    within(view.getByTestId('attendance-page')).getByText(en.attendancePage.when),
  ).toBeTruthy();
  await act(async () => {
    app.addResourceBundle(
      'hy',
      'translation',
      { attendancePage: { when: 'Ամսաթիվ և ժամ' } },
      true,
      true,
    );
    finish(true);
  });
  await waitFor(() => expect(view.getByText('Ամսաթիվ և ժամ')).toBeTruthy());
  expect(
    within(view.getByTestId('attendance-page')).getByText(en.attendance.rsvpButton),
  ).toBeTruthy();
  expect(view.getByTestId('page-controls')).toHaveTextContent(en.attendancePage.publish);
  expect(app.language).toBe('en');
});
