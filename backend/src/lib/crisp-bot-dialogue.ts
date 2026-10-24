import type { SupportBotContext, SupportBotReply, SupportBotRequest } from '../shared/support-bot';

export type CrispDialogue = {
  context: SupportBotContext;
  pendingGuide: string | null;
  choices: string[];
};

/** Self-described role/type are relevance hints, never proof of identity or permissions. */
export function dialogueRequest(message: string, state: CrispDialogue): SupportBotRequest {
  const normalized = message
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/g, '');
  const context = { ...state.context };
  if (/^(?:i am |i'm |as |an? )*(owner|organizer|organiser)$/.test(normalized))
    context.role = 'owner';
  if (/^(?:i am |i'm |as |an? )*(operator|staff)$/.test(normalized)) context.role = 'operator';
  if (/^(?:i am |i'm |as |an? )*(user|visitor|customer|attendee)$/.test(normalized))
    context.role = 'user';
  if (/^(?:scheduled )?(booking|bookings)$/.test(normalized)) context.mode = 'booking';
  if (/^(attendance|check-in|rsvp|attendance event)$/.test(normalized)) context.mode = 'attendance';
  const selected = /^\d+$/.test(normalized) ? state.choices[Number(normalized) - 1] : undefined;
  const contextChanged = context.role !== state.context.role || context.mode !== state.context.mode;
  return {
    message,
    context,
    ...(selected || (contextChanged && state.pendingGuide)
      ? { guideId: selected || state.pendingGuide! }
      : {}),
    ...(state.pendingGuide ? { previousGuideId: state.pendingGuide } : {}),
  };
}

export function crispReplyText(reply: SupportBotReply, appWebUrl: string): string {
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
    const lines = [
      guide.title,
      ...guide.prerequisites,
      ...guide.steps.map(
        (step, index) =>
          `${index + 1}. ${step.text}${step.href ? `\n${new URL(step.href, origin).href}` : ''}`,
      ),
      guide.outcome,
      ...guide.cautions,
    ];
    return lines.filter(Boolean).join('\n\n');
  }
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
