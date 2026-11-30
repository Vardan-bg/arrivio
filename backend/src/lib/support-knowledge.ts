import bundle from '../shared/support-knowledge.generated.json';

export type SupportContext = {
  /** Relevance hints only. These fields never establish account identity or authorization. */
  role?: 'user' | 'owner' | 'operator' | 'admin';
  mode?: 'booking' | 'attendance' | 'queue';
  platform?: 'web' | 'ios' | 'android';
  locale?: string;
  /** Actual application IDs only; never fabricate these from a visitor's question. */
  parameters?: Record<string, string>;
};

type Guide = {
  id: string;
  kind?: 'explanation';
  questions?: string[];
  title: string;
  summary: string;
  locale: string;
  keywords: string[];
  roles: string[];
  modes: string[];
  platforms: string[];
  prerequisites: string[];
  steps: { text: string; path?: string }[];
  outcome: string;
  cautions: string[];
  related: string[];
  labels: Record<string, string | undefined>;
  evidence: string[];
};
// The compiler validates explanation kinds; JSON imports widen their string literals.
const guides = bundle.guides as Guide[];
type ContextField = 'role' | 'mode' | 'locale';
export type ResolvedSupportGuide = Omit<Guide, 'steps'> & {
  steps: { text: string; href: string | null; missingParameters: string[] }[];
};
export type SupportGuideResult =
  | { status: 'ready'; guide: ResolvedSupportGuide; sourceRevision: string }
  | { status: 'needs_context'; fields: ContextField[] }
  | { status: 'not_supported' };

export const supportKnowledgeVersion = {
  sourceRevision: bundle.sourceRevision,
  contentRevision: bundle.contentRevision,
  coverage: bundle.coverage,
};

export function getSupportExplanations() {
  return guides
    .filter((guide) => guide.kind === 'explanation')
    .map((guide) => ({
      id: guide.id,
      title: guide.title,
      paragraphs: guide.steps.map((step) => step.text),
    }));
}

/**
 * Admin-only guides never reach a customer/owner support context, even when no
 * role was supplied (the previous missing-role bypass let admin material into
 * AI prompts and offline answers).
 */
export function supportGuideVisible(
  guide: { roles: string[]; modes: string[]; platforms: string[] },
  context: SupportContext,
): boolean {
  const adminOnly = guide.roles.length === 1 && guide.roles[0] === 'admin';
  if (adminOnly && context.role !== 'admin') return false;
  return (
    (!context.role || guide.roles.includes(context.role)) &&
    (!context.mode || !guide.modes.length || guide.modes.includes(context.mode)) &&
    (!context.platform || guide.platforms.includes(context.platform))
  );
}

const relevant = supportGuideVisible;

function words(text: string): string[] {
  return [
    ...new Set(
      text
        .normalize('NFKC')
        .toLowerCase()
        .match(/[\p{L}\p{N}]{2,}/gu) ?? [],
    ),
  ];
}

/** Candidate retrieval only: a keyword match is not proof that an answer is supported. */
export function findSupportGuides(query: string, context: SupportContext = {}) {
  if (query.length > 4000) return [];
  const tokens = words(query);
  if (!tokens.length) return [];
  return guides
    .filter((guide) => guide.kind !== 'explanation' && relevant(guide, context))
    .map((guide) => {
      const keywords = new Set(guide.keywords.flatMap(words));
      const title = new Set(words(guide.title));
      const score = tokens.reduce(
        (total, token) => total + (keywords.has(token) ? 2 : title.has(token) ? 1 : 0),
        0,
      );
      return {
        id: guide.id,
        title: guide.title,
        summary: guide.summary,
        locale: guide.locale,
        score,
      };
    })
    .filter(({ score }) => score >= 2)
    .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id))
    .slice(0, 3);
}

/** Render only reviewed knowledge. Unknown entity IDs leave a manual navigation step. */
export function getSupportGuide(id: string, context: SupportContext = {}): SupportGuideResult {
  const guide = guides.find((item) => item.id === id);
  if (!guide || !relevant(guide, context)) return { status: 'not_supported' };
  const fields: ContextField[] = [];
  if (!context.role && guide.kind !== 'explanation') fields.push('role');
  if (guide.modes.length && !context.mode) fields.push('mode');
  if (!context.locale || !/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(context.locale))
    fields.push('locale');
  if (fields.length) return { status: 'needs_context', fields };

  const steps = guide.steps.map((step) => {
    const missingParameters: string[] = [];
    const path = 'path' in step ? step.path : undefined;
    const href = path?.replace(/\[([^\]]+)\]/g, (_token: string, key: string) => {
      const value = key === 'locale' ? context.locale : context.parameters?.[key];
      if (
        !value ||
        value === '.' ||
        value === '..' ||
        value.length > 200 ||
        /[\u0000-\u001f\u007f]/.test(value)
      ) {
        missingParameters.push(key);
        return '';
      }
      return encodeURIComponent(value);
    });
    return {
      text: step.text,
      href: missingParameters.length ? null : (href ?? null),
      missingParameters,
    };
  });
  // Return a fresh copy so a caller cannot change future retrieval results.
  return {
    status: 'ready',
    sourceRevision: bundle.sourceRevision,
    guide: structuredClone({ ...guide, steps }),
  };
}

/** Offline fallback for reviewed FAQ examples; weak keyword overlap never triggers an answer. */
export function findSupportExplanation(query: string, context: SupportContext = {}) {
  const normalize = (value: string) => words(value).join(' ');
  const normalized = normalize(query);
  return guides.find(
    (guide) =>
      guide.kind === 'explanation' &&
      relevant(guide, context) &&
      guide.questions?.some((question) => normalize(question) === normalized),
  )?.id;
}
