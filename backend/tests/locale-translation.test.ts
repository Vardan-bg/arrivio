import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/config', () => ({ config: { ai: { localeChunkMaxChars: 6000 } } }));
vi.mock('../src/lib/ai', () => ({ aiChat: vi.fn() }));
vi.mock('../src/lib/textTranslate', () => ({ translateTexts: vi.fn() }));
import { config } from '../src/config';
import { aiChat } from '../src/lib/ai';
import { translateTexts } from '../src/lib/textTranslate';
import {
  LocaleTranslationCancelled,
  translateLocaleFile,
  type LocaleCheckpoint,
} from '../src/lib/locale-translation';
import { pathKey, readEnglishLocale } from '../src/lib/translate';
const chat = vi.mocked(aiChat);
/** The app config is `as const`; tests need to vary the chunk size. */
const aiConfig = config.ai as { localeChunkMaxChars: number };
const response = (json: unknown) => ({
  json,
  provider: 'test',
  model: 'test',
  usage: null,
  text: '{}',
});
const englishSource = (count = 10) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, index) => [`key${index}`, `English sentence ${index}`]),
  );
beforeEach(() => {
  vi.resetAllMocks();
  aiConfig.localeChunkMaxChars = 6000;
});

it('reaches a resumed gap without persisting or checking Stop for each completed chunk', async () => {
  aiConfig.localeChunkMaxChars = 1000;
  const source = Object.fromEntries(
    Array.from({ length: 30 }, (_, i) => [`key${i}`, `English sentence ${i} ${'x'.repeat(900)}`]),
  );
  const checkpoint: LocaleCheckpoint = {
    values: Object.fromEntries(
      Array.from({ length: 29 }, (_, i) => [pathKey([`key${i}`]), `Traducción ${i}`]),
    ),
  };
  const persist = vi.fn(async () => {});
  const shouldStop = vi.fn(async () => false);
  chat.mockImplementation(async () => {
    // One initial snapshot and one before the actual repair, regardless of
    // the 29 already completed chunks preceding it.
    expect(persist).toHaveBeenCalledTimes(2);
    expect(shouldStop).toHaveBeenCalledTimes(2);
    return response({ key29: 'Última traducción' });
  });
  const result = await translateLocaleFile(
    source, 'es', 'Spanish', true, undefined, checkpoint, persist, { shouldStop },
  );
  expect(chat).toHaveBeenCalledTimes(1);
  expect(result.file.key29).toBe('Última traducción');
  expect(persist).toHaveBeenCalledTimes(4);
});

it('sends more than 3000 serialized characters together in a new locale batch', async () => {
  const source = { first: 'a'.repeat(2000), second: 'b'.repeat(2000) };
  const checkpoint: LocaleCheckpoint = { values: {} };
  chat.mockResolvedValue(response({ first: 'primero', second: 'segundo' }));
  const result = await translateLocaleFile(source, 'es', 'Spanish', true, undefined, checkpoint);
  expect(result.file).toEqual({ first: 'primero', second: 'segundo' });
  expect(chat).toHaveBeenCalledTimes(1);
  expect(Object.keys((chat.mock.calls[0][0].input as { entries: object }).entries)).toEqual([
    'first',
    'second',
  ]);
  expect(checkpoint.chunkMaxChars).toBe(6000);
});

it('reuses cached strings unless forceCache bypasses the cache', async () => {
  const source = { greeting: 'Hello', farewell: 'Goodbye' };
  const cache = {
    load: vi.fn(async () => new Map([[pathKey(['greeting']), 'Hola']])),
    save: vi.fn(async () => {}),
  };
  chat.mockResolvedValue(response({ farewell: 'Adiós' }));
  const result = await translateLocaleFile(
    source,
    'es',
    'Spanish',
    true,
    undefined,
    { values: {} },
    undefined,
    { cache },
  );
  expect(result.file).toEqual({ greeting: 'Hola', farewell: 'Adiós' });
  expect(chat).toHaveBeenCalledTimes(1);
  expect((chat.mock.calls[0][0].input as { entries: object }).entries).toEqual({
    farewell: 'Goodbye',
  });
  expect(cache.save).toHaveBeenCalledWith(
    'es',
    [{ key: 'farewell', source: 'Goodbye', translated: 'Adiós' }],
    'test',
    'test',
  );

  chat.mockClear();
  chat.mockResolvedValue(response({ greeting: 'Hola', farewell: 'Adiós' }));
  cache.load.mockClear();
  await translateLocaleFile(source, 'es', 'Spanish', true, undefined, { values: {} }, undefined, {
    cache,
    forceCache: true,
  });
  expect(cache.load).not.toHaveBeenCalled();
  expect((chat.mock.calls[0][0].input as { entries: object }).entries).toEqual({
    greeting: 'Hello',
    farewell: 'Goodbye',
  });
});

