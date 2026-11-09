import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import SeoAdminScreen from '@/components/admin-search-tools';
import {
  addLanguage,
  getLanguageResourceData,
  getLanguageResources,
  getLanguageTerms,
  getSeoCatalog,
  publishAllLanguageResources,
  requestLocaleTranslations,
  saveLanguageTerm,
  setLanguageEnabled,
  unpublishLanguageResource,
} from '@/lib/api/seo-admin';
import { waitForAiJob, getLatestLocaleJob, stopLocaleJob } from '@/lib/api/ai';
import { copyText } from '@/lib/clipboard';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown> | string) => {
      const value = key
        .split('.')
        .reduce<unknown>(
          (data, part) => (data as Record<string, unknown>)?.[part],
          jest.requireActual('@/i18n/locales/en.json'),
        );
      const text = typeof value === 'string' ? value : key;
      return text.replace(/{{(\w+)}}/g, (_, field) =>
        String(typeof options === 'object' ? options[field] : ''),
      );
    },
  }),
}));
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  Redirect: () => null,
  router: { push: jest.fn() },
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'View' }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/auth', () => ({
  useAuth: () => ({ profile: { is_admin: true }, isLoading: false }),
}));
jest.mock('@/contexts/locale', () => ({
  useLocale: () => ({
    locale: 'en',
    refreshLanguages: jest.fn().mockResolvedValue(undefined),
    allLanguages: [
      { code: 'en', nativeName: 'English', englishName: 'English', enabled: true },
      { code: 'es', nativeName: 'Español', englishName: 'Spanish', enabled: true },
      { code: 'hy', nativeName: 'Հայերեն', englishName: 'Armenian', enabled: true },
      { code: 'fr', nativeName: 'Français', englishName: 'French', enabled: false },
    ],
  }),
}));
jest.mock('@/lib/i18n/href', () => ({ lhref: (path: string) => `/en${path}` }));
jest.mock('@/lib/clipboard', () => ({ copyText: jest.fn() }));
jest.mock('@/lib/api/ai', () => ({
  waitForAiJob: jest.fn(),
  getLatestLocaleJob: jest.fn(),
  stopLocaleJob: jest.fn(),
}));
jest.mock('@/lib/api/seo-admin', () => ({
  ...jest.requireActual('@/lib/api/seo-admin'),
  addLanguage: jest.fn(),
  getLanguageResourceData: jest.fn(),
  getLanguageResources: jest.fn(),
  getLanguageTerms: jest.fn(),
  getSeoCatalog: jest.fn(),
  publishAllLanguageResources: jest.fn(),
  requestLocaleTranslations: jest.fn(),
  saveLanguageTerm: jest.fn(),
  setIndexable: jest.fn(),
  setLanguageEnabled: jest.fn(),
  unpublishLanguageResource: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getLatestLocaleJob).mockReset().mockResolvedValue(null);
  jest.mocked(stopLocaleJob).mockResolvedValue(undefined);
  jest.mocked(setLanguageEnabled).mockReset().mockResolvedValue(undefined);
  jest.mocked(unpublishLanguageResource).mockReset().mockResolvedValue(undefined);
  jest.mocked(getLanguageResourceData).mockResolvedValue({ common: { hello: 'Hello' } });
  jest.mocked(getSeoCatalog).mockResolvedValue({ items: [], total: 0 });
  jest.mocked(getLanguageResources).mockResolvedValue([
    {
      code: 'es',
      version: 'published-es',
      publishedVersion: 'published-es',
      publishedAt: null,
      updatedAt: '',
    },
    { code: 'hy', version: 'draft-hy', publishedVersion: null, publishedAt: null, updatedAt: '' },
  ]);
  jest.mocked(getLanguageTerms).mockReset().mockResolvedValue([]);
  jest.mocked(saveLanguageTerm).mockReset().mockResolvedValue(undefined);
  jest.mocked(publishAllLanguageResources).mockResolvedValue(['hy']);
  jest.mocked(requestLocaleTranslations).mockResolvedValue('job-1');
  jest.mocked(waitForAiJob).mockResolvedValue({
    id: 'job-1',
    purpose: 'translate-locales',
    status: 'done',
    result: { files: { hy: {} } },
    error: null,
    provider: null,
    model: null,
    attempts: 1,
    locales: 1,
    createdAt: '',
    startedAt: null,
    finishedAt: null,
  });
});

