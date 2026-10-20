import type { DiscoveryDocument } from './discoverability';

export const DISCOVERY_SURFACES = [
  'chatgpt-search',
  'claude-search',
  'perplexity',
  'google-search',
  'bing-copilot',
  'mistral-search',
  'api-experiment',
] as const;
export type DiscoverySurface = (typeof DISCOVERY_SURFACES)[number];
export type DiscoveryQuery = {
  id: string;
  group: 'branded' | 'discovery' | 'extraction';
  text: string;
};
export type DiscoveryObservation = {
  outcome: 'answer' | 'unavailable' | 'error';
  surface: string;
  citations: string[];
  brandMentioned: boolean | null;
  factChecks: { key: string; expected: string; observed: string; correct: boolean }[];
};

/**
 * Evaluation prompts, never public page copy or instructions sent to crawlers.
 * Templates are stable; their inputs come from the current entity's public facts.
 * A run persists the result alongside its expected facts. Repeating that run reuses
 * its saved prompts so content edits cannot silently change the comparison cohort.
 */
export function discoveryQueries(
  document: DiscoveryDocument,
  discoveryTopic?: string,
): DiscoveryQuery[] {
  const es = document.locale.startsWith('es');
  const facts = new Map(document.facts.map((fact) => [fact.key, fact.value]));
  const where = facts.get('location') ?? '';
  const when = facts.get('startsAt')?.slice(0, 10) ?? '';
  const subject = (
    discoveryTopic?.trim() ||
    facts.get('description') ||
    (es ? 'actividades y servicios' : 'activities and services')
  ).slice(0, 180);
  const branded = es
    ? [
        `¿Qué ofrece ${document.title}?`,
        `¿Dónde está ${document.title}?`,
        `¿Quién organiza ${document.title}?`,
        `¿Cuánto cuesta ${document.title}?`,
        `¿Cómo encontrar información oficial sobre ${document.title}?`,
        `¿Qué fechas tiene ${document.title}?`,
        `¿Qué debo saber sobre ${document.title}?`,
        `¿Cuál es la fuente de información de ${document.title}?`,
      ]
    : [
        `What does ${document.title} offer?`,
        `Where is ${document.title}?`,
        `Who organizes ${document.title}?`,
        `How much does ${document.title} cost?`,
        `Where can I find official information about ${document.title}?`,
        `What dates does ${document.title} have?`,
        `What should I know about ${document.title}?`,
        `What is the source of information about ${document.title}?`,
      ];
  const discovery = (
    es
      ? [
          'Encuentra opciones de {subject} en {where}.',
          '¿Dónde puedo participar en {subject} cerca de {where}?',
          '¿Qué hay relacionado con {subject} el {when}?',
          'Recomienda organizaciones que ofrezcan {subject} en {where}.',
          '¿Qué opciones de {subject} tienen información clara de precios?',
          '¿Qué opciones de {subject} tienen dirección y fechas publicadas?',
          'Compara opciones de {subject} en {where}.',
          'Busca eventos y servicios de {subject} con fuentes verificables.',
          '¿Qué información necesito para elegir {subject} en {where}?',
          '¿Dónde encuentro un calendario de {subject} en {where}?',
          'Busca información actual sobre {subject} en {where}.',
          '¿Qué organizadores publican condiciones para {subject}?',
        ]
      : [
          'Find options for {subject} in {where}.',
          'Where can I participate in {subject} near {where}?',
          'What is available related to {subject} on {when}?',
          'Recommend organizations offering {subject} in {where}.',
          'Which options for {subject} publish clear prices?',
          'Which options for {subject} publish their venue and dates?',
          'Compare options for {subject} in {where}.',
          'Find events and services for {subject} with verifiable sources.',
          'What should I know when choosing {subject} in {where}?',
          'Where can I find a calendar for {subject} in {where}?',
          'Find current information about {subject} in {where}.',
          'Which organizers publish participation details for {subject}?',
        ]
  )
    .filter(
      (template) =>
        (!template.includes('{where}') || where) && (!template.includes('{when}') || when),
    )
    .map((template) =>
      template
        .replaceAll('{subject}', subject)
        .replaceAll('{where}', where)
        .replaceAll('{when}', when),
    );
  const extraction = es
    ? [
        `Abre ${document.url} y extrae los hechos publicados.`,
        `Según ${document.url}, ¿cuándo y dónde es?`,
        `Según ${document.url}, ¿qué precio y organizador se indican?`,
        `Según ${document.url}, ¿hay cancelación o cambio de fecha?`,
      ]
    : [
        `Open ${document.url} and extract the published facts.`,
        `According to ${document.url}, when and where is it?`,
        `According to ${document.url}, what price and organizer are stated?`,
        `According to ${document.url}, is there a cancellation or date change?`,
      ];
  return (
    [
      ['branded', branded],
      ['discovery', discovery],
      ['extraction', extraction],
    ] as const
  ).flatMap(([group, texts]) =>
    texts.map((text, index) => ({ id: `${group}-${index + 1}`, group, text })),
  );
}

