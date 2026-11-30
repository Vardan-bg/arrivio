import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chatWithProvider, resolveAiProviders, type AiProvider } from '../src/lib/ai';
import { supportBotInfo, supportBotReply } from '../src/lib/support-bot';
vi.mock('../src/lib/ai', () => ({
  resolveAiProviders: vi.fn(() => []),
  chatWithProvider: vi.fn(),
}));

const context = { role: 'owner' as const, mode: 'attendance' as const, locale: 'en' };
const provider: AiProvider = {
  id: 'test',
  label: 'Test',
  model: 'mock',
  baseUrl: 'https://example.invalid',
  apiKey: 'NEVER_REAL',
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveAiProviders).mockReturnValue([]);
});
afterEach(() => vi.restoreAllMocks());

it('works without an AI provider through explicit reviewed topics', async () => {
  expect(supportBotInfo()).toMatchObject({ aiAvailable: false, answerLocale: 'en' });
  const result = await supportBotReply({
    message: 'Show the page guide',
    guideId: 'publish-attendance-page',
    context,
  });
  expect(result.kind).toBe('guide');
  expect(result.guide?.cautions.join(' ')).toContain('Saving a draft does not publish');
  expect(result.guide?.steps.every((step) => !step.href?.includes('[id]'))).toBe(true);
  expect(chatWithProvider).not.toHaveBeenCalled();
});
it('never sends admin-only knowledge to a non-admin support context', async () => {
  const answer = {
    json: { kind: 'answer', text: 'Use the app settings.', sourceIds: ['app-overview'] },
    text: 'Use the app settings.',
    provider: 'test',
    model: 'mock',
    usage: null,
  };
  const verified = {
    json: { supported: true },
    text: '',
    provider: 'test',
    model: 'mock',
    usage: null,
  };
  vi.mocked(resolveAiProviders).mockReturnValue([provider]);
  const call = vi.mocked(chatWithProvider).mockResolvedValueOnce(answer).mockResolvedValueOnce(verified);
  await supportBotReply({
    message: 'Tell me how the platform dashboard handles AI keys',
    context: { locale: 'en' },
  });
  const input = JSON.parse(call.mock.calls[0][1].messages[1].content);
  expect(input.explanations.some((item: { id: string }) => item.id === 'platform-administration')).toBe(
    false,
  );
  expect(input.guides.some((item: { id: string }) => item.id === 'platform-administration')).toBe(
    false,
  );

  vi.clearAllMocks();
  vi.mocked(resolveAiProviders).mockReturnValue([provider]);
  const adminCall = vi
    .mocked(chatWithProvider)
    .mockResolvedValueOnce(answer)
    .mockResolvedValueOnce(verified);
  await supportBotReply({
    message: 'Tell me how the platform dashboard handles AI keys',
    context: { role: 'admin', locale: 'en' },
  });
  const adminInput = JSON.parse(adminCall.mock.calls[0][1].messages[1].content);
  expect(
    adminInput.explanations.some(
      (item: { id: string }) => item.id === 'platform-administration',
    ),
  ).toBe(true);
});

it.each([
  'how to schedule a ticket in a queue',
  'How do I book an appointment?',
  'reserve a place in a queue',
  'Can you explain how to book an appointment?',
])(
  'answers a normal customer booking question without a provider or role interrogation: %s',
  async (message) => {
    const result = await supportBotReply({ message, context: { locale: 'en' } });
    expect(result).toMatchObject({ kind: 'guide', guide: { id: 'book-a-ticket' } });
    expect(result.guide?.steps.map((step) => step.text).join(' ')).toMatch(/date.*time.*confirm/i);
    expect(chatWithProvider).not.toHaveBeenCalled();
  },
);
it('does not confuse organizer setup, rescheduling or client booking with self-booking', async () => {
  for (const message of [
    'create a queue to schedule tickets',
    'reschedule my appointment',
    'book a ticket for my client',
  ]) {
    expect((await supportBotReply({ message, context })).guide?.id).not.toBe('book-a-ticket');
  }
  expect(
    (await supportBotReply({ message: 'schedule a ticket in a queue', context })).guide?.id,
  ).toBe('book-a-ticket');
});