it('stops between chunks and keeps accepted strings for a later resume', async () => {
  const source = { first: 'a'.repeat(3000), second: 'b'.repeat(3000) };
  const checkpoint: LocaleCheckpoint = { values: {} };
  chat.mockResolvedValue(response({ first: 'primero' }));
  const shouldStop = vi.fn(async () => Object.keys(checkpoint.values).length > 0);

  await expect(
    translateLocaleFile(source, 'es', 'Spanish', true, undefined, checkpoint, undefined, {
      shouldStop,
    }),
  ).rejects.toBeInstanceOf(LocaleTranslationCancelled);

  expect(checkpoint.values[pathKey(['first'])]).toBe('primero');
  expect(checkpoint.values[pathKey(['second'])]).toBeUndefined();
  expect(chat).toHaveBeenCalledTimes(1);
});

it('retains legacy part numbers while skipping their previously accepted strings', async () => {
  const source = { first: 'a'.repeat(2000), second: 'b'.repeat(2000), third: 'c'.repeat(2000) };
  const checkpoint: LocaleCheckpoint = {
    values: { [pathKey(['first'])]: 'primero' },
    deferredChunks: [2],
  };
  chat.mockImplementation(async ({ input }) => {
    const entries = (input as { entries: Record<string, string> }).entries;
    return response(Object.fromEntries(Object.keys(entries).map((key) => [key, 'traducido'])));
  });
  const persist = vi.fn(async () => {});
  await translateLocaleFile(source, 'es', 'Spanish', true, undefined, checkpoint, persist);
  expect(checkpoint.chunkMaxChars).toBe(3000);
  expect(chat).toHaveBeenCalledTimes(2);
  expect(persist).toHaveBeenCalledWith(expect.objectContaining({ chunksTotal: 3 }));
  expect(
    chat.mock.calls.every(
      ([request]) => !('first' in (request.input as { entries: Record<string, string> }).entries),
    ),
  ).toBe(true);
});

it.each(['zh-CN', 'hi'])(
  'accepts the exact formerly blocking admin strings for %s',
  async (locale) => {
    const en = readEnglishLocale();
    const admin = en.admin as Record<string, string>;
    const source = {
      admin: {
        useAiHint: admin.useAiHint,
        languageAvailabilityHint: admin.languageAvailabilityHint,
      },
    };
    chat.mockResolvedValue(
      response(
        locale === 'zh-CN'
          ? {
              'admin.useAiHint':
                '开启：先使用人工智能，失败时改用专用翻译接口。关闭：仅使用专用翻译接口。',
              'admin.languageAvailabilityHint': '禁用后会隐藏该语言，并从下次 SEO 导出中移除。',
            }
          : {
              'admin.useAiHint':
                'चालू: पहले कृत्रिम बुद्धिमत्ता से अनुवाद करें, विफल होने पर समर्पित अनुवाद सेवाओं का उपयोग करें। बंद: केवल समर्पित सेवाएँ।',
              'admin.languageAvailabilityHint': 'बंद करने पर भाषा अगले SEO निर्यात से हट जाती है।',
            },
      ),
    );
    const result = await translateLocaleFile(source, locale, locale, true);
    expect(Object.keys(result.file.admin as object)).toHaveLength(2);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(translateTexts).not.toHaveBeenCalled();
  },
);

