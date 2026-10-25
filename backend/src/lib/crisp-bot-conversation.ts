import knowledge from '../shared/support-knowledge.generated.json';
import type { supportBotReply } from './support-bot';
import {
  dialogueRequest,
  type CrispAnswer,
  type CrispDialogue,
  type CrispDialogueContext,
} from './crisp-bot-dialogue';

const command = (message: string) => {
  const text = message
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/g, '')
    .replace(/\s+/g, ' ');
  const navigationText = text
    .replace(/^(?:ok(?:ay)?|yes|sure|alright)[, ]+/, '')
    .replace(/ please$/, '');
  if (
    /^(?:please )?(?:walk me through it|step by step|one step at a time|start walkthrough)(?: please)?$/.test(
      text,
    )
  )
    return 'start';
  if (/^(?:next|next step|continue|done|i(?:'m| am) done|i did (?:it|that))$/.test(navigationText))
    return 'next';
  if (/^(?:back|previous|previous step)$/.test(navigationText)) return 'back';
  if (/^(?:repeat|repeat that|repeat the step)$/.test(navigationText)) return 'repeat';
  if (/^(?:all steps|show all steps|full guide|show the full guide)$/.test(text)) return 'all';
  return null;
};

/** Reviewed walkthrough navigation is deterministic; the model never creates or advances steps. */
export async function crispConversationTurn(
  message: string,
  state: CrispDialogue,
  answer: typeof supportBotReply,
) {
  const request = dialogueRequest(message, state);
  const context: CrispDialogueContext = { ...request.context };
  const navigation = command(message);
  const asksForWalkthrough = /\b(?:walk me through|step[- ]by[- ]step|one step at a time)\b/i.test(
    message,
  );
  const saved = state.context.walkthrough;
  const progress =
    saved &&
    typeof saved.guideId === 'string' &&
    Number.isSafeInteger(saved.step) &&
    saved.step >= 0
      ? saved
      : undefined;
  if (
    progress &&
    progress.sourceRevision === knowledge.sourceRevision &&
    /\b(?:can(?:not|'t) (?:find|see)|don['’]t see|do not see|stuck|where is (?:it|that|the button))\b/i.test(
      message,
    )
  ) {
    const reply: CrispAnswer = await answer({ ...request, guideId: progress.guideId });
    if (reply.guide) {
      context.walkthrough = progress;
      reply.walkthroughStep = progress.step;
      reply.conversationNotice = 'Which page are you on? This is the step we are working on:';
      return { request, context, reply };
    }
  }
  if (navigation) {
    const guideId = progress?.guideId ?? state.pendingGuide;
    if (!guideId) {
      context.walkthroughRequested = navigation !== 'all';
      const reply: CrispAnswer = {
        kind: 'choices',
        text: '',
        engine: 'knowledge',
        sourceRevision: knowledge.sourceRevision,
        conversationNotice:
          'Tell me what you want to do. I can then walk through its instructions with you.',
      };
      return { request, context, reply };
    }
    const reply: CrispAnswer = await answer({ ...request, guideId });
    if (!reply.guide) {
      if (reply.kind === 'clarify' && navigation !== 'all') context.walkthroughRequested = true;
      return { request, context, reply };
    }
    if (navigation === 'all') return { request, context, reply };
    const count = reply.guide.steps.length;
    const changed = progress && progress.sourceRevision !== reply.sourceRevision;
    let step = !progress || changed || navigation === 'start' ? 0 : progress.step;
    if (progress && !changed && navigation !== 'start') {
      if (navigation === 'next') step = Math.min(step + 1, count);
      if (navigation === 'back') step = Math.max(step - 1, 0);
      if (navigation === 'repeat') step = Math.min(step, Math.max(count - 1, 0));
    }
    context.walkthrough = { guideId, step, sourceRevision: reply.sourceRevision };
    reply.walkthroughStep = step;
    if (changed)
      reply.conversationNotice =
        'The instructions have changed since this walkthrough began. Starting again at step 1.';
    return { request, context, reply };
  }
  const reply: CrispAnswer = await answer(request);
  // A question/acknowledgment during a walkthrough does not abandon the visitor's place.
  // A different workflow or explicit takeover does end that walkthrough.
  if (
    progress &&
    !['handoff', 'stopped'].includes(reply.kind) &&
    (!reply.guide || reply.guide.id === progress.guideId)
  ) {
    const reviewed = await answer({
      ...request,
      message: 'Show the current instructions',
      guideId: progress.guideId,
    });
    if (reviewed.guide) context.walkthrough = progress;
  }
  if (reply.kind === 'answer' && reply.sourceIds?.length)
    context.lastAnswerSources = {
      ids: reply.sourceIds.slice(0, 3),
      sourceRevision: reply.sourceRevision,
    };
  else if (
    reply.kind === 'clarify' &&
    !reply.missingContext?.length &&
    state.context.lastAnswerSources?.sourceRevision === knowledge.sourceRevision
  )
    context.lastAnswerSources = state.context.lastAnswerSources;
  if (reply.kind === 'clarify' && (asksForWalkthrough || state.context.walkthroughRequested))
    context.walkthroughRequested = true;
  if (reply.guide && (asksForWalkthrough || state.context.walkthroughRequested)) {
    context.walkthrough = {
      guideId: reply.guide.id,
      step: 0,
      sourceRevision: reply.sourceRevision,
    };
    reply.walkthroughStep = 0;
  }
  return { request, context, reply };
}