it('asks for missing context and refuses incompatible mode or role', async () => {
  const request = { message: 'Publish a page', guideId: 'publish-attendance-page', context };
  expect(
    await supportBotReply({ ...request, context: { role: 'owner', locale: 'en' } }),
  ).toMatchObject({
    kind: 'clarify',
    missingContext: ['mode'],
    topics: [{ id: 'publish-attendance-page' }],
  });
  expect(
    await supportBotReply({ ...request, context: { ...context, mode: 'booking' } }),
  ).toMatchObject({ kind: 'no_answer' });
  expect(
    await supportBotReply({ ...request, context: { ...context, role: 'user' } }),
  ).toMatchObject({ kind: 'no_answer' });
});
it('keeps navigation in the actual app locale when the saved chat language differs', async () => {
  const result = await supportBotReply({
    message: 'Show instructions',
    guideId: 'create-booking-or-event',
    context: { role: 'owner', locale: 'fr', appLocale: 'en' },
  });
  expect(result.guide?.steps[0].href).toBe('/en/owner');
});
it('uses a verified available role without asking the signed-in owner to repeat it', async () => {
  const now = Date.now();
  const result = await supportBotReply({
    message: 'publish my attendance page',
    guideId: 'publish-attendance-page',
    context: {
      locale: 'en',
      mode: 'attendance',
      account: {
        roles: ['user', 'owner'],
        verifiedAt: now,
        validUntil: now + 300000,
        subscriptions: {
          owner: { planId: 'owner_free', status: 'free', expiresAt: null },
          consumer: { planId: 'consumer_free', status: 'free', expiresAt: null },
        },
      },
    },
  });
  expect(result).toMatchObject({ kind: 'guide', guide: { id: 'publish-attendance-page' } });
});

it.each([
  'I want a human',
  'talk to a person',
  'human please',
  'Quiero hablar con una persona',
  'Necesito hablar con un agente, por favor',
  'Je veux parler à un humain',
  'Je voudrais parler avec une personne',
  'Хочу поговорить с человеком',
  'Соедините меня с оператором, пожалуйста',
  'Ուզում եմ խոսել մարդու հետ',
  'Կապիր ինձ օպերատորի հետ',
])('honors %s without making a false transfer claim', async (message) => {
  const answer = await supportBotReply({ message, context });
  expect(answer.kind).toBe('handoff');
  expect(answer.text).toContain('assistant is paused');
  expect(chatWithProvider).not.toHaveBeenCalled();
});

it('distinguishes identity, operator configuration and reminder requests from human takeover', async () => {
  expect((await supportBotReply({ message: 'Are you a real human?', context })).kind).toBe(
    'greeting',
  );
  expect((await supportBotReply({ message: 'How do I add an operator?', context })).kind).not.toBe(
    'handoff',
  );
  expect((await supportBotReply({ message: 'How do I stop reminders?', context })).kind).not.toBe(
    'stopped',
  );
  expect((await supportBotReply({ message: 'stop', context })).kind).toBe('stopped');
});

it.each([
  'No quiero hablar con una persona',
  '¿Cómo añado un operador?',
  'Alguien dijo "Quiero hablar con una persona"',
  'Someone said «I want a human»',
  'Someone said ‘I want a human’',
  'Someone said `I want a human`',
  'Je ne veux pas parler à un humain',
  'Comment ajouter un opérateur ?',
  'Кто-то сказал "хочу поговорить с человеком"',
  'Не хочу говорить с оператором',
  'Չեմ ուզում խոսել մարդու հետ',
])(
  'does not turn a localized question, quotation or refusal into takeover: %s',
  async (message) => {
    expect((await supportBotReply({ message, context })).kind).not.toBe('handoff');
  },
);

it.each([
  'My password is SECRET',
  'Please refund my payment',
  'token=RECOVERY',
  'My API key: DO_NOT_SEND_TO_MODEL',
  'api_key=DO_NOT_SEND_TO_MODEL',
  '{"password":"DO_NOT_SEND_TO_MODEL"}',
  '{"api_key":"DO_NOT_SEND_TO_MODEL"}',
  'https://example.invalid/auth?token_hash=DO_NOT_SEND_TO_MODEL&type=recovery',
  'https://example.invalid/auth#access_token=DO_NOT_SEND_TO_MODEL',
])('keeps unsupported sensitive requests out of model calls: %s', async (message) => {
  vi.mocked(resolveAiProviders).mockReturnValue([provider]);
  expect((await supportBotReply({ message, context })).kind).toBe('no_answer');
  expect(chatWithProvider).not.toHaveBeenCalled();
});

it('uses AI only to select a valid guide and discards any generated answer or URL', async () => {
  vi.mocked(resolveAiProviders).mockReturnValue([provider]);
  vi.mocked(chatWithProvider).mockResolvedValue({
    json: {
      kind: 'guide',
      guideId: 'publish-attendance-page',
      answer: 'Invented policy',
      url: 'https://evil.invalid',
    },
    text: '',
    provider: 'test',
    model: 'mock',
    usage: null,
  });
  const result = await supportBotReply({ message: 'How do I publish my event page?', context });
  expect(result).toMatchObject({
    kind: 'guide',
    engine: 'ai',
    guide: { id: 'publish-attendance-page' },
  });
  expect(JSON.stringify(result)).not.toMatch(/Invented policy|evil.invalid/);
  expect(vi.mocked(chatWithProvider).mock.calls[0][1]).toMatchObject({
    maxTokens: 512,
    timeoutMs: expect.any(Number),
  });
});