it('does not display inactive legacy tabs inside the platform indexing page', async () => {
  const view = await render(<SeoAdminScreen section="indexing" />);
  await view.findByPlaceholderText('Search pages by name or path');
  expect(view.queryByText('Languages')).toBeNull();
});

async function openLanguages() {
  const ui = await render(<SeoAdminScreen />);
  await fireEvent.press(ui.getByText('Languages'));

  await waitFor(() => expect(getLanguageResources).toHaveBeenCalled());
  return ui;
}

it('shows every language once in one workspace and keeps diagnostics in indexing', async () => {
  const ui = await render(<SeoAdminScreen />);
  expect(ui.getByText('Search & AI visibility')).toBeTruthy();
  expect(ui.getByText('0–0 / 0')).toBeTruthy();
  await fireEvent.press(ui.getByText('Languages'));
  expect(ui.queryByText('Search & AI visibility')).toBeNull();
  expect(ui.queryByText('1. Generate translations')).toBeNull();
  expect(ui.queryByText('2. Review & publish')).toBeNull();
  for (const name of ['English', 'Español', 'Հայերեն', 'Français']) {
    expect(ui.getAllByText(name)).toHaveLength(1);
    expect(ui.getAllByRole('checkbox', { name: `Select ${name}` })).toHaveLength(1);
  }
  expect(ui.getByRole('checkbox', { name: 'Select English' })).toBeDisabled();
  expect(ui.getByLabelText('Enable English')).toBeDisabled();
  expect(ui.queryByLabelText('English name')).toBeNull();
  expect(ui.queryByText('Generate selected (0)')).toBeNull();
  expect(ui.queryByText('Publish selected (0)')).toBeNull();
  expect(ui.queryByLabelText('Use AI')).toBeNull();
});

it('searches the shared list by English/native name and code and enables a disabled language', async () => {
  const ui = await openLanguages();
  const search = ui.getByLabelText('Search by language or code');
  await fireEvent.changeText(search, 'French');
  expect(ui.queryByText('English')).toBeNull();
  expect(ui.getByLabelText('Generate Français translation')).toBeDisabled();
  await fireEvent(ui.getByLabelText('Enable Français'), 'valueChange', true);
  expect(setLanguageEnabled).toHaveBeenCalledWith('fr', true);
  await fireEvent.changeText(search, 'hy');
  expect(ui.getByText('Հայերեն')).toBeTruthy();
  await fireEvent.changeText(search, 'Հայ');
  expect(ui.getByText('Հայերեն')).toBeTruthy();
  await fireEvent.changeText(search, 'no-such-language');
  expect(ui.queryAllByRole('checkbox', { name: /^Select / })).toHaveLength(0);
});

it('uses one selection for generation and publication and retains it after refresh', async () => {
  const ui = await openLanguages();
  await fireEvent.press(ui.getByText('Select visible'));
  expect(ui.getByText('3 selected')).toBeTruthy();
  expect(ui.getByText('Generate selected (2)')).toBeTruthy();
  await fireEvent.press(ui.getByText('Publish selected (1)'));
  expect(publishAllLanguageResources).toHaveBeenCalledWith(['hy']);
  expect(ui.getByText('3 selected')).toBeTruthy();
  await fireEvent.press(ui.getByText('Generate selected (2)'));
  expect(requestLocaleTranslations).toHaveBeenCalledWith(['es', 'hy'], false, false);
  expect(ui.getByText('3 selected')).toBeTruthy();
  expect(requestLocaleTranslations).not.toHaveBeenCalledWith(
    expect.arrayContaining(['en', 'fr']),
    expect.anything(),
    expect.anything(),
  );
});

