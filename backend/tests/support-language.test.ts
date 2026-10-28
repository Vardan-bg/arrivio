import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { sql } from '../src/db';
import { config } from '../src/config';
import { auth, closeApp, createUser, getApp } from './helpers';
import { chatWithProvider, resolveAiProviders, type AiProvider } from '../src/lib/ai';
import {
  supportLanguageContext,
  verifySupportLanguageContext,
  initializeSupportLanguage,
  changeSupportLanguage,
  normalizeSupportLocale,
  detectSupportLanguage,
  localizeSupportReply,
} from '../src/lib/support-language';
vi.mock('../src/lib/ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/ai')>()),
  resolveAiProviders: vi.fn(() => []),
  chatWithProvider: vi.fn(),
}));
const provider: AiProvider = {
  id: 'test',
  label: 'Test',
  model: 'mock',
  baseUrl: 'https://example.invalid',
  apiKey: 'NOT_REAL',
};
const generated = (json: unknown) => ({
  json,
  text: '',
  provider: 'test',
  model: 'mock',
  usage: null,
});
let users: Awaited<ReturnType<typeof createUser>>[] = [];
const visitor = () => `visitor_${randomUUID()}`;
const subjects: string[] = [];
async function context(userId: string | null, appLocale = 'en', visitorId = visitor()) {
  const data = await supportLanguageContext(userId, visitorId, appLocale);
  const identity = verifySupportLanguageContext(data.token)!;
  subjects.push(identity.subject);
  return { data, identity };
}
beforeAll(async () => {
  if (!['127.0.0.1', 'localhost'].includes(new URL(config.databaseUrl).hostname))
    throw Error('local_database_required');
  users = [
    await createUser(`support-language-a-${randomUUID()}@test.invalid`),
    await createUser(`support-language-b-${randomUUID()}@test.invalid`),
  ];
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveAiProviders).mockReturnValue([]);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await sql`delete from support_language_preferences where subject_key=any(${subjects.splice(0)}::text[])`;
});
afterAll(async () => {
  for (const user of users) await sql`delete from auth.users where id=${user.id}`;
  await closeApp();
  await sql.end();
});

