import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { sql } from '../src/db';
import { createCrispBot, parseCrispEvent, validWebhookKey } from '../src/lib/crisp-bot';
import type { CrispClient, CrispRecord } from '../src/lib/crisp-client';
import { crispReplyText, dialogueRequest } from '../src/lib/crisp-bot-dialogue';
import { supportBotReply } from '../src/lib/support-bot';
import { getCrispBotControl, setCrispBotsEnabled } from '../src/lib/crisp-bot-settings';
import { signSupportAccountContext, SUPPORT_CONTEXT_TTL } from '../src/lib/support-account-context';
import {
  supportLanguageContext,
  initializeSupportLanguage,
  verifySupportLanguageContext,
} from '../src/lib/support-language';
import { chatWithProvider, resolveAiProviders } from '../src/lib/ai';
vi.mock('../src/lib/ai', () => ({
  resolveAiProviders: vi.fn(() => []),
  chatWithProvider: vi.fn(),
}));
const languageSubjects: string[] = [];

const websiteId = randomUUID();
let session: string;
let settings: { -readonly [K in keyof typeof config.crispBot]: (typeof config.crispBot)[K] };
let messages: CrispRecord[];
let client: CrispClient;
let answer: ReturnType<typeof vi.fn<typeof supportBotReply>>;
let bot: ReturnType<typeof createCrispBot>;
let counter = 0;
const event = (text = 'hello', name = 'message:send') => ({
  website_id: websiteId,
  event: name,
  timestamp: Date.now(),
  data: {
    session_id: session,
    website_id: websiteId,
    type: 'text',
    from: name === 'message:send' ? 'user' : 'operator',
    content: text,
    fingerprint: ++counter,
    timestamp: Date.now() + counter,
  },
});
const receive = async (text = 'hello') => {
  const item = event(text);
  messages.push(item.data);
  await bot.ingest(item);
  return item;
};
beforeAll(() => {
  if (!['127.0.0.1', 'localhost'].includes(new URL(config.databaseUrl).hostname))
    throw new Error('local_database_required');
});
beforeEach(() => {
  vi.mocked(resolveAiProviders).mockReturnValue([]);
  vi.mocked(chatWithProvider).mockReset();
  session = `session_${randomUUID()}`;
  settings = {
    mode: 'pilot',
    websiteId,
    identifier: 'fake',
    key: 'fake',
    webhookKey: 'w'.repeat(32),
    encryptionKey: 'e'.repeat(32),
    sessionAllowlist: [session],
  };
  messages = [];
  client = {
    getWebsite: vi.fn(async () => ({ website_id: websiteId })),
    getConversation: vi.fn(async () => ({ state: 'pending' })),
    getSessionData: vi.fn(async () => ({})),
    getMessages: vi.fn(async () => [...messages]),
    getMessage: vi.fn(
      async (_session, fingerprint) => messages.find((m) => m.fingerprint === fingerprint) ?? null,
    ),
    sendMessage: vi.fn(async (_session, input) => {
      messages.push({
        type: 'text',
        from: 'operator',
        automated: true,
        timestamp: Date.now(),
        content: input.content,
        fingerprint: input.fingerprint,
        properties: { 'attndio-bot': 'support-v1', 'attndio-event': input.eventKey.slice(0, 60) },
      });
    }),
  };
  answer = vi.fn<typeof supportBotReply>().mockResolvedValue({
    kind: 'greeting',
    text: 'Hello',
    engine: 'knowledge',
    sourceRevision: 'test',
  });
  bot = createCrispBot({ settings, client, answer });
});
afterEach(async () => {
  await sql`delete from support_language_preferences where subject_key=any(${languageSubjects.splice(0)}::text[])`;
  await sql`delete from crisp_bot_conversations where website_id = ${websiteId}`;
  await sql`delete from crisp_bot_settings where website_id = ${websiteId}`;
});
it('uses the saved user language, persists explicit changes and carries them to a new conversation', async () => {
  const identity = await supportLanguageContext(null, `visitor_${randomUUID()}`, 'hy', websiteId);
  const subject = verifySupportLanguageContext(identity.token, websiteId)!.subject;
  languageSubjects.push(subject);
  await initializeSupportLanguage(subject, { speaker: 'bot', text: 'Welcome', appLocale: 'es' });
  vi.mocked(client.getSessionData).mockResolvedValue({ 'attndio-language': identity.token });
  vi.mocked(resolveAiProviders).mockReturnValue([
    {
      id: 'test',
      label: 'Test',
      model: 'mock',
      baseUrl: 'https://example.invalid',
      apiKey: 'NOT_REAL',
    },
  ]);
  const result = (json: unknown) => ({
    json,
    text: '',
    provider: 'test',
    model: 'mock',
    usage: null,
  });
  vi.mocked(chatWithProvider).mockResolvedValueOnce(result({ text: '¡Hola!' }));
  await receive('hello');
  await bot.processNext();
  expect(answer.mock.calls[0][0].context.locale).toBe('es');
  expect(vi.mocked(client.sendMessage).mock.calls[0][1].content).toBe('¡Hola!');
  expect(JSON.stringify(answer.mock.calls[0][0])).not.toContain(subject);
  vi.mocked(chatWithProvider)
    .mockResolvedValueOnce(
      result({ locale: 'fr', requested: true, quote: 'Please reply in French' }),
    )
    .mockResolvedValueOnce(result({ text: 'Je parlerai français dans nos conversations.' }));
  await receive('Please reply in French');
  await bot.processNext();
  const [saved] =
    await sql`select locale from support_language_preferences where subject_key=${subject}`;
  expect(saved.locale).toBe('fr');
  session = `session_${randomUUID()}`;
  settings.sessionAllowlist = [session];
  messages = [];
  bot = createCrispBot({ settings, client, answer });
  vi.mocked(chatWithProvider).mockResolvedValueOnce(result({ text: 'Bonjour' }));
  await receive('hello');
  await bot.processNext();
  expect(answer.mock.calls.at(-1)![0].context.locale).toBe('fr');
  expect(vi.mocked(client.sendMessage).mock.calls.at(-1)![1].content).toBe('Bonjour');
});
afterAll(async () => {
  await sql.end();
});