it('keeps valid strings and requests only missing or corrupted strings on retry', async () => {
  chat
    .mockResolvedValueOnce(response({ title: 'Hola', count: '{{otro}} lugares' }))
    .mockResolvedValueOnce(response({ count: '{{count}} lugares' }));
  const progress = vi.fn(async () => {});
  const file = await translateLocaleFile(
    { title: 'Hello', count: '{{count}} places' },
    'es',
    'Spanish',
    true,
    undefined,
    { values: {} },
    progress,
  );
  expect(file.file).toEqual({ title: 'Hola', count: '{{count}} lugares' });
  expect(chat.mock.calls[1][0].input).toMatchObject({ entries: { count: '{{count}} places' } });
  expect(progress).toHaveBeenCalledWith(
    expect.objectContaining({ stringsDone: 1, stringsTotal: 2 }),
  );
  expect(translateTexts).not.toHaveBeenCalled();
});

it('defers a failed chunk once and uses text only in the final pass', async () => {
  chat.mockRejectedValue(new Error('malformed JSON'));
  await expect(translateLocaleFile({ a: 'Hello' }, 'es', 'Spanish', true)).rejects.toThrow(
    'malformed JSON',
  );
  expect(chat).toHaveBeenCalledTimes(2); // first pass + one deferred pass
  expect(translateTexts).toHaveBeenCalledTimes(1);
  expect(chat).toHaveBeenCalledWith(expect.objectContaining({ timeoutMs: 60_000 }));
});

it('resumes persisted chunks after a failure without requesting accepted strings again', async () => {
  const checkpoint: LocaleCheckpoint = { values: {} };
  const source = { first: 'a'.repeat(3000), second: 'b'.repeat(3000) };
  chat
    .mockResolvedValueOnce(response({ first: 'primero' }))
    .mockRejectedValue(new Error('timeout'));
  let durable = checkpoint;
  await expect(
    translateLocaleFile(source, 'es', 'Spanish', true, undefined, checkpoint, async () => {
      durable = structuredClone(checkpoint);
    }),
  ).rejects.toThrow('timeout');
  expect(durable.values[pathKey(['first'])]).toBe('primero');
  expect(durable.chunkMaxChars).toBe(6000);
  aiConfig.localeChunkMaxChars = 12000;
  chat.mockClear().mockResolvedValue(response({ second: 'segundo' }));
  const result = await translateLocaleFile(source, 'es', 'Spanish', true, undefined, durable);
  expect(result.file).toEqual({ first: 'primero', second: 'segundo' });
  expect(chat).toHaveBeenCalledTimes(1);
  expect(chat.mock.calls[0][0].input).toMatchObject({ entries: { second: source.second } });
  expect(durable.chunkMaxChars).toBe(6000);
});

it('finishes later parts before retrying a failed part and completes the same language', async () => {
  const source = { bad: 'a'.repeat(3000), good: 'b'.repeat(3000) };
  const checkpoint: LocaleCheckpoint = { values: {} };
  const order: string[] = [];
  let badAttempts = 0;
  chat.mockImplementation(async ({ input }) => {
    const entries = (input as { entries: Record<string, string> }).entries;
    if ('bad' in entries) {
      order.push('bad');
      if (++badAttempts <= 1) throw new Error('temporarily unavailable');
      return response({ bad: 'recuperado' });
    }
    order.push('good');
    return response({ good: 'listo' });
  });
  vi.mocked(translateTexts).mockResolvedValue(null);
  const states: { phase: string; parts: number[]; missing: number }[] = [];
  const result = await translateLocaleFile(
    source,
    'es',
    'Spanish',
    true,
    undefined,
    checkpoint,
    async (p) => {
      states.push({ phase: p.phase, parts: [...p.deferredChunks], missing: p.deferredStrings });
    },
  );
  expect(order).toEqual(['bad', 'good', 'bad']);
  expect(result.file).toEqual({ bad: 'recuperado', good: 'listo' });
  expect(states).toContainEqual({ phase: 'translating', parts: [1], missing: 1 });
  expect(states.some((s) => s.phase === 'retrying')).toBe(true);
  expect(checkpoint.deferredChunks).toEqual([]);
});