it('starts unset, detects the first user message rather than using the selected app language, and follows the account across conversations/devices', async () => {
  const first = await context(users[0].id, 'en');
  const [unset] =
    await sql`select locale from support_language_preferences where subject_key=${first.identity.subject}`;
  expect(unset.locale).toBeNull();
  vi.mocked(resolveAiProviders).mockReturnValue([provider]);
  vi.mocked(chatWithProvider).mockResolvedValueOnce(generated({ locale: 'es' }));
  expect(
    await initializeSupportLanguage(first.identity.subject, {
      speaker: 'user',
      text: 'Hola, necesito ayuda',
      appLocale: 'en',
    }),
  ).toBe('es');
  const second = await context(users[0].id, 'ru');
  expect(second.identity.subject).toBe(first.identity.subject);
  expect(second.data.locale).toBe('es');
  expect(
    await initializeSupportLanguage(second.identity.subject, {
      speaker: 'user',
      text: 'hello',
      appLocale: 'ru',
    }),
  ).toBe('es');
  expect(chatWithProvider).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(first.data)).not.toContain(users[0].id);
  expect(first.data.token.length).toBeLessThanOrEqual(200);
});
it('lets future bot-first messages initialize from the app selection, and never resets a saved preference', async () => {
  const first = await context(users[0].id, 'hy');
  expect(
    await initializeSupportLanguage(first.identity.subject, {
      speaker: 'bot',
      text: 'Welcome',
    }),
  ).toBe('hy');
  expect(
    await initializeSupportLanguage(first.identity.subject, {
      speaker: 'bot',
      text: 'Another promotion',
      appLocale: 'en',
    }),
  ).toBe('hy');
  expect(chatWithProvider).not.toHaveBeenCalled();
});
it('updates only the requesting user and preserves an explicit language across later chats', async () => {
  const a = await context(users[0].id),
    b = await context(users[1].id);
  await initializeSupportLanguage(a.identity.subject, {
    speaker: 'bot',
    text: 'Hi',
    appLocale: 'en',
  });
  await initializeSupportLanguage(b.identity.subject, {
    speaker: 'bot',
    text: 'Hi',
    appLocale: 'es',
  });
  await changeSupportLanguage(a.identity.subject, 'fr');
  expect((await context(users[0].id, 'en')).data.locale).toBe('fr');
  expect((await context(users[1].id, 'en')).data.locale).toBe('es');
});
it('gives anonymous visitors stable preferences without mixing different browser identities or signed-in accounts', async () => {
  const id = visitor(),
    a = await context(null, 'en', id),
    b = await context(null, 'en');
  await initializeSupportLanguage(a.identity.subject, {
    speaker: 'bot',
    text: 'Hi',
    appLocale: 'ru',
  });
  expect((await context(null, 'es', id)).data.locale).toBe('ru');
  expect(b.identity.subject).not.toBe(a.identity.subject);
  expect((await context(users[0].id, 'en', id)).identity.subject).not.toBe(a.identity.subject);
});
it('makes simultaneous first writes agree without overwriting either user preference later', async () => {
  const a = await context(users[0].id);
  const values = await Promise.all(
    ['en', 'es'].map((appLocale) =>
      initializeSupportLanguage(a.identity.subject, { speaker: 'bot', text: 'Hi', appLocale }),
    ),
  );
  expect(values[0]).toBe(values[1]);
});
it('uses only explicit switch requests, not a language mentioned as a topic', async () => {
  vi.mocked(resolveAiProviders).mockReturnValue([provider]);
  vi.mocked(chatWithProvider)
    .mockResolvedValueOnce(generated({ locale: null }))
    .mockResolvedValueOnce(
      generated({ locale: 'fr', requested: true, quote: 'Please reply in French' }),
    )
    .mockResolvedValueOnce(generated({ locale: 'en' }))
    .mockResolvedValueOnce(generated({ locale: 'es' }));
  expect(
    await detectSupportLanguage('Does the app support French?', 'es', 'switch'),
  ).toBeUndefined();
  expect(await detectSupportLanguage('Please reply in French', 'es', 'switch')).toBe('fr');
  expect(
    await detectSupportLanguage('Here is another ordinary English message', 'es', 'switch'),
  ).toBeUndefined();
  expect(
    await detectSupportLanguage('Hola, ¿qué es esta aplicación?', 'es', 'switch'),
  ).toBeUndefined();
});
it('rejects tampered and expired identity tokens and invalid locale codes', async () => {
  const a = await context(null);
  expect(verifySupportLanguageContext(a.data.token + 'x')).toBeUndefined();
  const now = Date.now();
  vi.spyOn(Date, 'now').mockReturnValue(now + 25 * 60 * 60_000);
  expect(verifySupportLanguageContext(a.data.token)).toBeUndefined();
  expect(normalizeSupportLocale('xx')).toBeUndefined();
  expect(normalizeSupportLocale('en;drop table')).toBeUndefined();
  expect(normalizeSupportLocale('pt-br')).toBe('pt-BR');
});
it('keeps credential values out of language detection', async () => {
  vi.mocked(resolveAiProviders).mockReturnValue([provider]);
  expect(await detectSupportLanguage('password=DO_NOT_SEND', 'hy', 'initial')).toBe('hy');
  expect(chatWithProvider).not.toHaveBeenCalled();
});
it('uses the full provider chain and never persists a guessed language after an outage', async () => {
  const a = await context(users[0].id, 'en');
  vi.mocked(resolveAiProviders).mockReturnValue([
    provider,
    { ...provider, id: 'second' },
    { ...provider, id: 'third' },
  ]);
  vi.mocked(chatWithProvider).mockRejectedValue(Error('unavailable'));
  expect(
    await initializeSupportLanguage(a.identity.subject, {
      speaker: 'user',
      text: 'Hola, necesito ayuda',
      appLocale: 'en',
    }),
  ).toBe('en');
  const [pending] =
    await sql`select locale from support_language_preferences where subject_key=${a.identity.subject}`;
  expect(pending.locale).toBeNull();
  expect(
    await initializeSupportLanguage(a.identity.subject, {
      speaker: 'bot',
      text: 'A future campaign',
      appLocale: 'en',
    }),
  ).toBe('en');
  const [stillPending] =
    await sql`select locale,first_speaker from support_language_preferences where subject_key=${a.identity.subject}`;
  expect(stillPending).toEqual({ locale: null, first_speaker: 'user' });
  vi.mocked(chatWithProvider)
    .mockRejectedValueOnce(Error('unavailable'))
    .mockRejectedValueOnce(Error('unavailable'))
    .mockResolvedValueOnce(generated({ locale: 'es' }));
  expect(
    await initializeSupportLanguage(a.identity.subject, {
      speaker: 'user',
      text: 'Hola, necesito ayuda',
      appLocale: 'en',
    }),
  ).toBe('es');
});
it('localizes reviewed copy while preserving links and usable navigation commands', async () => {
  vi.mocked(resolveAiProviders).mockReturnValue([provider]);
  vi.mocked(chatWithProvider).mockResolvedValueOnce(
    generated({ text: 'Abre https://example.invalid/en/owner y responde “next”.' }),
  );
  expect(
    await localizeSupportReply('Open https://example.invalid/en/owner and reply “next”.', 'es'),
  ).toBe('Abre https://example.invalid/en/owner y responde “next”.');
  vi.mocked(chatWithProvider).mockResolvedValueOnce(
    generated({ text: 'Abre https://evil.invalid y responde siguiente.' }),
  );
  expect(
    await localizeSupportReply('Open https://example.invalid/en/owner and reply “next”.', 'fr'),
  ).toContain('https://example.invalid/en/owner');
  vi.mocked(chatWithProvider).mockResolvedValueOnce(generated({ text: 'Bonjour}' }));
  expect(await localizeSupportReply('A clean fallback message.', 'fr')).toBe(
    'A clean fallback message.',
  );
});
it('authenticates account selection server-side and protects preferences from direct client access', async () => {
  const app = await getApp();
  const a = await app.inject({
    method: 'POST',
    url: '/api/support/crisp/language',
    headers: auth(users[0].token),
    payload: { visitor: visitor(), locale: 'es' },
  });
  expect(a.statusCode).toBe(200);
  expect(a.headers['cache-control']).toBe('no-store');
  subjects.push(verifySupportLanguageContext(a.json().token)!.subject);
  const attempted = await app.inject({
    method: 'POST',
    url: '/api/support/crisp/language',
    headers: auth(users[0].token),
    payload: { visitor: visitor(), locale: 'es', userId: users[1].id },
  });
  expect(attempted.statusCode).toBe(200);
  expect(verifySupportLanguageContext(attempted.json().token)!.subject).toBe(
    verifySupportLanguageContext(a.json().token)!.subject,
  );
  expect(
    (
      await app.inject({
        method: 'POST',
        url: '/api/support/crisp/language',
        headers: { authorization: 'Bearer invalid' },
        payload: { visitor: visitor(), locale: 'es' },
      })
    ).statusCode,
  ).toBe(401);
  const [permissions] =
    await sql`select has_table_privilege('anon','public.support_language_preferences','select') as a,has_table_privilege('authenticated','public.support_language_preferences','update') as b`;
  expect(permissions).toEqual({ a: false, b: false });
});
