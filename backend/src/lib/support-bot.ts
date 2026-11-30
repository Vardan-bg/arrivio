import knowledge from '../shared/support-knowledge.generated.json';
import type { SupportBotInfo, SupportBotReply, SupportBotRequest } from '../shared/support-bot';
import { chatWithProvider, resolveAiProviders } from './ai';
import { aiPurposes } from './aiPurposes';
import { containsSupportSecret, supportControlIntent } from './support-intent';
import {
  findSupportExplanation,
  findSupportGuides,
  getSupportExplanations,
  getSupportGuide,
  supportGuideVisible,
} from './support-knowledge';

const topics = knowledge.guides.map(({ id, title, summary }) => ({ id, title, summary }));
const topicIds = new Set(topics.map(({ id }) => id));
const explanations = getSupportExplanations();
const explanationIds = new Set(explanations.map((item) => item.id));
const DEADLINE_MS = 10_000;
const NO_ANSWER =
  'I don’t have enough product information to answer that confidently yet. If you need a confirmed answer from the support team, say “human”.';

export function supportBotInfo(): SupportBotInfo {
  return {
    topics: structuredClone(topics),
    aiAvailable: resolveAiProviders('chat').length > 0,
    sourceRevision: knowledge.sourceRevision,
    answerLocale: 'en',
  };
}

function reply(
  kind: SupportBotReply['kind'],
  text: string,
  extra: Partial<SupportBotReply> = {},
): SupportBotReply {
  return {
    kind,
    text,
    textLocale: 'en',
    engine: 'knowledge',
    sourceRevision: knowledge.sourceRevision,
    ...extra,
  };
}

function renderGuide(
  id: string,
  request: SupportBotRequest,
  engine: SupportBotReply['engine'],
): SupportBotReply {
  const guide = knowledge.guides.find((guide) => guide.id === id);
  const accountRole = guide?.roles.find((role) =>
    request.context.account?.roles.includes(role as 'user' | 'owner' | 'operator' | 'admin'),
  );
  const result = getSupportGuide(id, {
    ...request.context,
    locale: request.context.appLocale ?? request.context.locale,
    ...(!request.context.role && accountRole
      ? { role: accountRole as SupportBotRequest['context']['role'] }
      : {}),
    ...(id === 'book-a-ticket' && !request.context.role ? { role: 'user' as const } : {}),
    platform: request.context.platform ?? 'web',
  });
  if (result.status === 'needs_context')
    return reply('clarify', 'What role and type of event are you using?', {
      missingContext: result.fields,
      topics: topics.filter((topic) => topic.id === id),
    });
  if (result.status !== 'ready')
    return reply(
      'no_answer',
      'Those instructions do not apply to this role or event type. What are you trying to do?',
      { topics },
    );
  if (result.guide.kind === 'explanation')
    return reply(
      'answer',
      [...result.guide.steps.map((step) => step.text), result.guide.outcome].join('\n\n'),
      {
        engine,
        sourceIds: [id],
      },
    );
  const { id: guideId, title, locale, prerequisites, steps, outcome, cautions } = result.guide;
  return reply('guide', title, {
    engine,
    guide: { id: guideId, title, locale, prerequisites, steps, outcome, cautions },
  });
}

type Selection =
  | { kind: 'guide'; guideId: string }
  | { kind: 'answer'; text: string; sourceIds: string[] }
  | { kind: 'clarify'; text: string }
  | { kind: 'no_answer' | 'human' };

function plainReply(value: unknown, limit: number): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length >= 8 &&
    value.length <= limit &&
    !/https?:|www\.|mailto:|<[^>]+>|\[[^\]]+\]\(|(?:^|\n)\s*(?:\d+[.)]|[-*])\s|[$€£]\s*\d/i.test(
      value,
    ) &&
    !/\b(?:I|we)(?:['’]ve| have| just| already| successfully)*\s+(?:booked|cancelled|canceled|changed|saved|published|sent|notified|contacted|refunded|charged|transferred)\b|\b(?:I|we)(?: will|['’]ll)\s+(?:book|cancel|change|save|publish|send|notify|contact|refund|charge|transfer)\b/i.test(
      value,
    )
  );
}
function parseSelection(value: unknown): Selection {
  if (!value || typeof value !== 'object') throw new Error('invalid_support_selection');
  const item = value as Record<string, unknown>;
  if (
    item.kind === 'guide' &&
    typeof item.guideId === 'string' &&
    topicIds.has(item.guideId) &&
    !explanationIds.has(item.guideId)
  )
    return { kind: 'guide', guideId: item.guideId };
  if (
    item.kind === 'answer' &&
    plainReply(item.text, 1600) &&
    Array.isArray(item.sourceIds) &&
    item.sourceIds.length > 0 &&
    item.sourceIds.length <= 3 &&
    item.sourceIds.every((id) => typeof id === 'string' && topicIds.has(id))
  )
    return {
      kind: 'answer',
      text: item.text.trim(),
      sourceIds: [...new Set(item.sourceIds)] as string[],
    };
  if (
    item.kind === 'clarify' &&
    plainReply(item.text, 300) &&
    item.text.trim().endsWith('?') &&
    item.text.split('?').length === 2
  )
    return { kind: 'clarify', text: item.text.trim() };
  if (item.kind === 'no_answer' || item.kind === 'human') return { kind: item.kind };
  throw new Error('invalid_support_selection');
}