it('rejects malformed/cross-workspace hooks and authenticates the URL secret', () => {
  expect(parseCrispEvent(event(), websiteId)).not.toBeNull();
  expect(parseCrispEvent(event(), 'other')).toBeNull();
  expect(parseCrispEvent({ ...event(), data: { session_id: '../other' } }, websiteId)).toBeNull();
  expect(validWebhookKey(settings.webhookKey, settings.webhookKey)).toBe(true);
  expect(validWebhookKey(['wrong'], settings.webhookKey)).toBe(false);
  expect(validWebhookKey('wrong', settings.webhookKey)).toBe(false);
  expect(validWebhookKey('', '')).toBe(false);
});
it('passes verified account roles and subscriptions to the answer without persisting the snapshot', async () => {
  const now = Date.now();
  const context = {
    roles: ['user', 'owner'] as ('user' | 'owner')[],
    subscriptions: {
      owner: { planId: 'owner_pro', status: 'active' as const, expiresAt: null },
      consumer: { planId: 'consumer_free', status: 'free' as const, expiresAt: null },
    },
    verifiedAt: now,
    validUntil: now + SUPPORT_CONTEXT_TTL,
  };
  vi.mocked(client.getSessionData).mockResolvedValue({
    'attndio-context': signSupportAccountContext(
      context,
      websiteId,
      session,
      settings.encryptionKey,
    ),
  });
  await receive();
  await bot.processNext();
  expect(answer.mock.calls[0][0].context.account).toEqual(context);
  const [saved] =
    await sql`select context from crisp_bot_conversations where website_id = ${websiteId} and session_id = ${session}`;
  expect(saved.context).not.toHaveProperty('account');
  vi.mocked(client.getSessionData).mockResolvedValue({ roles: ['admin'], plan: 'pro' });
  await receive('what now?');
  await bot.processNext();
  expect(answer.mock.calls.at(-1)![0].context.account).toBeUndefined();
});
it('denies client roles direct access to the durable control and message tables', async () => {
  const [permissions] = await sql`select
    has_table_privilege('anon', 'public.crisp_bot_conversations', 'select') as anon_controls,
    has_table_privilege('authenticated', 'public.crisp_bot_conversations', 'update') as user_controls,
    has_table_privilege('anon', 'public.crisp_bot_events', 'select') as anon_messages,
    has_table_privilege('authenticated', 'public.crisp_bot_events', 'select') as user_messages`;
  expect(Object.values(permissions).every((value) => value === false)).toBe(true);
});
it('locks global controls away from direct client access', async () => {
  const [permissions] = await sql`select
    has_table_privilege('anon', 'public.crisp_bot_settings', 'select') as anon_controls,
    has_table_privilege('authenticated', 'public.crisp_bot_settings', 'update') as user_controls`;
  expect(Object.values(permissions)).toEqual([false, false]);
});
it('pauses every chat, drops old questions and persists the setting across worker recreation', async () => {
  settings.mode = 'live';
  settings.sessionAllowlist = [];
  await receive('old pending question');
  await setCrispBotsEnabled(websiteId, false);
  bot = createCrispBot({ settings, client, answer });
  expect((await getCrispBotControl(websiteId)).enabled).toBe(false);
  expect(await bot.processNext()).toBe(false);
  await receive('question during pause');
  session = `session_${randomUUID()}`;
  messages = [];
  await receive('hi from a second chat');
  expect(await bot.processNext()).toBe(false);
  expect(answer).not.toHaveBeenCalled();
  expect(client.sendMessage).not.toHaveBeenCalled();
  const old =
    await sql`select status, payload, response from crisp_bot_events where website_id = ${websiteId}`;
  expect(old.every((row) => row.status !== 'pending' && !row.payload && !row.response)).toBe(true);
  await setCrispBotsEnabled(websiteId, true);
  expect(await bot.processNext()).toBe(false);
  await receive('fresh question after resume');
  await bot.processNext();
  expect(client.sendMessage).toHaveBeenCalledTimes(1);
});
it('does not revive human-handoff or stopped conversations when global replies resume', async () => {
  await setCrispBotsEnabled(websiteId, false);
  await receive('human please');
  await setCrispBotsEnabled(websiteId, true);
  await receive('hi');
  expect(await bot.processNext()).toBe(false);
  const [conversation] =
    await sql`select disabled, reason from crisp_bot_conversations where website_id = ${websiteId}`;
  expect(conversation).toMatchObject({ disabled: true, reason: 'human_requested' });
});
it('rejects a generated reply even when a global pause was quickly turned back on', async () => {
  await receive();
  answer.mockImplementationOnce(async () => {
    await setCrispBotsEnabled(websiteId, false);
    await setCrispBotsEnabled(websiteId, true);
    return { kind: 'greeting', text: 'late', engine: 'knowledge', sourceRevision: 'test' };
  });
  await bot.processNext();
  expect(client.sendMessage).not.toHaveBeenCalled();
  const [conversation] =
    await sql`select disabled from crisp_bot_conversations where website_id = ${websiteId}`;
  expect(conversation.disabled).toBe(false);
});
it('confirms a global pause only after an already-started send settles', async () => {
  await receive();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const originalSend = vi.mocked(client.sendMessage).getMockImplementation()!;
  vi.mocked(client.sendMessage).mockImplementation(async (...args) => {
    await gate;
    return originalSend(...args);
  });
  const processing = bot.processNext();
  await vi.waitFor(() => expect(client.sendMessage).toHaveBeenCalledTimes(1));
  let acknowledged = false;
  const pause = setCrispBotsEnabled(websiteId, false).then(() => {
    acknowledged = true;
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(acknowledged).toBe(false);
  release();
  await Promise.all([processing, pause]);
  expect(acknowledged).toBe(true);
  const [event] = await sql`select status from crisp_bot_events where website_id = ${websiteId}`;
  expect(event.status).toBe('sent');
  expect((await getCrispBotControl(websiteId)).enabled).toBe(false);
});
it('does not change a different workspace or widen the pilot allowlist', async () => {
  const other = randomUUID();
  try {
    await setCrispBotsEnabled(websiteId, false);
    expect((await getCrispBotControl(other)).enabled).toBe(true);
    await setCrispBotsEnabled(websiteId, true);
    session = `session_${randomUUID()}`;
    expect(await bot.ingest(event())).toBe('ignored');
  } finally {
    await sql`delete from crisp_bot_settings where website_id = ${other}`;
  }
});
it('is off by default and ignores every session outside the pilot allowlist', async () => {
  settings.mode = 'off';
  expect(await bot.ingest(event())).toBe('ignored');
  settings.mode = 'pilot';
  settings.sessionAllowlist = [];
  expect(await bot.ingest(event())).toBe('ignored');
  expect(await bot.processNext()).toBe(false);
  expect(client.sendMessage).not.toHaveBeenCalled();
});
it('durably deduplicates hooks and encrypts text before acknowledgement', async () => {
  const input = await receive('unique private visitor sentence');
  expect(await bot.ingest(input)).toBe('duplicate');
  const rows = await sql`select * from crisp_bot_events where website_id = ${websiteId}`;
  expect(rows).toHaveLength(1);
  expect(JSON.stringify(rows)).not.toContain('unique private visitor sentence');
  expect(rows[0].payload).toBeTruthy();
});
it('answers new live visitor conversations without device or session enrollment', async () => {
  settings.mode = 'live';
  settings.sessionAllowlist = [];
  await receive('hi');
  expect(await bot.processNext()).toBe(true);
  expect(client.sendMessage).toHaveBeenCalledTimes(1);
  const firstSession = session;
  session = `session_${randomUUID()}`;
  messages = [];
  await receive('hi');
  expect(await bot.processNext()).toBe(true);
  expect(client.sendMessage).toHaveBeenCalledTimes(2);
  expect(vi.mocked(client.sendMessage).mock.calls.map(([id]) => id)).toEqual([
    firstSession,
    session,
  ]);
});
it('still enforces workspace boundaries and explicit human/stop controls in live mode', async () => {
  settings.mode = 'live';
  settings.sessionAllowlist = [];
  await receive('I want to talk to a human');
  await receive('hi');
  expect(await bot.processNext()).toBe(true);
  expect(client.sendMessage).toHaveBeenCalledTimes(1);
  expect(vi.mocked(client.sendMessage).mock.calls[0][1].content).toContain('assistant is paused');
  session = `session_${randomUUID()}`;
  messages = [];
  await receive('stop');
  await receive('hi');
  expect(await bot.processNext()).toBe(true);
  expect(client.sendMessage).toHaveBeenCalledTimes(2);
  expect(parseCrispEvent(event('hi'), 'different-workspace')).toBeNull();
});
it('sends a verified automated reply once and ignores its own echoed webhook', async () => {
  await receive();
  expect(await bot.processNext()).toBe(true);
  expect(client.sendMessage).toHaveBeenCalledTimes(1);
  const own = messages.find((m) => m.from === 'operator')!;
  await bot.ingest({
    website_id: websiteId,
    event: 'message:received',
    timestamp: Date.now(),
    data: { ...own, session_id: session },
  });
  expect(await bot.processNext()).toBe(false);
  const [conversation] =
    await sql`select disabled from crisp_bot_conversations where website_id = ${websiteId}`;
  const [job] =
    await sql`select status, payload from crisp_bot_events where website_id = ${websiteId} and fingerprint is not null`;
  expect(conversation.disabled).toBe(false);
  expect(job).toMatchObject({ status: 'sent', payload: null });
});
it.each(['stop', 'human', 'I want to talk to a human'])(
  'persists a visitor pause across worker recreation: %s',
  async (text) => {
    await receive(text);
    bot = createCrispBot({ settings, client, answer });
    await receive('hello again');
    expect(await bot.processNext()).toBe(true);
    expect(answer).not.toHaveBeenCalled();
    expect(client.sendMessage).toHaveBeenCalledTimes(1);
    expect(await bot.processNext()).toBe(false);
    await receive('please help');
    expect(await bot.processNext()).toBe(false);
  },
);
it('catches a human reply missed by website hooks using authoritative message history', async () => {
  await receive();
  messages.push(event('I will help', 'message:received').data);
  await bot.processNext();
  expect(answer).not.toHaveBeenCalled();
  expect(client.sendMessage).not.toHaveBeenCalled();
});
it('refuses an unverified or edited visitor payload', async () => {
  const input = await receive('real text');
  input.data.content = 'modified after inbox save';
  await bot.processNext();
  expect(answer).not.toHaveBeenCalled();
});
it('suppresses a generated answer when human takeover arrives during generation', async () => {
  await receive();
  answer.mockImplementationOnce(async () => {
    const human = event('I will help', 'message:received');
    messages.push(human.data);
    await bot.ingest(human);
    return { kind: 'greeting', text: 'late', engine: 'knowledge', sourceRevision: 'test' };
  });
  await bot.processNext();
  expect(client.sendMessage).not.toHaveBeenCalled();
});
it('suppresses an old answer when a newer visitor message arrives during generation', async () => {
  await receive();
  answer.mockImplementationOnce(async () => {
    await receive('new question');
    return { kind: 'greeting', text: 'late', engine: 'knowledge', sourceRevision: 'test' };
  });
  await bot.processNext();
  expect(client.sendMessage).not.toHaveBeenCalled();
  await bot.processNext();
  expect(client.sendMessage).toHaveBeenCalledTimes(1);
});
it('never retries an ambiguous send even after restart and duplicate delivery', async () => {
  const input = await receive();
  vi.mocked(client.sendMessage).mockRejectedValueOnce(new Error('unsafe remote body'));
  await bot.processNext();
  bot = createCrispBot({ settings, client, answer });
  await bot.ingest(input);
  await bot.processNext();
  expect(client.sendMessage).toHaveBeenCalledTimes(1);
  const [row] =
    await sql`select disabled, reason from crisp_bot_conversations where website_id = ${websiteId}`;
  expect(row).toMatchObject({ disabled: true, reason: 'delivery_uncertain' });
});
it('pauses interrupted claims and drops expired or superseded input', async () => {
  await receive();
  await sql`update crisp_bot_events set status = 'sending', claimed_at = now() - interval '3 minutes' where website_id = ${websiteId}`;
  await bot.maintain();
  expect(await bot.processNext()).toBe(false);
  const [row] =
    await sql`select status, payload from crisp_bot_events where website_id = ${websiteId}`;
  expect(row).toMatchObject({ status: 'uncertain', payload: null });
});
it('leaves already-clean old events untouched during maintenance', async () => {
  // The event FK requires the conversation row; ingest one fresh message first.
  await receive('seed conversation');
  const eventKey = `old-${randomUUID()}`;
  await sql`insert into crisp_bot_events
    (event_key, website_id, session_id, revision, status, payload, response, fingerprint, created_at)
    values (${eventKey}, ${websiteId}, ${session}, 0, 'done', null, null, 1,
      now() - interval '8 days')`;
  const [before] = await sql<{ xmin: string }[]>`
    select xmin from crisp_bot_events where event_key = ${eventKey}`;
  await bot.maintain();
  const [after] = await sql<{ xmin: string }[]>`
    select xmin from crisp_bot_events where event_key = ${eventKey}`;
  // The 7-day cleanup must not rewrite rows that are already empty.
  expect(after.xmin).toBe(before.xmin);
});
it('requires explicit authorized resume and never revives an old pending question', async () => {
  await receive('stop');
  await receive('old question');
  expect(await bot.setEnabled(session, true)).toBe(true);
  expect(await bot.processNext()).toBe(false);
  await receive('fresh question');
  await bot.processNext();
  expect(client.sendMessage).toHaveBeenCalledTimes(1);
});
it.each([
  ['operator reply', 'message:received', 'I will help'],
  ['visitor stop', 'message:send', 'stop'],
  ['human request', 'message:send', 'human'],
  ['resolved state', 'session:set_state', 'resolved'],
])('ignores a delayed pre-resume %s', async (_label, name, content) => {
  await receive('earlier question');
  const old = event(content, name);
  old.timestamp = Date.now() - 10_000;
  old.data.timestamp = old.timestamp;
  messages.push(old.data);
  expect(await bot.setEnabled(session, false)).toBe(true);
  expect(await bot.setEnabled(session, true)).toBe(true);
  await bot.ingest({ ...old, data: { ...old.data, state: 'resolved' } });
  const [conversation] =
    await sql`select disabled, reason from crisp_bot_conversations where website_id=${websiteId} and session_id=${session}`;
  expect(conversation).toMatchObject({ disabled: false, reason: null });
  await receive('fresh question');
  await bot.processNext();
  expect(client.sendMessage).toHaveBeenCalledTimes(1);
});
it('purges a delayed removal even when the conversation was resumed later', async () => {
  await receive('private earlier question');
  await bot.setEnabled(session, false);
  await bot.setEnabled(session, true);
  const old = event('', 'session:removed');
  old.timestamp = Date.now() - 10_000;
  await bot.ingest(old);
  const [conversation] =
    await sql`select disabled, reason from crisp_bot_conversations where website_id=${websiteId} and session_id=${session}`;
  const jobs =
    await sql`select payload, response from crisp_bot_events where website_id=${websiteId}`;
  expect(conversation).toMatchObject({ disabled: true, reason: 'removed' });
  expect(jobs.every((job) => !job.payload && !job.response)).toBe(true);
});
it('checks assignment again immediately before preparing a reply', async () => {
  await receive();
  vi.mocked(client.getConversation)
    .mockResolvedValueOnce({ state: 'pending' })
    .mockResolvedValueOnce({ state: 'pending', assigned: { user_id: 'human' } });
  await bot.processNext();
  expect(client.sendMessage).not.toHaveBeenCalled();
});
it('serializes two workers claiming the same conversation', async () => {
  await receive();
  const other = createCrispBot({ settings, client, answer });
  await Promise.all([bot.processNext(), other.processNext()]);
  expect(answer).toHaveBeenCalledTimes(1);
  expect(client.sendMessage).toHaveBeenCalledTimes(1);
});
it('rechecks local ownership even when remote history has not caught up', async () => {
  await receive();
  answer.mockImplementationOnce(async () => {
    // Simulate a takeover hook arriving ahead of the messages REST cache.
    await bot.ingest(event('I will help', 'message:received'));
    return { kind: 'greeting', text: 'late', engine: 'knowledge', sourceRevision: 'test' };
  });
  await bot.processNext();
  expect(client.sendMessage).not.toHaveBeenCalled();
});
it('allows an administrator to pause a conversation during generation', async () => {
  await receive();
  answer.mockImplementationOnce(async () => {
    expect(await bot.setEnabled(session, false)).toBe(true);
    expect(await bot.setEnabled(session, true)).toBe(false);
    return { kind: 'greeting', text: 'late', engine: 'knowledge', sourceRevision: 'test' };
  });
  await bot.processNext();
  expect(client.sendMessage).not.toHaveBeenCalled();
});
it.each(['pause', 'new message'])(
  'discards prepared reply/progress when a %s wins before dispatch',
  async (interruption) => {
    await receive();
    const originalBegin = sql.begin.bind(sql);
    let paused = false;
    const begin = vi.spyOn(sql, 'begin').mockImplementation((async (...args: unknown[]) => {
      const result = await Reflect.apply(originalBegin, sql, args);
      const [job] = await sql`select status from crisp_bot_events where website_id=${websiteId}`;
      if (!paused && result === true && job?.status === 'sending') {
        paused = true;
        if (interruption === 'pause') expect(await bot.setEnabled(session, false)).toBe(true);
        else await receive('new question');
      }
      return result;
    }) as typeof sql.begin);
    try {
      await bot.processNext();
      expect(paused).toBe(true);
      expect(client.sendMessage).not.toHaveBeenCalled();
      const [conversation] = await sql`select context from crisp_bot_conversations
      where website_id=${websiteId} and session_id=${session}`;
      expect(conversation.context).not.toHaveProperty('lastAnsweredFingerprint');
    } finally {
      begin.mockRestore();
    }
  },
);
it('acknowledges a conversation pause only after an already-started send settles', async () => {
  await receive();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const originalSend = vi.mocked(client.sendMessage).getMockImplementation()!;
  vi.mocked(client.sendMessage).mockImplementation(async (...args) => {
    await gate;
    return originalSend(...args);
  });
  const processing = bot.processNext();
  await vi.waitFor(() => expect(client.sendMessage).toHaveBeenCalledTimes(1));
  let acknowledged = false;
  let pause = Promise.resolve();
  try {
    await expect(
      sql.begin(async (tx) => {
        await tx`select 1 from crisp_bot_conversations
        where website_id=${websiteId} and session_id=${session} for update nowait`;
      }),
    ).rejects.toMatchObject({ code: '55P03' });
    pause = bot.setEnabled(session, false).then(() => {
      acknowledged = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(acknowledged).toBe(false);
  } finally {
    release();
    await Promise.all([processing, pause]);
  }
  const [job] = await sql`select status from crisp_bot_events where website_id=${websiteId}`;
  expect(job.status).toBe('sent');
  expect(acknowledged).toBe(true);
});
it('does not interrupt an aged claim while its send is still settling', async () => {
  await receive();
  answer.mockImplementationOnce(async () => {
    await sql`update crisp_bot_events set claimed_at=now()-interval '3 minutes'
      where website_id=${websiteId} and session_id=${session}`;
    return { kind: 'greeting', text: 'Hello', engine: 'knowledge', sourceRevision: 'test' };
  });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const originalSend = vi.mocked(client.sendMessage).getMockImplementation()!;
  vi.mocked(client.sendMessage).mockImplementation(async (...args) => {
    await gate;
    return originalSend(...args);
  });
  const processing = bot.processNext();
  await vi.waitFor(() => expect(client.sendMessage).toHaveBeenCalledTimes(1));
  try {
    await bot.maintain();
    const [job] = await sql`select status from crisp_bot_events where website_id=${websiteId}`;
    const [conversation] = await sql`select disabled from crisp_bot_conversations
      where website_id=${websiteId} and session_id=${session}`;
    expect(job.status).toBe('sending');
    expect(conversation.disabled).toBe(false);
  } finally {
    release();
    await processing;
  }
});
it('keeps reviewed walkthrough progress in the database across worker recreation', async () => {
  answer.mockImplementation((request) =>
    supportBotReply({ ...request, guideId: request.guideId ?? 'publish-attendance-page' }),
  );
  await receive('walk me through it');
  await bot.processNext();
  await receive('3');
  await bot.processNext();
  await receive("I'm an owner using attendance on Android");
  await bot.processNext();
  const [started] =
    await sql`select context from crisp_bot_conversations where website_id = ${websiteId}`;
  expect(started.context).toMatchObject({
    role: 'owner',
    mode: 'attendance',
    platform: 'android',
    walkthrough: { step: 0 },
  });
  bot = createCrispBot({ settings, client, answer });
  await receive('next');
  await bot.processNext();
  const [advanced] =
    await sql`select context from crisp_bot_conversations where website_id = ${websiteId}`;
  expect(advanced.context.walkthrough.step).toBe(1);
  expect(vi.mocked(client.sendMessage).mock.calls.at(-1)?.[1].content).toContain('Step 2 of');
  await receive('stop');
  await receive('continue');
  expect(await bot.processNext()).toBe(true);
  expect(vi.mocked(client.sendMessage)).toHaveBeenCalledTimes(5);
  expect(await bot.processNext()).toBe(false);
});

it('continues helping after a negated request for a human', async () => {
  await receive("I don't want a human, just explain what this app does");
  await bot.processNext();
  expect(answer).toHaveBeenCalledOnce();
  const [row] =
    await sql`select disabled from crisp_bot_conversations where website_id=${websiteId}`;
  expect(row.disabled).toBe(false);
});
it('answers a same-timestamp burst once with its earlier message fragments as transient context', async () => {
  const timestamp = Date.now();
  for (const text of [
    'I want to book an appointment',
    'for my mother',
    "she doesn't have an account",
  ]) {
    const item = event(text);
    item.data.timestamp = timestamp;
    messages.push(item.data);
    await bot.ingest(item);
  }
  await bot.processNext();
  await bot.maintain();
  expect(await bot.processNext()).toBe(false);
  expect(client.sendMessage).toHaveBeenCalledOnce();
  const request = answer.mock.calls[0][0];
  expect(request.message).toBe(
    "I want to book an appointment\nfor my mother\nshe doesn't have an account",
  );
  expect(request.history?.map((item) => item.content)).toEqual([
    'I want to book an appointment',
    'for my mother',
  ]);
  const [saved] =
    await sql`select context from crisp_bot_conversations where website_id=${websiteId}`;
  expect(JSON.stringify(saved.context)).not.toMatch(/mother|appointment|history/);
});
it('keeps credential values out of subsequent model history', async () => {
  await receive('my password is NEVER_SEND_THIS');
  await bot.processNext();
  await receive('how does attendance work?');
  await bot.processNext();
  expect(JSON.stringify(answer.mock.calls.at(-1)![0].history)).not.toContain('NEVER_SEND_THIS');
});
it('explains unsupported attachments without disabling later text help', async () => {
  const base = event();
  const input = {
    ...base,
    data: {
      ...base.data,
      type: 'file',
      content: { name: 'test.png', url: 'https://example.invalid/test.png' },
    },
  };
  messages.push({
    ...input.data,
    content: { url: 'https://example.invalid/test.png', name: 'test.png' },
  });
  await bot.ingest(input);
  await bot.processNext();
  expect(vi.mocked(client.sendMessage).mock.calls[0][1].content).toContain(
    'describe the screenshot',
  );
  expect(answer).not.toHaveBeenCalled();
  await receive('help with booking');
  await bot.processNext();
  expect(answer).toHaveBeenCalledOnce();
  const [saved] =
    await sql`select disabled from crisp_bot_conversations where website_id=${websiteId}`;
  expect(saved.disabled).toBe(false);
});
it('announces a temporary reply cooldown and automatically accepts new questions after it expires', async () => {
  await receive('help');
  await sql`insert into crisp_bot_events(event_key,website_id,session_id,revision,status,created_at)
    select md5(random()::text),${websiteId},${session},0,'sent',now()-interval '10 minutes' from generate_series(1,20)`;
  await bot.processNext();
  expect(vi.mocked(client.sendMessage).mock.calls[0][1].content).toContain('reply limit');
  const [saved] =
    await sql`select disabled from crisp_bot_conversations where website_id=${websiteId}`;
  expect(saved.disabled).toBe(false);
  await receive('another question');
  await bot.processNext();
  expect(client.sendMessage).toHaveBeenCalledTimes(1);
  expect(answer).not.toHaveBeenCalled();
  await sql`update crisp_bot_events set created_at=now()-interval '2 hours' where website_id=${websiteId}`;
  await receive('a new question after cooldown');
  await bot.processNext();
  expect(client.sendMessage).toHaveBeenCalledTimes(2);
});
it('clears encrypted content and hints after a conversation is removed', async () => {
  await receive();
  await bot.processNext();
  await bot.ingest({
    website_id: websiteId,
    event: 'session:removed',
    timestamp: Date.now(),
    data: { session_id: session },
  });
  const rows =
    await sql`select payload, response from crisp_bot_events where website_id = ${websiteId}`;
  expect(rows.every((row) => row.payload === null && row.response === null)).toBe(true);
  const [conversation] =
    await sql`select disabled, reason, context from crisp_bot_conversations where website_id = ${websiteId}`;
  expect(conversation).toMatchObject({
    disabled: true,
    reason: 'removed',
    context: { locale: 'en' },
  });
});
it('uses conversation role/type hints and numbered guide choices without inventing identity', () => {
  const state = { context: { locale: 'en' }, pendingGuide: 'guide', choices: ['one', 'two'] };
  expect(dialogueRequest('owner', state)).toMatchObject({
    context: { role: 'owner' },
    guideId: 'guide',
  });
  expect(dialogueRequest('attendance', state)).toMatchObject({
    context: { mode: 'attendance' },
    guideId: 'guide',
  });
  expect(dialogueRequest('2', state).guideId).toBe('two');
  const result = {
    kind: 'clarify' as const,
    text: 'preview text',
    engine: 'knowledge' as const,
    sourceRevision: 'test',
    missingContext: ['role' as const],
  };
  expect(crispReplyText(result, 'https://attnd.io')).toContain('Reply');
  expect(crispReplyText(result, 'https://attnd.io')).not.toMatch(/preview|above|below/);
});