it('selects only visible rows without dropping hidden selections and can filter selected rows', async () => {
  const ui = await openLanguages();
  const search = ui.getByLabelText('Search by language or code');
  await fireEvent.changeText(search, 'Armenian');
  await fireEvent.press(ui.getByText('Select visible'));
  await fireEvent.changeText(search, 'Spanish');
  expect(ui.getByText('1 outside this view')).toBeTruthy();
  await fireEvent.press(ui.getByText('Select visible'));
  expect(ui.getByText('2 selected')).toBeTruthy();
  await fireEvent.press(ui.getByText('Deselect visible'));
  expect(ui.getByText('1 selected')).toBeTruthy();
  await fireEvent.changeText(search, '');
  await fireEvent.press(ui.getByRole('button', { name: 'Selected' }));
  expect(ui.getByText('Հայերեն')).toBeTruthy();
  expect(ui.queryByText('Español')).toBeNull();
  await fireEvent.press(ui.getByText('Generate selected (1)'));
  expect(requestLocaleTranslations).toHaveBeenCalledWith(['hy'], false, false);
  await fireEvent.press(ui.getByText('Clear selection'));
  expect(ui.queryByText('Publish selected (0)')).toBeNull();
});

it('offers a visible Force checkbox for row and bulk generation without opening settings', async () => {
  const ui = await openLanguages();
  const force = () => ui.getByRole('checkbox', { name: 'Force regenerate' });
  expect(force()).not.toBeChecked();
  expect(ui.queryByLabelText('Use AI')).toBeNull();
  await fireEvent.press(force());
  expect(force()).toBeChecked();
  await fireEvent.press(ui.getByLabelText('Generate Español translation'));
  expect(requestLocaleTranslations).toHaveBeenLastCalledWith(['es'], false, true);
  await fireEvent.press(ui.getByText('Select visible'));
  await fireEvent.press(ui.getByText('Generate selected (2)'));
  expect(requestLocaleTranslations).toHaveBeenLastCalledWith(['es', 'hy'], false, true);
  await fireEvent.press(force());
  await fireEvent.press(ui.getByLabelText('Generate Հայերեն translation'));
  expect(requestLocaleTranslations).toHaveBeenLastCalledWith(['hy'], false, false);
});

it('offers row actions without selecting that row and shares the AI setting', async () => {
  const ui = await openLanguages();
  await fireEvent.press(ui.getByLabelText('Publish Հայերեն'));
  expect(publishAllLanguageResources).toHaveBeenCalledWith(['hy']);
  expect(ui.getByText('Select languages for bulk actions')).toBeTruthy();
  await fireEvent.press(ui.getByLabelText('Translation settings'));
  await fireEvent(ui.getByLabelText('Use AI'), 'valueChange', true);
  await fireEvent.press(ui.getByLabelText('Generate Español translation'));
  expect(requestLocaleTranslations).toHaveBeenCalledWith(['es'], true, false);
  await fireEvent.press(ui.getByLabelText('Download Español translation'));
  expect(getLanguageResourceData).toHaveBeenCalledWith('es');
  expect(copyText).toHaveBeenCalled();
  await fireEvent.press(ui.getByLabelText('Unpublish Español'));
  expect(unpublishLanguageResource).toHaveBeenCalledWith('es');
  expect(ui.getByText('Select languages for bulk actions')).toBeTruthy();
});

