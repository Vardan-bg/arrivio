/** Public preview contract. Role/mode fields are relevance hints, never authorization. */
export type SupportBotContext = {
  role?: 'user' | 'owner' | 'operator' | 'admin';
  mode?: 'booking' | 'attendance' | 'queue';
  platform?: 'web' | 'ios' | 'android';
  locale: string;
};

export type SupportBotRequest = {
  message: string;
  context: SupportBotContext;
  guideId?: string;
  previousGuideId?: string;
};

export type SupportBotTopic = { id: string; title: string; summary: string };
export type SupportBotInfo = {
  topics: SupportBotTopic[];
  aiAvailable: boolean;
  sourceRevision: string;
  answerLocale: 'en';
};

export type SupportBotReply = {
  kind: 'guide' | 'clarify' | 'choices' | 'no_answer' | 'handoff' | 'stopped' | 'greeting';
  text: string;
  engine: 'ai' | 'knowledge';
  sourceRevision: string;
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