it('keeps later accepted parts durable but never returns an incomplete locale as publishable', async () => {
  const source = { bad: 'a'.repeat(3000), good: 'b'.repeat(3000) };
  const checkpoint: LocaleCheckpoint = { values: {} };
  chat.mockImplementation(async ({ input }) => {
    const entries = (input as { entries: Record<string, string> }).entries;
    if ('bad' in entries) throw new Error('untranslatable');
    return response({ good: 'listo' });
  });
  vi.mocked(translateTexts).mockResolvedValue(null);
  await expect(
    translateLocaleFile(source, 'es', 'Spanish', true, undefined, checkpoint),
  ).rejects.toThrow('locale incomplete: 1 strings in parts 1');
  expect(checkpoint.values[pathKey(['good'])]).toBe('listo');
  expect(checkpoint.deferredChunks).toEqual([1]);
  chat.mockClear().mockResolvedValue(response({ bad: 'recuperado' }));
  await translateLocaleFile(source, 'es', 'Spanish', true, undefined, checkpoint);
  expect(chat).toHaveBeenCalledTimes(1);
  expect(chat.mock.calls[0][0].input).toMatchObject({ entries: { bad: source.bad } });
});

it('retries a whole provider-failed chunk only in the final pass', async () => {
  const checkpoint: LocaleCheckpoint = { values: {} };
  const requests: string[][] = [];
  chat.mockImplementation(async ({ input }) => {
    const entries = (input as { entries: Record<string, string> }).entries;
    requests.push(Object.keys(entries));
    throw new Error('provider unavailable');
  });
  vi.mocked(translateTexts).mockResolvedValue({
    values: ['Mala frase', 'Buena frase'],
    provider: 'google',
    model: 'translate-api',
  });
  const result = await translateLocaleFile(
    { bad: 'Bad sentence', good: 'Good sentence' },
    'es',
    'Spanish',
    true,
    undefined,
    checkpoint,
  );
  expect(result.file).toEqual({ bad: 'Mala frase', good: 'Buena frase' });
  expect(requests).toEqual([
    ['bad', 'good'],
    ['bad', 'good'],
  ]);
  expect(translateTexts).toHaveBeenCalledTimes(1);
  expect(checkpoint.textFallback).toEqual({
    [pathKey(['bad'])]: 'google',
    [pathKey(['good'])]: 'google',
  });
});

it('does not burn provider retries when checkpoint storage fails', async () => {
  await expect(
    translateLocaleFile(
      { a: 'Hello' },
      'es',
      'Spanish',
      true,
      undefined,
      { values: {} },
      async () => {
        throw new Error('database unavailable');
      },
    ),
  ).rejects.toThrow('database unavailable');
  expect(chat).not.toHaveBeenCalled();
});

it('accepts a language-code example but repairs a missing required value', async () => {
  chat
    .mockResolvedValueOnce(response({ 'admin.fieldCode': 'رمز، مثلاً hy' }))
    .mockResolvedValueOnce(response({ 'role.ownerHint': 'أنشئ مؤسساتك' }));
  const result = await translateLocaleFile(
    { admin: { fieldCode: 'code, e.g. hy' }, role: { ownerHint: 'Create organizations' } },
    'ar',
    'Arabic',
    true,
  );
  expect(result.file.admin).toEqual({ fieldCode: 'رمز، مثلاً hy' });
  expect(chat.mock.calls[1][0].input).toMatchObject({
    entries: { 'role.ownerHint': 'Create organizations' },
  });
});

it('does not trust a corrupted saved checkpoint', async () => {
  const saved = { values: { [pathKey(['count'])]: '{{wrong}}' } };
  chat.mockResolvedValue(response({ count: '{{count}} lugares' }));
  const result = await translateLocaleFile(
    { count: '{{count}} places' },
    'es',
    'Spanish',
    true,
    undefined,
    saved,
  );
  expect(result.file.count).toBe('{{count}} lugares');
  expect(chat).toHaveBeenCalledTimes(1);
});

