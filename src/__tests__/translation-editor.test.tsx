import { createRef } from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import {
  TranslationEditor,
  type TranslationEditorHandle,
} from '@/components/translation-editor';

jest.mock('@/contexts/locale', () => ({
  useLocale: () => ({
    locale: 'en',
    languages: [
      { code: 'en', nativeName: 'English' },
      { code: 'de', nativeName: 'Deutsch' },
    ],
  }),
}));

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

// react-native-maps has no jest environment; the editor only renders the
// picker with `includeLocation`, which these tests do not exercise.
jest.mock('@/components/location-picker', () => ({
  LocationPicker: () => null,
}));

jest.mock('@/lib/geocode', () => ({
  translateGeoAddress: jest.fn(async (address: unknown) => address),
}));

jest.mock('@/lib/api/translations', () => ({
  getQueueTranslations: jest.fn(),
  getOrgTranslations: jest.fn(),
  saveQueueTranslations: jest.fn(),
  saveOrgTranslations: jest.fn(),
  aiTranslateQueue: jest.fn(),
  aiTranslateOrg: jest.fn(),
}));

jest.mock('@/lib/api/ai', () => ({
  waitForAiJob: jest.fn(),
}));

const api = () => jest.requireMock('@/lib/api/translations');
const ai = () => jest.requireMock('@/lib/api/ai');

const bundle = {
  defaultLocale: 'en',
  canonical: {
    name: 'Canonical',
    description: '',
    address: '',
    city: '',
    state_region: '',
    postcode: '',
    country: '',
    country_code: '',
    latitude: null,
    longitude: null,
  },
  translations: [],
};

/** A finished draft-only job result carrying one generated locale. */
function jobResult(name: string) {
  return {
    status: 'done',
    result: { translations: { de: { name, contentHash: 'h1' } } },
  };
}

/**
 * Editor draft workflow: AI generation fills the target language's fields only,
 * translating the current (possibly unsaved) canonical text, and nothing is
 * persisted until the host's Save calls the batch endpoint.
 */
