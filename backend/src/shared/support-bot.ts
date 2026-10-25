/** Minimal, expiring account context issued by the authenticated backend. Never authorization. */
export type SupportAccountContext = {
  roles: ('user' | 'owner' | 'operator' | 'admin' | 'reviewer' | 'monitor')[];
  subscriptions: Record<
    'owner' | 'consumer',
    {
      planId: string;
      status: 'free' | 'active' | 'expired';
      expiresAt: string | null;
    }
  >;
  verifiedAt: number;
  validUntil: number;
};

/** Role/mode fields are relevance hints; account is attached only by the Crisp worker. */
export type SupportBotContext = {
  role?: 'user' | 'owner' | 'operator' | 'admin';
  mode?: 'booking' | 'attendance' | 'queue';
  platform?: 'web' | 'ios' | 'android';
  locale: string;
  /** Current interface locale for navigation; independent of the saved support language. */
  appLocale?: string;
  account?: SupportAccountContext;
};

export type SupportBotRequest = {
  message: string;
  context: SupportBotContext;
  guideId?: string;
  previousGuideId?: string;
  previousSourceIds?: string[];
  /** Ephemeral, bounded and credential-filtered. Never persisted in dialogue context. */
  history?: { role: 'user' | 'assistant'; content: string }[];
  currentStep?: { guideId: string; step: number };
};

export type SupportBotTopic = { id: string; title: string; summary: string };
export type SupportBotInfo = {
  topics: SupportBotTopic[];
  aiAvailable: boolean;
  sourceRevision: string;
  answerLocale: 'en';
};

export type SupportBotReply = {
  kind:
    'guide' | 'answer' | 'clarify' | 'choices' | 'no_answer' | 'handoff' | 'stopped' | 'greeting';
  text: string;
  /** Language of authored copy; AI answers use the saved preference, reviewed copy starts in English. */
  textLocale?: string;
  engine: 'ai' | 'knowledge';
  sourceRevision: string;
  sourceIds?: string[];
  topics?: SupportBotTopic[];
  missingContext?: ('role' | 'mode' | 'locale')[];
  guide?: {
    id: string;
    title: string;
    locale: string;
    prerequisites: string[];
    steps: { text: string; href: string | null; missingParameters: string[] }[];
    outcome: string;
    cautions: string[];
  };
};