it('allows unpublishing an older published version while a newer draft exists', async () => {
  jest.mocked(getLanguageResources).mockResolvedValue([
    {
      code: 'hy',
      version: 'new-draft',
      publishedVersion: 'old-live',
      publishedAt: null,
      updatedAt: '',
    },
  ]);
  const ui = await openLanguages();
  expect(ui.getByText('· Previously published')).toBeTruthy();
  expect(ui.getByLabelText('Generate Հայերեն translation')).toBeTruthy();
  expect(ui.getByLabelText('Publish Հայերեն')).toBeTruthy();
  expect(ui.getByLabelText('Download Հայերեն translation')).toBeTruthy();
  expect(ui.queryByLabelText('Actions for Հայերեն')).toBeNull();
  expect(
    ui
      .getAllByLabelText(
        /^(Generate Հայերեն translation|Publish Հայերեն|Download Հայերեն translation|Unpublish Հայերեն|Enable Հայերեն)$/,
      )
      .map((control) => control.props.accessibilityLabel),
  ).toEqual([
    'Generate Հայերեն translation',
    'Publish Հայերեն',
    'Download Հայերեն translation',
    'Unpublish Հայերեն',
    'Enable Հայերեն',
  ]);
  await fireEvent.press(ui.getByLabelText('Unpublish Հայերեն'));
  expect(unpublishLanguageResource).toHaveBeenCalledWith('hy');
});

it('renders flag images even when the registry has no flag emoji', async () => {
  const ui = await openLanguages();
  expect(ui.getByTestId('language-flag-en')).toHaveProp('source', [
    { uri: 'https://flagcdn.com/w80/gb.png' },
  ]);
  expect(ui.getByTestId('language-flag-hy')).toHaveProp('source', [
    { uri: 'https://flagcdn.com/w80/am.png' },
  ]);
});

it('treats unpublished Spanish as missing and removes the former bundled notice', async () => {
  jest.mocked(getLanguageResources).mockResolvedValue([]);
  const ui = await openLanguages();
  await fireEvent.press(ui.getByRole('button', { name: 'Missing' }));
  expect(ui.getByText('Español')).toBeTruthy();
  expect(ui.getByLabelText('Generate Español translation')).toBeTruthy();
  expect(ui.queryByText(/built-in Spanish translation/i)).toBeNull();
  expect(ui.queryByText('Built-in')).toBeNull();
});

it('refreshes publication status without silently selecting or dropping any languages', async () => {
  const ui = await openLanguages();
  await fireEvent.press(ui.getByRole('checkbox', { name: 'Select Հայերեն' }));
  jest.mocked(getLanguageResources).mockResolvedValue([
    {
      code: 'hy',
      version: 'draft-hy',
      publishedVersion: 'draft-hy',
      publishedAt: null,
      updatedAt: '',
    },
  ]);
  await fireEvent.press(ui.getByText('Publish selected (1)'));
  expect(ui.getByText('1 selected')).toBeTruthy();
  expect(ui.getByText('Publish selected (0)')).toBeDisabled();
  expect(ui.getByLabelText('Generate Հայերեն translation')).toBeTruthy();
  await fireEvent.press(ui.getByText('Indexing'));
  await fireEvent.press(ui.getByText('Languages'));
  expect(ui.getByText('1 selected')).toBeTruthy();
});

it('filters drafts, missing translations and disabled languages using the same rows', async () => {
  const ui = await openLanguages();
  await fireEvent.press(ui.getByRole('button', { name: 'Drafts' }));
  expect(ui.getByText('Հայերեն')).toBeTruthy();
  expect(ui.queryByText('Español')).toBeNull();
  await fireEvent.press(ui.getByRole('button', { name: 'Missing' }));
  expect(ui.getByText('Français')).toBeTruthy();
  expect(ui.queryByText('English')).toBeNull();
  await fireEvent.press(ui.getByRole('button', { name: 'Disabled' }));
  expect(ui.getByText('Français')).toBeTruthy();
  await fireEvent.press(ui.getByText('Select visible'));
  expect(ui.getByText('Generate selected (0)')).toBeDisabled();
  expect(ui.getByText('Publish selected (0)')).toBeDisabled();
});