it('uses text only for a repeatedly failing string and starts the next chunk with AI', async () => {
  const source = { first: 'a'.repeat(3000), bad: 'b'.repeat(3000), next: 'c'.repeat(3000) };
  chat.mockImplementation(async ({ input }) => {
    const entries = (input as { entries: Record<string, string> }).entries;
    if ('bad' in entries) throw new Error('AI rejected this sentence');
    return response(
      Object.fromEntries(Object.keys(entries).map((key) => [key, `Traducido ${key}`])),
    );
  });
  vi.mocked(translateTexts).mockImplementation(async (texts) => {
    expect(chat).toHaveBeenCalledTimes(4); // first, first-pass bad, next, final-pass bad
    expect(texts).toEqual([source.bad]);
    return { values: ['Reserva'], provider: 'google', model: 'translate-api' };
  });
  const checkpoint: LocaleCheckpoint = { values: {} };
  const result = await translateLocaleFile(source, 'es', 'Spanish', true, undefined, checkpoint);
  expect(result.file).toEqual({ first: 'Traducido first', bad: 'Reserva', next: 'Traducido next' });
  expect(chat).toHaveBeenCalledTimes(4);
  expect(translateTexts).toHaveBeenCalledTimes(1);
  expect(checkpoint.textFallback).toEqual({ '["bad"]': 'google' });
});

it('never invokes AI when the checkbox is off and both text providers fail', async () => {
  vi.mocked(translateTexts).mockRejectedValue(new Error('google and azure unavailable'));
  await expect(translateLocaleFile({ title: 'Hello' }, 'es', 'Spanish', false)).rejects.toThrow(
    'google and azure unavailable',
  );
  expect(chat).not.toHaveBeenCalled();
});

it('reports the current provider separately from accepted translations and persists the last one', async () => {
  let part = 0;
  const states: { current: string | null; last: string | null; part: number | undefined }[] = [];
  const checkpoint: LocaleCheckpoint = { values: {} };
  chat.mockImplementation(async (request) => {
    const provider = ++part === 1 ? 'gemini' : 'groq';
    await request.onProviderStart?.({ id: provider, model: `model-${provider}` });
    const entries = (request.input as { entries: Record<string, string> }).entries;
    return {
      ...response(Object.fromEntries(Object.keys(entries).map((key) => [key, 'traducido']))),
      provider,
      model: `model-${provider}`,
    };
  });
  await translateLocaleFile(
    { first: 'a'.repeat(3000), second: 'b'.repeat(3000) },
    'es',
    'Spanish',
    true,
    undefined,
    checkpoint,
    async (progress) => {
      states.push({
        current: progress.currentTranslator?.provider ?? null,
        last: progress.lastTranslator?.provider ?? null,
        part: progress.lastTranslator?.chunk,
      });
    },
  );
  expect(states).toContainEqual({ current: 'gemini', last: null, part: undefined });
  expect(states).toContainEqual({ current: 'groq', last: 'gemini', part: 1 });
  expect(states.at(-1)).toEqual({ current: null, last: 'groq', part: 2 });
  expect(checkpoint.lastTranslator).toMatchObject({
    provider: 'groq',
    model: 'model-groq',
    locale: 'es',
    chunk: 2,
  });
});

it('reports fallback translator attempts without marking a failure as accepted', async () => {
  chat.mockRejectedValue(new Error('AI unavailable'));
  vi.mocked(translateTexts).mockImplementation(
    async (_texts, _from, _to, _log, onProviderStart) => {
      await onProviderStart?.('google');
      await onProviderStart?.('azure');
      return { values: ['hola'], provider: 'azure', model: 'translate-api' };
    },
  );
  const states: string[] = [];
  const checkpoint: LocaleCheckpoint = { values: {} };
  await translateLocaleFile(
    { title: 'Hello' },
    'es',
    'Spanish',
    true,
    undefined,
    checkpoint,
    async (progress) => {
      if (progress.currentTranslator) states.push(progress.currentTranslator.provider);
    },
  );
  expect(states).toEqual(expect.arrayContaining(['google', 'azure']));
  expect(checkpoint.lastTranslator?.provider).toBe('azure');
});

it('rejects a Latin locale whose translation is the English source', async () => {
  const source = englishSource();
  chat.mockResolvedValue(response(source));
  await expect(
    translateLocaleFile(source, 'es', 'Spanish', true, undefined, { values: {} }),
  ).rejects.toThrow('untranslated locale: 100% of strings are identical to English');
});

it('rejects an echoed English file from the text-only path', async () => {
  const source = englishSource();
  vi.mocked(translateTexts).mockResolvedValue({
    values: Object.values(source),
    provider: 'google',
    model: 'translate-api',
  });
  await expect(
    translateLocaleFile(source, 'es', 'Spanish', false, undefined, { values: {} }),
  ).rejects.toThrow('untranslated locale');
});

