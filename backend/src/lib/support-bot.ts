import knowledge from '../shared/support-knowledge.generated.json';
import type { SupportBotInfo, SupportBotReply, SupportBotRequest } from '../shared/support-bot';
import { chatWithProvider, resolveAiProviders } from './ai';
import { aiPurposes } from './aiPurposes';
import {
  findSupportExplanation,
  findSupportGuides,
  getSupportExplanations,
  getSupportGuide,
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
  return { kind, text, engine: 'knowledge', sourceRevision: knowledge.sourceRevision, ...extra };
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
  if (item.kind === 'guide' && typeof item.guideId === 'string' && topicIds.has(item.guideId))
    return { kind: 'guide', guideId: item.guideId };
  if (
    item.kind === 'answer' &&
    plainReply(item.text, 1600) &&
    Array.isArray(item.sourceIds) &&
    item.sourceIds.length > 0 &&
    item.sourceIds.length <= 3 &&
    item.sourceIds.every((id) => typeof id === 'string' && explanationIds.has(id))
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
  const message = request.message.trim();
  const normalized = message
    .toLowerCase()
    .replace(/[.!?]+$/g, '')
    .trim();
  if (/^(stop|stop replying|no more bot|opt out|unsubscribe)$/.test(normalized))
    return reply(
      'stopped',
      'I have stopped this preview conversation. Start a new conversation only when you want to use the assistant again.',
    );
  if (
    /\b(?:speak|talk|connect|transfer|contact|reach|want|need|prefer)\b.{0,40}\b(?:human|person|agent)\b|^(?:human|real person|support agent)(?: please| now)?$/.test(
      normalized,
    ) &&
    !/^(?:are you|is this)\b/.test(normalized)
  )
    return reply(
      'handoff',
      'You can open human support below. This preview has not transferred the conversation or notified an agent.',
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
  // Keep private credentials and clearly unsupported private-account requests out of providers.
  if (
    /password|recovery|authorization\s*:|bearer\s+|(?:token|secret|otp)\s*[:=]|refund|chargeback|card number|cancel (?:my|this|the) (?:booking|ticket|reservation)|status of (?:my|the) (?:booking|payment)/i.test(
      message,
    )
  )
    return reply('no_answer', NO_ANSWER, { topics });
  if (request.guideId)
    return topicIds.has(request.guideId)
      ? renderGuide(request.guideId, request, 'knowledge')
      : reply('no_answer', NO_ANSWER, { topics });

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
  const fallbackExplanation = findSupportExplanation(message);
  const input = {
    message,
    context: request.context,
    previousGuideId:
      request.previousGuideId && topicIds.has(request.previousGuideId)
        ? request.previousGuideId
        : null,
    previousSourceIds: (request.previousSourceIds ?? [])
      .filter((id) => explanationIds.has(id))
      .slice(0, 3),
    explanations,
    guides: knowledge.guides
      .filter(({ id }) => !explanationIds.has(id))
      .map(({ id, title, summary, roles, modes, keywords }) => ({
        id,
        title,
        summary,
        roles,
        modes,
        keywords,
      })),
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
      if (selection.kind === 'guide') return renderGuide(selection.guideId, request, 'ai');
      if (selection.kind === 'answer')
        return reply('answer', selection.text, { engine: 'ai', sourceIds: selection.sourceIds });
      if (selection.kind === 'clarify') return reply('clarify', selection.text, { engine: 'ai' });
      if (selection.kind === 'human')
        return reply(
          'handoff',
          'You can open human support below. This preview has not transferred the conversation or notified an agent.',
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
