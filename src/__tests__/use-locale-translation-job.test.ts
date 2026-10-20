import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useLocaleTranslationJob } from '@/hooks/use-locale-translation-job';
import { apiFetch } from '@/lib/api-client';
import { getAiJob, type AiJob } from '@/lib/api/ai';
jest.mock('@/lib/api-client', () => ({ apiFetch: jest.fn() }));
jest.mock('@/lib/api/ai', () => ({ getAiJob: jest.fn() }));
const latest = jest.mocked(apiFetch);
const get = jest.mocked(getAiJob);
const running = {
  id: 'job',
  status: 'running',
  locales: 2,
  result: { progress: { completed: ['hy'], currentLocale: 'fr' } },
} as unknown as AiJob;
beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  latest.mockResolvedValue({ job: running });
  get.mockResolvedValue(running);
});
afterEach(() => jest.useRealTimers());
it('restores progress and prevents starting a second job after reload', async () => {
  const request = jest.fn();
  const first = await renderHook(() => useLocaleTranslationJob(true));
  await waitFor(() => expect(first.result.current.job?.id).toBe('job'));
  expect(first.result.current.completed).toEqual(['hy']);
  expect(first.result.current.busy).toBe(true);
  await act(async () => first.result.current.start(request));
  expect(request).not.toHaveBeenCalled();
  await first.unmount();
  const second = await renderHook(() => useLocaleTranslationJob(true));
  await waitFor(() => expect(second.result.current.currentLocale).toBe('fr'));
  expect(second.result.current.busy).toBe(true);
  await second.unmount();
  jest.useRealTimers();
});
it('keeps the lock through network errors, then unlocks at completion and stops polling', async () => {
  const hook = await renderHook(() => useLocaleTranslationJob(true));
  await waitFor(() => expect(hook.result.current.job).not.toBeNull());
  get.mockRejectedValueOnce(new Error('offline'));
  await act(async () => {
    jest.advanceTimersByTime(2500);
  });
  expect(hook.result.current.error).toBe(true);
  expect(hook.result.current.busy).toBe(true);
  get.mockResolvedValue({
    ...running,
    status: 'done',
    result: { progress: { completed: ['hy', 'fr'] } },
  });
  await act(async () => {
    jest.advanceTimersByTime(2500);
  });
  expect(hook.result.current.busy).toBe(false);
  const calls = get.mock.calls.length;
  await act(async () => {
    jest.advanceTimersByTime(10000);
  });
  expect(get).toHaveBeenCalledTimes(calls);
  await hook.unmount();
  jest.useRealTimers();
});
it('blocks generation until the initial server check succeeds', async () => {
  latest.mockRejectedValueOnce(new Error('offline'));
  const hook = await renderHook(() => useLocaleTranslationJob(true));
  await waitFor(() => expect(hook.result.current.error).toBe(true));
  const request = jest.fn();
  await act(async () => hook.result.current.start(request));
  expect(request).not.toHaveBeenCalled();
  expect(hook.result.current.busy).toBe(true);
  await hook.unmount();
  jest.useRealTimers();
});

it('receives chunk progress on the existing poll without reload or another POST', async () => {
  const hook = await renderHook(() => useLocaleTranslationJob(true));
  await waitFor(() => expect(hook.result.current.job).not.toBeNull());
  get.mockResolvedValue({
    ...running,
    result: {
      progress: {
        completed: ['hy'],
        currentLocale: 'fr',
        chunksDone: 3,
        chunksTotal: 17,
        stringsDone: 120,
        stringsTotal: 1508,
        deferredChunks: [2],
        deferredStrings: 1,
        phase: 'retrying',
        currentTranslator: { provider: 'groq', model: 'qwen', locale: 'fr', chunk: 4 },
        lastTranslator: { provider: 'gemini', model: 'flash', locale: 'fr', chunk: 3 },
      },
    },
  });
  await act(async () => {
    jest.advanceTimersByTime(2500);
  });
  expect(hook.result.current.chunkProgress).toMatchObject({
    chunksDone: 3,
    chunksTotal: 17,
    stringsDone: 120,
  });
  expect(hook.result.current.busy).toBe(true);
  expect(latest).toHaveBeenCalledTimes(1);
  expect(hook.result.current.currentTranslator?.provider).toBe('groq');
  expect(hook.result.current.lastTranslator?.provider).toBe('gemini');
  expect(hook.result.current.deferredChunks).toEqual([2]);
  expect(hook.result.current.deferredStrings).toBe(1);
  expect(hook.result.current.retryingParts).toBe(true);
  get.mockResolvedValue({
    ...running,
    result: {
      progress: {
        completed: ['hy'],
        currentLocale: 'fr',
        chunksDone: 4,
        chunksTotal: 17,
        deferredChunks: [],
        phase: 'translating',
        currentTranslator: null,
        lastTranslator: { provider: 'groq', model: 'qwen', locale: 'fr', chunk: 4 },
      },
    },
  });
  await act(async () => {
    jest.advanceTimersByTime(2500);
  });
  expect(hook.result.current.currentTranslator).toBeNull();
  expect(hook.result.current.retryingParts).toBe(false);
  expect(hook.result.current.deferredChunks).toEqual([]);
  expect(hook.result.current.lastTranslator).toMatchObject({ provider: 'groq', chunk: 4 });
  await hook.unmount();
  jest.useRealTimers();
});