it('keeps accepted leaves and passes repair feedback to the next provider', async () => {
  chat.mockImplementationOnce(async (request) => {
    await expect(request.validate!(response({ good: '你好', bad: '打开 web' }))).rejects.toThrow(
      'untranslated Latin words',
    );
    const next = request.inputForAttempt!() as { entries: object; repairs: object };
    expect(next.entries).toEqual({ bad: 'Open web' });
    expect(next.repairs).toEqual({
      bad: {
        previous: '打开 web',
        issue: 'untranslated Latin words: web',
        category: 'untranslated',
      },
    });
    const fixed = response({ bad: '打开网页' });
    await request.validate!(fixed);
    return fixed;
  });
  const result = await translateLocaleFile(
    { good: 'Hello', bad: 'Open web' },
    'zh-CN',
    'Chinese',
    true,
  );
  expect(result.file).toEqual({ good: '你好', bad: '打开网页' });
  expect(chat).toHaveBeenCalledTimes(1);
});

it('persists rejected keys and resumes only their repair with a fresh per-run budget', async () => {
  const checkpoint: LocaleCheckpoint = { values: {} };
  let durable = checkpoint;
  chat.mockResolvedValue(response({ good: '你好', bad: 'Open settings' }));
  vi.mocked(translateTexts).mockResolvedValue(null);
  await expect(
    translateLocaleFile(
      { good: 'Hello', bad: 'Open settings' },
      'zh-CN',
      'Chinese',
      true,
      undefined,
      checkpoint,
      async () => {
        durable = structuredClone(checkpoint);
      },
    ),
  ).rejects.toThrow('locale incomplete');
  expect(durable.values[pathKey(['good'])]).toBe('你好');
  expect(durable.values[pathKey(['bad'])]).toBeUndefined();
  expect(durable.failures?.bad).toMatchObject({
    category: 'untranslated',
    previous: 'Open settings',
    issue: 'untranslated Latin words: open, settings',
    attempts: 2,
    promptVersion: 2,
  });
  expect(chat).toHaveBeenCalledTimes(2);

  chat.mockClear().mockResolvedValue(response({ bad: '打开设置' }));
  const result = await translateLocaleFile(
    { good: 'Hello', bad: 'Open settings' },
    'zh-CN',
    'Chinese',
    true,
    undefined,
    durable,
  );
  expect(result.file).toEqual({ good: '你好', bad: '打开设置' });
  expect(chat).toHaveBeenCalledTimes(1);
  expect(chat.mock.calls[0][0].input).toMatchObject({
    entries: { bad: 'Open settings' },
    repairs: {
      bad: {
        previous: 'Open settings',
        issue: 'untranslated Latin words: open, settings',
        category: 'untranslated',
      },
    },
  });
  expect(durable.failures?.bad).toBeUndefined();
});

it('defers a first-pass validation failure and repairs it after later chunks finish', async () => {
  const source = { bad: 'Open settings '.repeat(215), good: 'b'.repeat(3000) };
  const checkpoint: LocaleCheckpoint = { values: {} };
  const order: string[][] = [];
  let badCalls = 0;
  chat.mockImplementation(async ({ input }) => {
    const typed = input as {
      entries: Record<string, string>;
      repairs?: Record<string, { issue: string }>;
    };
    order.push(Object.keys(typed.entries));
    if ('bad' in typed.entries) {
      badCalls += 1;
      if (badCalls === 1) return response({ bad: 'Open settings' });
      expect(typed.repairs?.bad?.issue).toBe('untranslated Latin words: open, settings');
      return response({ bad: '打开设置' });
    }
    return response({ good: '你好' });
  });
  const result = await translateLocaleFile(source, 'zh-CN', 'Chinese', true, undefined, checkpoint);
  expect(order).toEqual([['bad'], ['good'], ['bad']]);
  expect(chat).toHaveBeenCalledTimes(3);
  expect(vi.mocked(translateTexts)).not.toHaveBeenCalled();
  expect(result.file).toEqual({ bad: '打开设置', good: '你好' });
  expect(checkpoint.failures?.bad).toBeUndefined();
});

