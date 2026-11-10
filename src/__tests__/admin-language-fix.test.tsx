import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { AdminLanguageFix } from '@/components/admin-language-fix';
import {
  getLanguageResourceData,
  saveLanguageEntry,
  saveLanguageTerm,
} from '@/lib/api/seo-admin';
import en from '@/i18n/locales/en.json';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => {
    const en = jest.requireActual('@/i18n/locales/en.json');
    return {
      t: (key: string, o: Record<string, unknown> = {}) =>
        String(key.split('.').reduce((n: any, k) => n?.[k], en) ?? key).replace(
          /\{\{(\w+)\}\}/g,
          (_, k) => String(o[k] ?? ''),
        ),
    };
  },
}));
jest.mock('@/lib/api/seo-admin', () => ({
  getLanguageResourceData: jest.fn(),
  saveLanguageEntry: jest.fn(),
  saveLanguageTerm: jest.fn(),
}));

const saveTitle = en.admin.languageFixSave;
const pinTitle = en.admin.languageFixPinTerm;

const entries = [
  {
    code: 'hy',
    key: 'common.save',
    issue: 'untranslated Latin words: save',
    category: 'untranslated',
  },
  { code: 'hy', key: 'common.loading', issue: 'script issue', category: 'script' },
];

describe('AdminLanguageFix', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getLanguageResourceData).mockResolvedValue({ common: { save: 'Պահպանված' } });
    jest.mocked(saveLanguageEntry).mockResolvedValue({ ok: true, translated: 2, total: 3 });
    jest.mocked(saveLanguageTerm).mockResolvedValue(undefined);
  });

  it('lists failed strings and marks the ones already fixed in the draft', async () => {
    await render(
      <AdminLanguageFix
        target={{ code: 'hy', name: 'Armenian' }}
        entries={entries}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );
    expect(await screen.findByText('common.save')).toBeTruthy();
    expect(screen.getByText('common.loading')).toBeTruthy();
    // The draft already has common.save → checked marker on that row.
    expect(screen.getByLabelText('common.save').props.accessibilityState.checked).toBe(true);
    expect(screen.getByLabelText('common.loading').props.accessibilityState.checked).toBe(false);
  });

  it('saves a manual fix and offers the terminology pin for untranslated rows', async () => {
    const onSaved = jest.fn();
    await render(
      <AdminLanguageFix
        target={{ code: 'hy', name: 'Armenian' }}
        entries={entries}
        onClose={() => {}}
        onSaved={onSaved}
      />,
    );
    const row = await screen.findByLabelText('common.save');
    await act(async () => {
      fireEvent.press(row);
    });
    const input = await screen.findByPlaceholderText(en.admin.languageFixValuePlaceholder);
    expect(input.props.value).toBe('Պահպանված');
    await act(async () => {
      fireEvent.changeText(input, 'Պահպանել');
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText(pinTitle));
    });
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: saveTitle }));
    });
    await waitFor(() => {
      expect(saveLanguageEntry).toHaveBeenCalledWith('hy', 'common.save', 'Պահպանել');
      expect(saveLanguageTerm).toHaveBeenCalledWith('hy', en.common.save, 'Պահպանել');
    });
    expect(onSaved).toHaveBeenCalled();
    // Checkmark stays on for the edited row even without a draft reload.
    expect(screen.getByLabelText('common.save').props.accessibilityState.checked).toBe(true);
  });

  it('does not offer the terminology pin for non-untranslated categories', async () => {
    await render(
      <AdminLanguageFix
        target={{ code: 'hy', name: 'Armenian' }}
        entries={entries}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );
    await act(async () => {
      fireEvent.press(await screen.findByLabelText('common.loading'));
    });
    expect(screen.queryByText(pinTitle)).toBeNull();
    const input = await screen.findByPlaceholderText(en.admin.languageFixValuePlaceholder);
    await act(async () => {
      fireEvent.changeText(input, 'Բեռնում');
    });
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: saveTitle }));
    });
    await waitFor(() => {
      expect(saveLanguageEntry).toHaveBeenCalledWith('hy', 'common.loading', 'Բեռնում');
    });
    expect(saveLanguageTerm).not.toHaveBeenCalled();
  });
});
