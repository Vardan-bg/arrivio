import type { SupportBotContext, SupportBotReply, SupportBotRequest } from '../shared/support-bot';

export type CrispDialogueContext = SupportBotContext & {
  walkthrough?: { guideId: string; step: number; sourceRevision: string };
  walkthroughRequested?: boolean;
};
export type CrispAnswer = SupportBotReply & {
  walkthroughStep?: number;
  conversationNotice?: string;
};
export type CrispDialogue = {
  context: CrispDialogueContext;
  pendingGuide: string | null;
  choices: string[];
};

/** Self-described role/type are relevance hints, never proof of identity or permissions. */
export function dialogueRequest(message: string, state: CrispDialogue): SupportBotRequest {
  const normalized = message
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/g, '');
  // Do not send private dialogue bookkeeping to the selector/provider.
  const { role, mode, platform, locale } = state.context;
  const context: SupportBotContext = { role, mode, platform, locale };
  const input = normalized.replace(/[’]/g, "'");
  const roleNames: [SupportBotContext['role'], string][] = [
    ['owner', 'owner|organizer|organiser'],
    ['operator', 'operator|staff'],
    ['user', 'user|visitor|customer|attendee'],
    ['admin', 'admin|administrator'],
  ];
  const roles = roleNames.filter(([, names]) =>
    new RegExp(
      `^(?:i am |i'm |as |an? )*(?:${names})\\b|\\b(?:i am|i'm|as) (?:an? )?(?:${names})\\b`,
    ).test(input),
  );
  // Explicit uncertainty/negation never becomes an asserted role or mode.
  const uncertain = /\b(?:not|don't|do not|unsure|not sure|maybe|either|whether)\b/.test(input);
  const roleMentions = roleNames.filter(([, names]) =>
    new RegExp(`\\b(?:${names})\\b`).test(input),
  );
  if (!uncertain && roles.length === 1 && roleMentions.length === 1) context.role = roles[0][0];
  else if ((uncertain && roleMentions.length) || roleMentions.length > 1) delete context.role;
  const booking = /\b(?:booking|bookings|appointment|appointments)\b/.test(input);
  const attendance = /\b(?:attendance|check-in|rsvp)\b/.test(input);
  if (!uncertain && booking !== attendance) context.mode = booking ? 'booking' : 'attendance';
  else if (booking || attendance) delete context.mode;
  const platforms = [
    ['android', /\bandroid\b/],
    ['ios', /\b(?:ios|iphone|ipad)\b/],
    ['web', /\b(?:web|browser|desktop)\b/],
  ] as const;
  const foundPlatforms = platforms.filter(([, pattern]) => pattern.test(input));
  if (!uncertain && foundPlatforms.length === 1) context.platform = foundPlatforms[0][0];
  else if (foundPlatforms.length) delete context.platform;
  const number = /^(?:option |topic )?(\d+)$/.exec(input);
  const selected = number ? state.choices[Number(number[1]) - 1] : undefined;
  const contextChanged =
    context.role !== role || context.mode !== mode || context.platform !== platform;
  const isQuestion =
    /\?|\b(?:how|where|why|what|can|publish|create|change|send|cancel|refund)\b/.test(input);
  return {
    message,
    context,
    ...(selected || (contextChanged && !isQuestion && state.pendingGuide)
      ? { guideId: selected || state.pendingGuide! }
      : {}),
    ...(state.pendingGuide ? { previousGuideId: state.pendingGuide } : {}),
  };
}

export function crispReplyText(reply: CrispAnswer, appWebUrl: string): string {
  if (reply.kind === 'stopped') return 'The assistant is paused for this conversation.';
  if (reply.kind === 'handoff')
    return 'The assistant is paused. You can leave your question here for the support team.';
  if (reply.kind === 'clarify') {
    return reply.missingContext?.includes('role')
      ? 'Are you using attnd.io as an owner, an operator, or an attendee? Reply with one of those roles.'
      : 'Is this a scheduled booking or an attendance/check-in event? Reply “booking” or “attendance”.';
  }
  const guide = reply.guide;
  if (guide) {
    const origin = new URL(appWebUrl).origin;
    if (reply.walkthroughStep !== undefined) {
      const index = reply.walkthroughStep;
      const step = guide.steps[index];
      if (!step)
        return [
          guide.title,
          'Those are all the instructions. I cannot verify completion from this chat.',
          `Check the expected result: ${guide.outcome}`,
          'Say “repeat” to review the last step, “back” to go back, or “all steps” for the full guide.',
        ].join('\n\n');
      return [
        reply.conversationNotice,
        guide.title,
        `Step ${index + 1} of ${guide.steps.length}`,
        ...(index === 0 ? guide.prerequisites : []),
        step.text + (step.href ? `\n${new URL(step.href, origin).href}` : ''),
        ...(index === 0 ? guide.cautions : []),
        'Reply “next” when ready, “back”, “repeat”, or “all steps”. You can also ask a different question.',
      ]
        .filter(Boolean)
        .join('\n\n');
    }
    const lines = [
      guide.title,
      ...guide.prerequisites,
      ...guide.steps.map(
        (step, index) =>
          `${index + 1}. ${step.text}${step.href ? `\n${new URL(step.href, origin).href}` : ''}`,
      ),
      guide.outcome,
      ...guide.cautions,
      'For one step at a time, say “walk me through it”.',
    ];
    return lines.filter(Boolean).join('\n\n');
  }
  if (reply.conversationNotice) return reply.conversationNotice;
  const intro =
    reply.kind === 'greeting'
      ? 'I am the automated attnd.io assistant. I can explain these reviewed workflows in English. I cannot inspect or change your account. Say “human” or “stop” to pause me.'
      : reply.kind === 'choices'
        ? 'Which workflow do you mean?'
        : 'I don’t have reviewed information to answer that reliably. I cannot inspect or change accounts, bookings or payments. You can say “human” to pause me, or choose a topic.';
  return [
    intro,
    ...(reply.topics ?? []).map((topic, index) => `${index + 1}. ${topic.title}`),
    reply.topics?.length ? 'Reply with a topic number, or ask a question.' : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}