it('persists a text batch before stopping and resumes only the remaining strings', async () => {
  const source = { first: 'a'.repeat(4000), second: 'b'.repeat(4000) };
  const checkpoint: LocaleCheckpoint = { values: {} };
  vi.mocked(translateTexts).mockResolvedValueOnce({
    values: ['primero'],
    provider: 'google',
    model: 'translate-api',
  });
  await expect(
    translateLocaleFile(source, 'es', 'Spanish', false, undefined, checkpoint, undefined, {
      shouldStop: async () => Object.keys(checkpoint.values).length > 0,
    }),
  ).rejects.toBeInstanceOf(LocaleTranslationCancelled);
  expect(checkpoint.values[pathKey(['first'])]).toBe('primero');
  vi.mocked(translateTexts).mockResolvedValueOnce({
    values: ['segundo'],
    provider: 'google',
    model: 'translate-api',
  });
  const result = await translateLocaleFile(source, 'es', 'Spanish', false, undefined, checkpoint);
  expect(result.file).toEqual({ first: 'primero', second: 'segundo' });
  expect(vi.mocked(translateTexts).mock.calls[1][0]).toEqual([source.second]);
});

it('does not resend accepted text values when switching translators', async () => {
  chat.mockRejectedValue(new Error('AI unavailable'));
  vi.mocked(translateTexts).mockImplementation(
    async (_texts, _from, _to, _log, _start, _control, validation) => {
      expect(validation?.inputForAttempt()).toEqual(['Hello', 'Open settings']);
      await expect(
        validation!.validate({
          values: ['你好', 'Open settings'],
          provider: 'google',
          model: 'translate-api',
        }),
      ).rejects.toThrow('untranslated Latin');
      expect(validation?.inputForAttempt()).toEqual(['Open settings']);
      const result = { values: ['打开设置'], provider: 'azure' as const, model: 'translate-api' };
      await validation!.validate(result);
      return result;
    },
  );
  const result = await translateLocaleFile(
    { good: 'Hello', bad: 'Open settings' },
    'zh-CN',
    'Chinese',
    false,
  );
  expect(result.file).toEqual({ good: '你好', bad: '打开设置' });
});

it('continues text-only batches without an immediate retry and resumes only the gap later', async () => {
  const source = {
    first: 'a'.repeat(4000),
    bad: 'b'.repeat(4000),
    next: 'c'.repeat(4000),
  };
  const checkpoint: LocaleCheckpoint = { values: {} };
  const calls: string[] = [];
  let badAttempts = 0;
  vi.mocked(translateTexts).mockImplementation(async (texts) => {
    const key = texts[0] === source.first ? 'first' : texts[0] === source.bad ? 'bad' : 'next';
    calls.push(key);
    const value =
      key === 'first'
        ? '第一'
        : key === 'next'
          ? '下一个'
          : ++badAttempts === 1
            ? 'Open settings'
            : '打开设置';
    return { values: [value], provider: 'google', model: 'translate-api' };
  });

  await expect(
    translateLocaleFile(source, 'zh-CN', 'Chinese', false, undefined, checkpoint),
  ).rejects.toThrow('locale incomplete: 1 strings');

  expect(calls).toEqual(['first', 'bad', 'next']);
  expect(checkpoint.values[pathKey(['first'])]).toBe('第一');
  expect(checkpoint.values[pathKey(['next'])]).toBe('下一个');
  expect(checkpoint.failures?.bad).toMatchObject({ category: 'untranslated', attempts: 1 });

  const result = await translateLocaleFile(
    source,
    'zh-CN',
    'Chinese',
    false,
    undefined,
    checkpoint,
  );
  expect(calls).toEqual(['first', 'bad', 'next', 'bad']);
  expect(result.file).toEqual({ first: '第一', bad: '打开设置', next: '下一个' });
  expect(checkpoint.failures ?? {}).toEqual({});
});