it('bulk availability skips the source and already matching languages and reports partial failures', async () => {
  jest.mocked(setLanguageEnabled).mockImplementation(async (code) => {
    if (code === 'hy') throw new Error('failed');
  });
  const ui = await openLanguages();
  await fireEvent.press(ui.getByText('Select visible'));
  await fireEvent.press(ui.getByRole('button', { name: 'Availability' }));
  await fireEvent.press(ui.getByText('Enable selected (1)'));
  expect(setLanguageEnabled).toHaveBeenCalledWith('fr', true);
  jest.mocked(setLanguageEnabled).mockClear();
  await fireEvent.press(ui.getByText('Disable selected (2)'));
  expect(jest.mocked(setLanguageEnabled).mock.calls).toEqual([
    ['es', false],
    ['hy', false],
  ]);
  expect(ui.getByText('Could not update: Հայերեն. Other changes were saved.')).toBeTruthy();
  expect(ui.getByText('3 selected')).toBeTruthy();
});

it('shows failed status loads and refreshes before allowing write actions', async () => {
  jest.mocked(getLanguageResources).mockRejectedValueOnce(new Error('offline'));
  const ui = await openLanguages();
  expect(
    ui.getByText('Translation status could not be loaded. Refresh to try again.'),
  ).toBeTruthy();
  await fireEvent.press(ui.getByText('Select visible'));
  expect(ui.getByText('Generate selected (2)')).toBeDisabled();
  await fireEvent.press(ui.getByText('Refresh status'));
  expect(
    ui.queryByText('Translation status could not be loaded. Refresh to try again.'),
  ).toBeNull();
  expect(ui.getByText('Generate selected (2)')).not.toBeDisabled();
});

it('prevents overlapping write actions while generation is running', async () => {
  let resolveJob!: (job: Awaited<ReturnType<typeof waitForAiJob>>) => void;
  const result = jest.mocked(waitForAiJob).getMockImplementation()!('job-1');
  jest.mocked(waitForAiJob).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveJob = resolve;
      }),
  );
  const ui = await openLanguages();
  await fireEvent.press(ui.getByLabelText('Generate Español translation'));
  expect(ui.getByLabelText('Publish Հայերեն')).toBeDisabled();
  expect(ui.getByRole('checkbox', { name: 'Force regenerate' })).toBeDisabled();
  expect(ui.getByLabelText('Enable Français')).toBeDisabled();
  await fireEvent.press(ui.getByText('Indexing'));
  await fireEvent.press(ui.getByText('Languages'));
  expect(ui.getByLabelText('Publish Հայերեն')).toBeDisabled();
  await fireEvent.press(ui.getByLabelText('Generate Español translation'));
  expect(requestLocaleTranslations).toHaveBeenCalledTimes(1);
  await act(async () => {
    resolveJob(await result);
  });
  expect(ui.getByLabelText('Publish Հայերեն')).not.toBeDisabled();
});

it('keeps retry available after a per-language failure with no bulk selection', async () => {
  const job = await jest.mocked(waitForAiJob).getMockImplementation()!('job-1');
  jest.mocked(waitForAiJob).mockResolvedValueOnce({ ...job, result: { errors: { es: 'failed' } } });
  const ui = await openLanguages();
  await fireEvent.press(ui.getByLabelText('Generate Español translation'));
  expect(ui.queryByText('Generate selected (0)')).toBeNull();
  await fireEvent.press(ui.getByText(/Retry failed/));
  expect(requestLocaleTranslations).toHaveBeenNthCalledWith(2, ['es'], false, false);
});

it('reveals the add form on demand and closes it after a successful add', async () => {
  const ui = await openLanguages();
  await fireEvent.press(ui.getByText('Add language'));
  await fireEvent.changeText(ui.getByLabelText('code, e.g. hy'), 'de');
  await fireEvent.changeText(ui.getByLabelText('English name'), 'German');
  await fireEvent.changeText(ui.getByLabelText('Native name'), 'Deutsch');
  await fireEvent.press(ui.getByText('Add'));
  expect(addLanguage).toHaveBeenCalledWith({
    code: 'de',
    englishName: 'German',
    nativeName: 'Deutsch',
    flag: undefined,
    rtl: false,
  });
  expect(ui.queryByLabelText('English name')).toBeNull();
});