/** Explain approved product facts naturally; procedural steps still use reviewed workflows. */
export async function supportBotReply(request: SupportBotRequest): Promise<SupportBotReply> {
  const message = request.message.trim().replace(/\s+/g, ' ');
  const normalized = message
    .toLowerCase()
    .replace(/[.!?]+$/g, '')
    .trim();
  const control = supportControlIntent(message);
  if (control === 'stopped')
    return reply('stopped', 'The assistant is paused for this conversation.');
  if (control === 'handoff')
    return reply(
      'handoff',
      'The assistant is paused. You can leave your question here for the support team.',
    );
  if (
    /^(?:are you|is this) (?:a |an )?(?:real )?(?:bot|ai|human|person|automated assistant)$/.test(
      normalized,
    )
  )
    return reply(
      'greeting',
      'I am the automated attnd.io support assistant. I can explain how the app works and help you use it. Say “human” if you would like to speak with the support team.',
      { topics },
    );
  if (/^(hi|hello|hey|help)$/.test(normalized))
    return reply(
      'greeting',
      'Hi! I am the automated attnd.io assistant. What would you like help with?',
      { topics },
    );
  if (normalized === 'what can you do')
    return reply(
      'greeting',
      'I can explain how attnd.io works and guide you through using it. Tell me what you would like to do.',
    );
  if (
    /^(?:ok(?:ay)?[,! ]*)?(?:thanks|thank you|thank you very much|cheers|got it|that helps|perfect)(?:[,! ]+(?:thanks|thank you|bye))?$/.test(
      normalized,
    )
  )
    return reply('greeting', 'You’re welcome!');
  if (
    /\b(?:can|could|would|will) you (?:please )?(?:book|reserve|cancel|publish|save|send)\b|\b(?:book|reserve) (?:it|this|that) for me\b/i.test(
      message,
    )
  )
    return reply(
      'answer',
      'I can guide you, but I cannot book, cancel or change anything on your behalf. What would you like help doing?',
    );
  // Keep private credentials and clearly unsupported private-account requests out of providers.
  if (
    containsSupportSecret(message) ||
    /refund|chargeback|status of (?:my|the) (?:booking|payment)/i.test(message)
  )
    return reply('no_answer', NO_ANSWER, { topics });
  if (request.guideId)
    return topicIds.has(request.guideId)
      ? renderGuide(request.guideId, request, 'knowledge')
      : reply('no_answer', NO_ANSWER, { topics });
  // Frequent factual questions must not be routed to the six-step booking procedure.
  const reviewedQuestion =
    /\b(?:account|sign[ -]?in|log[ -]?in|register)\b.*\b(?:book|appointment|rsvp)|\b(?:book|appointment|rsvp)\b.*\b(?:account|sign[ -]?in|log[ -]?in|register)\b/i.test(
      message,
    )
      ? 'account-and-booking'
      : /\b(?:reset|forgot|forgotten|change)\b.*\bpassword\b/i.test(message)
        ? 'reset-password'
        : /\bcancel\b.*\b(?:booking|ticket|reservation|rsvp)\b/i.test(message)
          ? 'cancel-booking'
          : /\b(?:where|find|see|view)\b.*\b(?:my tickets|my bookings|my reservations)\b/i.test(
                message,
              )
            ? 'find-my-bookings'
            : /^(?:is (?:this|it|the app) free|how much (?:is it|does it cost)|what does it cost|pricing)[?!. ]*$/i.test(
                  message,
                )
              ? 'pricing-and-plans'
              : null;
  if (reviewedQuestion && topicIds.has(reviewedQuestion))
    return renderGuide(reviewedQuestion, request, 'knowledge');

  // An explicit customer booking request has a reviewed answer even without a model.
  // Owners can book tickets too: their account role must not turn this into a setup guide.
  if (
    /\b(?:book|reserve|schedule|get)\b.{0,45}\b(?:ticket|appointment|slot|place|spot)\b/i.test(
      message,
    ) &&
    !/\b(?:create|set up|setup|opening hours|configure|reschedule|cancel|refund|for (?:a |my )?client)\b/i.test(
      message,
    )
  )
    return renderGuide(
      'book-a-ticket',
      {
        ...request,
        context: { ...request.context, role: request.context.role ?? 'user' },
      },
      'knowledge',
    );

  const deadline = Date.now() + DEADLINE_MS;
  // Admin-only material must never reach a customer/owner prompt, offline answer
  // or verification source, even when the request carries no explicit role.
  const adminAccount =
    request.context.role === 'admin' || request.context.account?.roles.includes('admin');
  const knowledgeContext = {
    ...request.context,
    ...(!request.context.role && adminAccount ? { role: 'admin' as const } : {}),
  };
  const fallbackExplanation = findSupportExplanation(message, knowledgeContext);
  const visibleExplanations = knowledge.guides
    .filter(
      (guide) => guide.kind === 'explanation' && supportGuideVisible(guide, knowledgeContext),
    )
    .map((guide) => ({
      id: guide.id,
      title: guide.title,
      paragraphs: guide.steps.map((step) => step.text),
    }));
  const input = {
    message,
    context: knowledgeContext,
    history: request.history
      ?.filter((item) => !containsSupportSecret(item.content))
      .slice(-8)
      .map((item) => ({ ...item, content: item.content.slice(0, 1600) })),
    currentStep: request.currentStep,
    previousGuideId:
      request.previousGuideId && topicIds.has(request.previousGuideId)
        ? request.previousGuideId
        : null,
    previousSourceIds: (request.previousSourceIds ?? [])
      .filter((id) => topicIds.has(id))
      .slice(0, 3),
    explanations: visibleExplanations,
    guides: knowledge.guides
      .filter(
        (guide) =>
          !explanationIds.has(guide.id) && supportGuideVisible(guide, knowledgeContext),
      )
      .map(
        ({
          id,
          title,
          summary,
          roles,
          modes,
          keywords,
          prerequisites,
          steps,
          outcome,
          cautions,
        }) => ({
          id,
          title,
          summary,
          roles,
          modes,
          keywords,
          paragraphs: [...prerequisites, ...steps.map((step) => step.text), outcome, ...cautions],
        }),
      ),
  };
  // Reuse the existing provider registry/transport, with one deadline across the whole chain.
  // Do not log raw prompts or provider errors; they may contain visitor text.
  for (const provider of resolveAiProviders('chat').slice(0, 3)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    try {
      const result = await chatWithProvider(provider, {
        messages: aiPurposes['support.select'].messages(input),
        json: true,
        temperature: 0,
        maxTokens: 512,
        timeoutMs: Math.min(4000, remaining),
      });
      const selection = parseSelection(result.json);
      const visibleGuide = (id: string) => {
        const guide = knowledge.guides.find((item) => item.id === id);
        return Boolean(guide && supportGuideVisible(guide, knowledgeContext));
      };
      if (selection.kind === 'guide') {
        if (visibleGuide(selection.guideId)) {
          return renderGuide(selection.guideId, request, 'ai');
        }
        continue;
      }
      if (selection.kind === 'answer') {
        const remaining = deadline - Date.now();
        if (remaining <= 0) break;
        const sources = selection.sourceIds.filter(visibleGuide);
        if (sources.length === 0) continue;
        const verification = await chatWithProvider(provider, {
          messages: aiPurposes['support.verify'].messages({
            question: message,
            answer: selection.text,
            sources: sources.flatMap((id) => {
              const source = knowledge.guides.find((guide) => guide.id === id)!;
              return [
                ...source.prerequisites,
                ...source.steps.map((step) => step.text),
                source.outcome,
                ...source.cautions,
              ];
            }),
          }),
          json: true,
          temperature: 0,
          maxTokens: 32,
          timeoutMs: Math.min(4000, remaining),
        });
        if ((verification.json as { supported?: unknown } | null)?.supported === true)
          return reply('answer', selection.text, {
            engine: 'ai',
            textLocale: request.context.locale,
            sourceIds: sources,
          });
        break;
      }
      if (selection.kind === 'clarify')
        return reply('clarify', selection.text, {
          engine: 'ai',
          textLocale: request.context.locale,
        });
      // Only the shared explicit-control detector can pause a conversation.
      if (selection.kind === 'human')
        return reply(
          'clarify',
          'Would you like me to keep helping here, or would you like a human?',
          { engine: 'ai' },
        );
      return fallbackExplanation
        ? renderGuide(fallbackExplanation, request, 'knowledge')
        : reply('no_answer', NO_ANSWER, { engine: 'ai' });
    } catch {
      /* Try the next configured provider only within the remaining deadline. */
    }
  }
  if (fallbackExplanation) return renderGuide(fallbackExplanation, request, 'knowledge');
  const matches = findSupportGuides(message, request.context);
  const candidates = matches.map(({ id }) => topics.find((topic) => topic.id === id)!);
  // Keyword matching proposes choices; it never silently promotes a weak match to an answer.
  return candidates.length
    ? reply('choices', 'What are you trying to do, and which page are you on?', {
        topics: candidates,
      })
    : reply('no_answer', NO_ANSWER, { topics });
}
