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
it.each([
  'how to schedule a ticket in a queue',
  'How do I book an appointment?',
  'reserve a place in a queue',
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

it.each(['I want a human', 'talk to a person', 'human please'])(
  'honors %s without making a false transfer claim',
  async (message) => {
    const answer = await supportBotReply({ message, context });
    expect(answer.kind).toBe('handoff');
    expect(answer.text).toContain('has not transferred');
    expect(chatWithProvider).not.toHaveBeenCalled();
  },
);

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
  'My password is SECRET',
  'Please refund my payment',
  'token=RECOVERY',
  'cancel my booking',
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
    maxTokens: 256,
    timeoutMs: expect.any(Number),
  });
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