it('restores a running translation with partial errors and supports stopping after refresh', async () => {
  jest.mocked(getLatestLocaleJob).mockResolvedValue({
    id: 'existing-job',
    purpose: 'translate.locales',
    status: 'running',
    result: {
      progress: {
        currentLocale: 'hy',
        stringsDone: 17,
        stringsTotal: 50,
        completed: [],
        errors: { 'zh-CN': 'repeated validation failures' },
        failures: {
          hy: {
            'mode.booking': {
              category: 'untranslated',
              issue: 'untranslated Latin words: appointments',
              attempts: 2,
              providers: [{ provider: 'groq', model: 'test-model' }],
            },
          },
        },
      },
    },
    error: null,
    provider: null,
    model: null,
    attempts: 1,
    locales: 2,
    createdAt: '',
    startedAt: '',
    finishedAt: null,
  });
  const view = await render(<SeoAdminScreen section="languages" />);
  await view.findByText(/17\/50 strings/);
  expect(view.queryByText(/repeated validation failures/)).toBeNull();
  fireEvent.press(view.getByText('Translation diagnostics'));
  expect(await view.findByText(/repeated validation failures/)).toBeTruthy();
  expect(view.getByText(/Untranslated words: 1/)).toBeTruthy();
  expect(view.getByText(/mode\.booking: untranslated Latin words: appointments/)).toBeTruthy();
  expect(view.getByText(/2 rejection\(s\) · last provider: groq/)).toBeTruthy();
  expect(view.getByTestId('translation-diagnostics-scroll')).toBeTruthy();
  fireEvent.press(view.getByText('Translation diagnostics'));
  await waitFor(() => expect(view.queryByText(/repeated validation failures/)).toBeNull());
  fireEvent.press(view.getByText('Stop translation'));
  await waitFor(() => expect(stopLocaleJob).toHaveBeenCalledWith('existing-job'));
});

it('opens the terminology modal from a language row and saves a pinned term', async () => {
  const view = await render(<SeoAdminScreen section="languages" />);
  await fireEvent.press(await view.findByLabelText('Terminology for Español'));
  expect(await view.findByText('No pinned terms yet.')).toBeTruthy();
  await waitFor(() => expect(getLanguageTerms).toHaveBeenCalledWith('es'));

  await fireEvent.changeText(view.getByPlaceholderText('English term, e.g. push'), 'push');
  await fireEvent.changeText(view.getByPlaceholderText('Approved translation'), 'empuje');
  await fireEvent.press(view.getByText('Save term'));
  await waitFor(() =>
    expect(saveLanguageTerm).toHaveBeenCalledWith('es', 'push', 'empuje'),
  );
});

it('prefills the pinned term from an untranslated-words diagnostics row', async () => {
  jest.mocked(getLatestLocaleJob).mockResolvedValue({
    id: 'existing-job',
    purpose: 'translate.locales',
    status: 'done',
    result: {
      progress: {
        failures: {
          hy: {
            'mode.booking': {
              category: 'untranslated',
              issue: 'untranslated Latin words: appointments, bookings',
              attempts: 1,
              providers: [{ provider: 'groq', model: 'test-model' }],
            },
          },
        },
      },
    },
    error: null,
    provider: null,
    model: null,
    attempts: 1,
    locales: 1,
    createdAt: '',
    startedAt: '',
    finishedAt: '',
  });
  const view = await render(<SeoAdminScreen section="languages" />);
  await fireEvent.press(await view.findByText('Translation diagnostics'));
  await fireEvent.press(await view.findByText('Pin a translation'));
  await waitFor(() => expect(getLanguageTerms).toHaveBeenCalledWith('hy'));
  expect(await view.findByDisplayValue('appointments')).toBeTruthy();
});