it('accepts a latin-leak candidate once distinct providers keep the same token', async () => {
  // Every provider keeps a brand word Latin (Zebra) that the static allowlist
  // does not know: >=3 identical rejections from >=2 providers means it is a
  // deliberate passthrough, not an untranslated word.
  const source = { good: 'Hello', bad: 'Zebra NAS backup' };
  const leak = { bad: 'Резервна копія на Zebra NAS' };
  chat.mockImplementationOnce(async (request) => {
    await expect(
      request.validate!({ ...response({ good: 'Привіт', ...leak }), provider: 'p1' }),
    ).rejects.toThrow('untranslated Latin words');
    await expect(
      request.validate!({ ...response(leak), provider: 'p2' }),
    ).rejects.toThrow('untranslated Latin words');
    const third = { ...response(leak), provider: 'p3' };
    await request.validate!(third);
    return third;
  });
  const result = await translateLocaleFile(source, 'uk', 'Ukrainian', true);
  expect(result.file).toEqual({ good: 'Привіт', bad: 'Резервна копія на Zebra NAS' });
  expect(chat).toHaveBeenCalledTimes(1);
});

it('does not accept a latin leak repeated by a single provider', async () => {
  const source = { good: 'Hello', bad: 'Zebra NAS backup' };
  const leak = { bad: 'Резервна копія на Zebra NAS' };
  chat.mockImplementationOnce(async (request) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      await expect(
        request.validate!({ ...response({ good: 'Привіт', ...leak }) }),
      ).rejects.toThrow('untranslated Latin words');
    }
    const fixed = response({ bad: 'Резервна копія на Зебра NAS' });
    await request.validate!(fixed);
    return fixed;
  });
  const result = await translateLocaleFile(source, 'uk', 'Ukrainian', true);
  expect(result.file.bad).toBe('Резервна копія на Зебра NAS');
});

it('never consensus-accepts a wrong script or changed placeholders', async () => {
  const source = { good: 'Hello', bad: '{{name}} backup' };
  chat.mockImplementationOnce(async (request) => {
    for (const provider of ['p1', 'p2', 'p3']) {
      await expect(
        request.validate!({
          ...response({ good: 'Привіт', bad: 'резервна копія' }),
          provider,
        }),
      ).rejects.toThrow('changed placeholders');
    }
    const fixed = response({ bad: '{{name}} резервна копія' });
    await request.validate!(fixed);
    return fixed;
  });
  const result = await translateLocaleFile(source, 'uk', 'Ukrainian', true);
  expect(result.file.bad).toBe('{{name}} резервна копія');
});

it('consensus-accepts a latin leak on the text-api path across providers', async () => {
  vi.mocked(translateTexts).mockImplementation(
    async (_texts, _from, _to, _log, _start, _control, validation) => {
      await expect(
        validation!.validate({
          values: ['Привіт', 'Резервна копія на Zebra NAS'],
          provider: 'google',
          model: 'translate-api',
        }),
      ).rejects.toThrow('invalid translations');
      expect(validation?.inputForAttempt?.()).toEqual(['Zebra NAS backup']);
      await expect(
        validation!.validate({
          values: ['Резервна копія на Zebra NAS'],
          provider: 'azure',
          model: 'translate-api',
        }),
      ).rejects.toThrow('invalid translations');
      validation?.inputForAttempt?.();
      const third = {
        values: ['Резервна копія на Zebra NAS'],
        provider: 'google' as const,
        model: 'translate-api',
      };
      await validation!.validate(third);
      return third;
    },
  );
  const result = await translateLocaleFile(
    { good: 'Hello', bad: 'Zebra NAS backup' },
    'uk',
    'Ukrainian',
    false,
  );
  expect(result.file).toEqual({ good: 'Привіт', bad: 'Резервна копія на Zebra NAS' });
});

it('keeps consensus-accepted values when a checkpoint resumes', async () => {
  // Without the recorded consensus the resume-time guard would drop the
  // brand-token value as a latin leak and re-translate it.
  const source = { good: 'Hello', bad: 'Zebra NAS backup' };
  const checkpoint: LocaleCheckpoint = {
    values: {
      [pathKey(['good'])]: 'Привіт',
      [pathKey(['bad'])]: 'Резервна копія на Zebra NAS',
    },
    latinConsensus: [pathKey(['bad'])],
  };
  const result = await translateLocaleFile(source, 'uk', 'Ukrainian', true, undefined, checkpoint);
  expect(result.file).toEqual({ good: 'Привіт', bad: 'Резервна копія на Zebra NAS' });
  expect(chat).not.toHaveBeenCalled();
});