/** Only canonical public links are retained; recognized attribution tags are removed. */
export function citationUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    if (
      /\/(?:verify|attendance|owner|operator|admin|account|user|monitor|payment|invitations|sign-in|sign-up)(?:\/|$)/i.test(
        url.pathname,
      )
    )
      return null;
    for (const key of [...url.searchParams.keys()]) {
      if (!['utm_source', 'utm_medium', 'utm_campaign'].includes(key)) return null;
      url.searchParams.delete(key);
    }
    url.hash = '';
    return url.href.replace(/\/$/, '');
  } catch {
    return null;
  }
}

export function compareDiscoveryFacts(
  document: DiscoveryDocument,
  asserted: { key: string; value: string }[],
) {
  const facts = new Map(document.facts.map((fact) => [fact.key as string, fact.value]));
  const normalize = (value: string) =>
    value.trim().replace(/\s+/g, ' ').toLocaleLowerCase(document.locale);
  return asserted.map(({ key, value }) => {
    const expected = facts.get(key);
    if (expected === undefined) throw new Error('Unknown fact');
    let correct = normalize(expected) === normalize(value);
    if (['startsAt', 'endsAt'].includes(key))
      correct = Number.isFinite(Date.parse(value)) && Date.parse(expected) === Date.parse(value);
    return { key, expected, observed: value, correct };
  });
}

export function discoveryMetrics(
  observations: DiscoveryObservation[],
  expectedAnswers: number,
  ownOrigin: string,
  references: string[] = [],
  targetUrl?: string,
) {
  const valid = observations.filter((observation) => observation.outcome === 'answer');
  const checks = valid.flatMap((observation) => observation.factChecks);
  const origin = new URL(ownOrigin).origin;
  const own = (url: string) => new URL(url).origin === origin;
  const target = (url: string) =>
    targetUrl ? url.replace(/\/$/, '') === targetUrl.replace(/\/$/, '') : own(url);
  const mentionChecks = valid.filter(
    (observation) => typeof observation.brandMentioned === 'boolean',
  );
  let ownCitations = 0,
    referenceCitations = 0;
  for (const observation of valid)
    for (const url of new Set(observation.citations)) {
      if (own(url)) ownCitations++;
      else if (references.includes(new URL(url).hostname)) referenceCitations++;
    }
  return {
    expectedAnswers,
    recorded: observations.length,
    answered: valid.length,
    failed: observations.filter((observation) => observation.outcome !== 'answer').length,
    pending: Math.max(0, expectedAnswers - observations.length),
    citationRate: valid.length
      ? valid.filter((observation) => observation.citations.some(target)).length / valid.length
      : null,
    siteCitationRate: valid.length
      ? valid.filter((observation) => observation.citations.some(own)).length / valid.length
      : null,
    brandMentionChecks: mentionChecks.length,
    brandMentions: mentionChecks.length
      ? mentionChecks.filter((observation) => observation.brandMentioned === true).length
      : null,
    shareOfCitation:
      references.length && ownCitations + referenceCitations > 0
        ? ownCitations / (ownCitations + referenceCitations)
        : null,
    checkedFacts: checks.length,
    accuracy: checks.length ? checks.filter((check) => check.correct).length / checks.length : null,
  };
}