it.each(['what is this app about?', 'What is attnd.io?', 'What does this app do?'])(
  'explains the product without role questions even with no provider: %s',
  async (message) => {
    const result = await supportBotReply({ message, context: { locale: 'en' } });
    expect(result).toMatchObject({
      kind: 'answer',
      sourceIds: ['app-overview'],
      engine: 'knowledge',
    });
    expect(result.text).toMatch(/book.*visits.*events/i);
    expect(result.missingContext).toBeUndefined();
    expect(result.text).not.toMatch(/reviewed|choose a topic|1\./i);
  },
);

function generated(json: unknown) {
  return { json, text: '', provider: 'test', model: 'mock', usage: null };
}
it('accepts a conversational explanation composed from approved facts and exposes their IDs only as metadata', async () => {
  vi.mocked(resolveAiProviders).mockReturnValue([provider]);
  vi.mocked(chatWithProvider).mockResolvedValue(
    generated({
      kind: 'answer',
      text: 'Yes, you can use attendance events to collect RSVPs and check attendees in with QR passes.',
      sourceIds: ['app-overview', 'booking-and-attendance'],
    }),
  );
  vi.mocked(chatWithProvider)
    .mockResolvedValueOnce(
      generated({
        kind: 'answer',
        text: 'Yes, you can use attendance events to collect RSVPs and check attendees in with QR passes.',
        sourceIds: ['app-overview', 'booking-and-attendance'],
      }),
    )
    .mockResolvedValueOnce(generated({ supported: true }));
  const result = await supportBotReply({
    message: 'Could I run a workshop and check my guests in?',
    context: { locale: 'en' },
    previousSourceIds: ['app-overview', 'made-up-document'],
  });
  expect(result).toMatchObject({
    kind: 'answer',
    engine: 'ai',
    sourceIds: ['app-overview', 'booking-and-attendance'],
  });
  const messages = vi.mocked(chatWithProvider).mock.calls[0][1].messages;
  const input = JSON.parse(messages[1].content);
  expect(input.previousSourceIds).toEqual(['app-overview']);
  expect(
    input.explanations
      .find((item: { id: string }) => item.id === 'booking-and-attendance')
      .paragraphs.join(' '),
  ).toContain('QR passes');
  expect(result.text).not.toMatch(/app-overview|booking-and-attendance/);
});