describe('TranslationEditor draft-only AI generation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    api().getQueueTranslations.mockResolvedValue(bundle);
    api().getOrgTranslations.mockResolvedValue(bundle);
    api().saveQueueTranslations.mockResolvedValue({ ok: true, changed: true });
    api().saveOrgTranslations.mockResolvedValue({ ok: true, changed: true });
    api().aiTranslateQueue.mockResolvedValue({ jobId: 'job-1' });
    api().aiTranslateOrg.mockResolvedValue({ jobId: 'job-1' });
    ai().waitForAiJob.mockResolvedValue(jobResult('KI Name'));
  });

  /** Edit the canonical name, switch to German, press Translate with AI. */
  async function editSourceSwitchAndGenerate(utils: Awaited<ReturnType<typeof render>>) {
    await fireEvent.changeText(utils.getByPlaceholderText('Name'), 'Edited source');
    await fireEvent.press(utils.getByTestId('content-locale-trigger'));
    await waitFor(() => expect(utils.getByTestId('content-locale-de')).toBeTruthy());
    await fireEvent.press(utils.getByTestId('content-locale-de'));
    await waitFor(() => expect(utils.getByText('Translate with AI')).toBeTruthy());
    await fireEvent.press(utils.getByText('Translate with AI'));
  }

  it('translates the unsaved source into a target draft without saving', async () => {
    const utils = await render(<TranslationEditor kind="queue" id="q1" />);
    await waitFor(() => expect(api().getQueueTranslations).toHaveBeenCalledWith('q1'));

    await editSourceSwitchAndGenerate(utils);

    await waitFor(() => expect(api().aiTranslateQueue).toHaveBeenCalledTimes(1));
    const [id, payload] = api().aiTranslateQueue.mock.calls[0];
    expect(id).toBe('q1');
    expect(payload.locales).toEqual(['de']);
    expect(payload.draftOnly).toBe(true);
    // The source is the editor's current canonical fields, not the stored row.
    expect(payload.source.name).toBe('Edited source');

    // The generated text lands in the target draft…
    await waitFor(() => expect(utils.getByDisplayValue('KI Name')).toBeTruthy());
    // …and nothing was persisted.
    expect(api().saveQueueTranslations).not.toHaveBeenCalled();
  }, 30_000);

  it('preserves other language drafts around a generation', async () => {
    const utils = await render(<TranslationEditor kind="queue" id="q1" />);
    await waitFor(() => expect(api().getQueueTranslations).toHaveBeenCalled());

    await editSourceSwitchAndGenerate(utils);
    await waitFor(() => expect(utils.getByDisplayValue('KI Name')).toBeTruthy());

    // Back to English: the unsaved canonical draft survived the generation.
    await fireEvent.press(utils.getByTestId('content-locale-trigger'));
    await waitFor(() => expect(utils.getByTestId('content-locale-en')).toBeTruthy());
    await fireEvent.press(utils.getByTestId('content-locale-en'));
    expect(utils.getByDisplayValue('Edited source')).toBeTruthy();
  });

  it('discards a result when the target was edited while generating', async () => {
    let resolveJob!: (value: unknown) => void;
    ai().waitForAiJob.mockReturnValue(
      new Promise((resolve) => {
        resolveJob = resolve;
      }),
    );
    const utils = await render(<TranslationEditor kind="queue" id="q1" />);
    await waitFor(() => expect(api().getQueueTranslations).toHaveBeenCalled());

    await editSourceSwitchAndGenerate(utils);
    await waitFor(() => expect(api().aiTranslateQueue).toHaveBeenCalled());

    // The UI lock prevents edits while generating (fields are disabled), so
    // drive the handler directly: the revision guard is defense-in-depth for
    // any future edit path that bypasses the lock.
    await act(async () => {
      utils.getByPlaceholderText('Name').props.onChangeText('User text');
    });
    await act(async () => {
      resolveJob(jobResult('KI Name'));
    });

    await waitFor(() => expect(utils.getByText(/discarded/i)).toBeTruthy());
    expect(utils.getByDisplayValue('User text')).toBeTruthy();
    expect(utils.queryByDisplayValue('KI Name')).toBeNull();
  });

  it('saves every edited language in one batch, with the AI origin', async () => {
    const ref = createRef<TranslationEditorHandle>();
    const utils = await render(<TranslationEditor ref={ref} kind="queue" id="q1" />);
    await waitFor(() => expect(api().getQueueTranslations).toHaveBeenCalled());

    await editSourceSwitchAndGenerate(utils);
    await waitFor(() => expect(utils.getByDisplayValue('KI Name')).toBeTruthy());

    await act(async () => {
      await ref.current?.saveAll();
    });

    expect(api().saveQueueTranslations).toHaveBeenCalledTimes(1);
    const [id, entries] = api().saveQueueTranslations.mock.calls[0];
    expect(id).toBe('q1');
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ locale: 'en', name: 'Edited source' }),
        expect.objectContaining({ locale: 'de', name: 'KI Name', aiJobId: 'job-1' }),
      ]),
    );
  });

  it('keeps the drafts when the batch save fails', async () => {
    api().saveQueueTranslations.mockRejectedValueOnce(new Error('boom'));
    const ref = createRef<TranslationEditorHandle>();
    const utils = await render(<TranslationEditor ref={ref} kind="queue" id="q1" />);
    await waitFor(() => expect(api().getQueueTranslations).toHaveBeenCalled());

    await editSourceSwitchAndGenerate(utils);
    await waitFor(() => expect(utils.getByDisplayValue('KI Name')).toBeTruthy());

    await act(async () => {
      await expect(ref.current?.saveAll()).rejects.toThrow('boom');
    });

    // Nothing was reloaded or cleared: the drafts are still there for a retry.
    expect(utils.getByDisplayValue('KI Name')).toBeTruthy();
    expect(api().getQueueTranslations).toHaveBeenCalledTimes(1);
  });
});
