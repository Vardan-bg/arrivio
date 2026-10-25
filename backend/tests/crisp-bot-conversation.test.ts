import { expect, it, vi } from 'vitest';
import { dialogueRequest, crispReplyText, type CrispDialogue } from '../src/lib/crisp-bot-dialogue';
import { crispConversationTurn } from '../src/lib/crisp-bot-conversation';
import { supportBotReply } from '../src/lib/support-bot';
vi.mock('../src/lib/ai', () => ({
  resolveAiProviders: vi.fn(() => []),
  chatWithProvider: vi.fn(),
}));

const guideId = 'publish-attendance-page';
const ready = (): CrispDialogue => ({
  context: { role: 'owner', mode: 'attendance', locale: 'en' },
  pendingGuide: guideId,
  choices: [],
});
function transcript(initial: CrispDialogue) {
  let state = initial;
  return async (message: string) => {
    const turn = await crispConversationTurn(message, state, supportBotReply);
    state = JSON.parse(
      JSON.stringify({
        context: turn.context,
        pendingGuide:
          turn.reply.guide?.id ??
          (turn.reply.kind === 'clarify' ? (turn.reply.topics?.[0]?.id ?? null) : null),
        choices: (turn.reply.topics ?? []).map((topic) => topic.id),
      }),
    );
    return { ...turn, text: crispReplyText(turn.reply, 'https://attnd.io'), state };
  };
}
it('accepts a combined owner, event type and native platform answer in one turn', async () => {
  const state: CrispDialogue = { context: { locale: 'en' }, pendingGuide: guideId, choices: [] };
  const result = await crispConversationTurn(
    "I'm an owner using attendance on Android",
    state,
    supportBotReply,
  );
  expect(result.request).toMatchObject({
    guideId,
    context: { role: 'owner', mode: 'attendance', platform: 'android' },
  });
  expect(result.reply.kind).toBe('guide');
});
it.each(['I am not an owner', "Maybe I'm an owner", "I'm an owner or operator"])(
  'does not assert an uncertain or ambiguous role: %s',
  (message) => {
    expect(
      dialogueRequest(message, { context: { locale: 'en' }, pendingGuide: null, choices: [] })
        .context.role,
    ).toBeUndefined();
  },
);
it('keeps new questions distinct from a pending clarification', () => {
  const request = dialogueRequest("I'm an owner. How do I create a booking?", {
    context: { locale: 'en' },
    pendingGuide: guideId,
    choices: [],
  });
  expect(request.context).toMatchObject({ role: 'owner', mode: 'booking' });
  expect(request.guideId).toBeUndefined();
  expect(request.previousGuideId).toBe(guideId);
});
it('clears an earlier hint when the visitor retracts it or gives conflicting context', () => {
  expect(dialogueRequest('I am not an owner', ready()).context.role).toBeUndefined();
  expect(dialogueRequest('booking or attendance', ready()).context.mode).toBeUndefined();
});
it('accepts numbered options while keeping invalid choices out of the guide field', () => {
  const state = { context: { locale: 'en' }, pendingGuide: null, choices: [guideId] };
  expect(dialogueRequest('option 1', state).guideId).toBe(guideId);
  expect(dialogueRequest('topic 999', state).guideId).toBeUndefined();
});
it('renders explanations as conversation text and carries source context into a follow-up', async () => {
  const first = await crispConversationTurn(
    'what is this app about?',
    {
      context: { locale: 'en' },
      pendingGuide: null,
      choices: [],
    },
    supportBotReply,
  );
  const text = crispReplyText(first.reply, 'https://attnd.io');
  expect(first.reply.kind).toBe('answer');
  expect(text).toMatch(/attnd.io helps people book/);
  expect(text).not.toMatch(/1\.|reviewed|Reply with|owner, an operator/);
  const request = dialogueRequest('And for people organizing events?', {
    context: first.context,
    pendingGuide: null,
    choices: [],
  });
  expect(request.previousSourceIds).toEqual(['app-overview']);
  expect(request.context).not.toHaveProperty('lastAnswerSources');
  first.context.lastAnswerSources!.sourceRevision = 'old-release';
  expect(
    dialogueRequest('And for organizers?', {
      context: first.context,
      pendingGuide: null,
      choices: [],
    }).previousSourceIds,
  ).toBeUndefined();
});
it('preserves the actual greeting and natural clarification from the answer engine', () => {
  const base = { engine: 'ai' as const, sourceRevision: 'test' };
  expect(
    crispReplyText(
      { ...base, kind: 'clarify', text: 'Which page are you on?' },
      'https://attnd.io',
    ),
  ).toBe('Which page are you on?');
  expect(
    crispReplyText(
      { ...base, kind: 'greeting', text: 'I am the automated support assistant.' },
      'https://attnd.io',
    ),
  ).toBe('I am the automated support assistant.');
});
it('asks for the intended task without presenting a topic menu', async () => {
  const say = transcript({ context: { locale: 'en' }, pendingGuide: null, choices: [] });
  const question = await say('walk me through it');
  expect(question.text).toContain('Tell me what you want to do');
  expect(question.text).not.toContain('1.');
  const answer = await say('How to schedule a ticket in a queue');
  expect(answer.reply.walkthroughStep).toBe(0);
  expect(answer.text).toContain('Step 1 of');
  expect(answer.reply.guide?.id).toBe('book-a-ticket');
});
it.each(['hi', 'quantum mechanics', 'page builder'])(
  'does not append topic lists to %s',
  async (message) => {
    const result = await crispConversationTurn(message, ready(), supportBotReply);
    const text = crispReplyText(result.reply, 'https://attnd.io');
    expect(text).not.toMatch(/\n\n\d+\.|topic number|choose a topic|reviewed workflows/i);
  },
);
it('advances, repeats and goes back using only the reviewed steps', async () => {
  const say = transcript(ready());
  const first = await say('walk me through it');
  const second = await say('next');
  expect(first.reply.walkthroughStep).toBe(0);
  expect(second.reply.walkthroughStep).toBe(1);
  expect(second.text).toContain(second.reply.guide!.steps[1].text);
  expect(second.text).not.toContain(second.reply.guide!.steps[2].text);
  expect((await say('repeat')).reply.walkthroughStep).toBe(1);
  expect((await say('back')).reply.walkthroughStep).toBe(0);
  expect((await say('back')).reply.walkthroughStep).toBe(0);
});
it('ends without claiming that an action succeeded, and never advances past the guide', async () => {
  const say = transcript(ready());
  const first = await say('walk me through it');
  const count = first.reply.guide!.steps.length;
  for (let index = 1; index < count; index++) await say('next');
  const last = await say('done');
  expect(last.reply.walkthroughStep).toBe(count);
  expect(last.text).toContain('I cannot verify completion from this chat');
  expect((await say('next')).reply.walkthroughStep).toBe(count);
  expect((await say('repeat')).reply.walkthroughStep).toBe(count - 1);
});
it('can show the full guide or switch topics instead of trapping the visitor in a walkthrough', async () => {
  const say = transcript(ready());
  await say('walk me through it');
  const all = await say('all steps');
  expect(all.context.walkthrough).toBeUndefined();
  expect(all.text).toContain(all.reply.guide!.steps[0].text);
  expect(all.text).toContain(all.reply.guide!.steps.at(-1)!.text);
  const next = await say('I want a human');
  expect(next.reply.kind).toBe('handoff');
  expect(next.context.walkthrough).toBeUndefined();
});
it('restarts when the source revision changed instead of applying an old step position', async () => {
  const state = ready();
  state.context.walkthrough = { guideId, step: 3, sourceRevision: 'old-release' };
  const turn = await crispConversationTurn('next', state, supportBotReply);
  expect(turn.reply.walkthroughStep).toBe(0);
  expect(crispReplyText(turn.reply, 'https://attnd.io')).toContain('instructions have changed');
});
it('keeps the current step when the visitor cannot find a control, then accepts natural next commands', async () => {
  const say = transcript(ready());
  await say('walk me through it');
  await say('next');
  const stuck = await say("I don't see that button");
  expect(stuck.reply.walkthroughStep).toBe(1);
  expect(stuck.text).toContain('Which page are you on?');
  expect(stuck.text).toContain(stuck.reply.guide!.steps[1].text);
  expect((await say('ok, next')).reply.walkthroughStep).toBe(2);
});
it('keeps progress after a social acknowledgment and passes current-step facts to the answer engine', async () => {
  const state = ready();
  const first = await crispConversationTurn('walk me through it', state, supportBotReply);
  const answer = vi.fn(supportBotReply);
  const next = await crispConversationTurn(
    'thanks',
    { context: first.context, pendingGuide: guideId, choices: [] },
    answer,
  );
  expect(next.context.walkthrough?.step).toBe(0);
  expect(answer.mock.calls[0][0].currentStep).toEqual({ guideId, step: 0 });
});
it('strips internal progress from the selector request and rechecks role restrictions', async () => {
  const state = ready();
  state.context.role = 'user';
  state.context.walkthrough = { guideId, step: 1, sourceRevision: 'old' };
  const answer = vi.fn(supportBotReply);
  const turn = await crispConversationTurn('next', state, answer);
  expect(turn.reply.kind).toBe('no_answer');
  expect(answer.mock.calls[0][0].context).not.toHaveProperty('walkthrough');
  expect(turn.context.walkthrough).toBeUndefined();
});
