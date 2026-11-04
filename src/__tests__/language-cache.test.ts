import { listLanguages, type LanguageRow } from '@/lib/public/entities';
import { restGet } from '@/lib/public/rest';

jest.mock('@/lib/public/rest', () => ({ restGet: jest.fn() }));

function deferred() {
  let resolve!: (rows: LanguageRow[]) => void;
  const promise = new Promise<LanguageRow[]>((done) => { resolve = done; });
  return { promise, resolve };
}

it('deduplicates reads but a forced refresh supersedes older in-flight results', async () => {
  const old = deferred();
  const fresh = deferred();
  jest.mocked(restGet).mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  const first = listLanguages();
  const duplicate = listLanguages();
  expect(restGet).toHaveBeenCalledTimes(1);
  const forced = listLanguages({ fresh: true });
  expect(restGet).toHaveBeenCalledTimes(2);
  const enabled = [{ code: 'en', enabled: true }] as LanguageRow[];
  fresh.resolve(enabled);
  await expect(forced).resolves.toEqual(enabled);
  old.resolve([]);
  await Promise.all([first, duplicate]);
  await expect(listLanguages()).resolves.toEqual(enabled);
  expect(restGet).toHaveBeenCalledTimes(2);
});

it('allows retrying after a failed forced refresh', async () => {
  jest.mocked(restGet).mockRejectedValueOnce(new Error('offline'));
  await expect(listLanguages({ fresh: true })).rejects.toThrow('offline');
  jest.mocked(restGet).mockResolvedValueOnce([]);
  await expect(listLanguages({ fresh: true })).resolves.toEqual([]);
});