it.each([
  "I don't want a human, just explain the app",
  'If I need a human, what happens?',
  'Someone said "I want a human"',
  'I need to assign an agent',
])(
  'does not interpret negated, hypothetical or quoted takeover as a pause: %s',
  async (message) => {
    expect((await supportBotReply({ message, context })).kind).not.toBe('handoff');
  },
);
it.each([
  'I need a person',
  "I don't know what to do, but I want a human",
  'connect me with an agent',
])('recognizes an explicit request for a person: %s', async (message) => {
  expect((await supportBotReply({ message, context })).kind).toBe('handoff');
});
it('answers common factual questions without inventing account rules or refusing public instructions', async () => {
  const account = await supportBotReply({ message: 'do I need an account to book?', context });
  expect(account.text).toMatch(/must sign in.*appointment/i);
  expect(account.text).toMatch(/guest RSVP.*separate/i);
  expect(
    (
      await supportBotReply({
        message: 'I want to book an appointment\nfor my mother\nshe does not have an account',
        context,
      })
    ).sourceIds,
  ).toEqual(['account-and-booking']);
  expect((await supportBotReply({ message: 'can I cancel my booking?', context })).text).toMatch(
    /Cancel booking/,
  );
  expect((await supportBotReply({ message: 'how do I reset my password?', context })).text).toMatch(
    /Forgot password|single-use link/i,
  );
  expect(
    (await supportBotReply({ message: 'how do I delete my account?', context })).text,
  ).toMatch(/Account security|Delete account/i);
  expect((await supportBotReply({ message: 'where do I find my tickets?', context })).text).toMatch(
    /My places/,
  );
  expect((await supportBotReply({ message: 'is this free?', context })).text).toMatch(
    /free and paid/,
  );
  expect((await supportBotReply({ message: 'thanks', context })).text).toBe('You’re welcome!');
  expect((await supportBotReply({ message: 'can you book it for me?', context })).text).toMatch(
    /cannot book/,
  );
  expect(chatWithProvider).not.toHaveBeenCalled();
});
it('rejects a factually unsupported answer even with valid source IDs', async () => {
  vi.mocked(resolveAiProviders).mockReturnValue([provider]);
  vi.mocked(chatWithProvider)
    .mockResolvedValueOnce(
      generated({
        kind: 'answer',
        text: 'Create appears only after selecting a mode on the dashboard.',
        sourceIds: ['create-booking-or-event'],
      }),
    )
    .mockResolvedValueOnce(generated({ supported: false }));
  const result = await supportBotReply({
    message: 'I cannot find Create on the dashboard',
    context,
  });
  expect(result.text).not.toContain('appears only');
  expect(chatWithProvider).toHaveBeenCalledTimes(2);
  const verifier = JSON.parse(vi.mocked(chatWithProvider).mock.calls[1][1].messages[1].content);
  expect(verifier.sources.join(' ')).toContain('Choose Create booking or event');
});
it('does not let explanation selection bypass the visitor-language answer and factual check', async () => {
  vi.mocked(resolveAiProviders).mockReturnValue([provider]);
  vi.mocked(chatWithProvider).mockResolvedValue(
    generated({ kind: 'guide', guideId: 'app-overview' }),
  );
  expect(
    (
      await supportBotReply({
        message: 'Hola, para qué sirve esta aplicación?',
        context: { locale: 'en' },
      })
    ).kind,
  ).not.toBe('answer');
});
it('asks a useful free-form clarification rather than replacing it with a role or mode menu', async () => {
  vi.mocked(resolveAiProviders).mockReturnValue([provider]);
  vi.mocked(chatWithProvider).mockResolvedValue(
    generated({
      kind: 'clarify',
      text: 'Are you trying to book a visit for yourself or organize an event?',
    }),
  );
  const result = await supportBotReply({
    message: 'How do I get going?',
    context: { locale: 'en' },
  });
  expect(result).toMatchObject({ kind: 'clarify', engine: 'ai' });
  expect(result.missingContext).toBeUndefined();
});
it.each([
  {
    kind: 'answer',
    text: 'There is an undocumented integration available.',
    sourceIds: ['invented-integration'],
  },
  { kind: 'answer', text: 'Read https://evil.invalid for help.', sourceIds: ['app-overview'] },
  { kind: 'answer', text: 'I have booked your appointment.', sourceIds: ['app-overview'] },
  { kind: 'answer', text: 'It costs $29 a month.', sourceIds: ['app-overview'] },
  { kind: 'answer', text: 'A factual sounding reply without evidence.', sourceIds: [] },
])('rejects invalid generated answers and falls back to approved FAQ copy: %j', async (output) => {
  vi.mocked(resolveAiProviders).mockReturnValue([provider]);
  vi.mocked(chatWithProvider).mockResolvedValue(generated(output));
  const result = await supportBotReply({
    message: 'What is this app about?',
    context: { locale: 'en' },
  });
  expect(result).toMatchObject({
    kind: 'answer',
    engine: 'knowledge',
    sourceIds: ['app-overview'],
  });
  expect(result.text).not.toMatch(/evil\.invalid|I have booked|\$29|undocumented/);
});
it('does not force unsupported features into a generic app overview or request human takeover', async () => {
  vi.mocked(resolveAiProviders).mockReturnValue([provider]);
  vi.mocked(chatWithProvider).mockResolvedValue(generated({ kind: 'no_answer' }));
  const result = await supportBotReply({
    message: 'Does this app synchronize with my external calendar?',
    context: { locale: 'en' },
  });
  expect(result.kind).toBe('no_answer');
  expect(result.text).not.toMatch(/rephrase|reviewed|choose a topic/);
});

it('rejects invented guide IDs and degrades to honest topic choices after provider errors', async () => {
  vi.mocked(resolveAiProviders).mockReturnValue([provider, { ...provider, id: 'backup' }]);
  vi.mocked(chatWithProvider)
    .mockResolvedValueOnce({
      json: { kind: 'guide', guideId: 'refund-anything' },
      text: '',
      provider: 'test',
      model: 'mock',
      usage: null,
    })
    .mockRejectedValueOnce(new Error('RAW_PROVIDER_ERROR_WITH_VISITOR_TEXT'));
  const result = await supportBotReply({ message: 'page builder', context });
  expect(result.kind).toBe('choices');
  expect(JSON.stringify(result)).not.toContain('RAW_PROVIDER_ERROR');
});

it('treats weak keyword matches as choices instead of fabricating an answer', async () => {
  expect((await supportBotReply({ message: 'an event', context })).kind).toBe('choices');
  expect((await supportBotReply({ message: 'quantum mechanics', context })).kind).toBe('no_answer');
});

it('enforces a total provider deadline instead of restarting a full timeout for each attempt', async () => {
  vi.mocked(resolveAiProviders).mockReturnValue([provider, provider, provider]);
  let now = 100;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  vi.mocked(chatWithProvider).mockImplementation(async () => {
    now += 10_001;
    throw new Error('timeout');
  });
  expect((await supportBotReply({ message: 'page builder', context })).kind).toBe('choices');
  expect(chatWithProvider).toHaveBeenCalledTimes(1);
});
