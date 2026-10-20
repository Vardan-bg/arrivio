/** Public, allowlisted facts shared by the API and the Expo renderer. No runtime dependencies. */
export type DiscoveryKind = 'organization' | 'queue' | 'event';
export type DiscoveryTranslation = {
  locale: string;
  name?: string | null;
  description?: string | null;
  address?: string | null;
  city?: string | null;
  state_region?: string | null;
  postcode?: string | null;
  country?: string | null;
};
export type DiscoveryOrganization = {
  id: string;
  status?: string | null;
  is_indexable?: boolean;
  default_locale: string;
  organization_translations: DiscoveryTranslation[];
  website?: string | null;
  contact_phone?: string | null;
  contact_email?: string | null;
};
export type DiscoveryQueue = {
  id: string;
  status?: string | null;
  visibility?: string | null;
  is_indexable?: boolean;
  default_locale: string;
  queue_translations: DiscoveryTranslation[];
  organizations: DiscoveryOrganization | null;
  mode?: string;
  is_paid?: boolean;
  ticket_price?: number | string | null;
  currency?: string | null;
  cover_image_url?: string | null;
};
export type DiscoveryEvent = {
  cancelled_at?: string | null;
  cancelled_venue?: { translations: DiscoveryTranslation[] } | null;
  id: string;
  status: string;
  starts_at: string;
  ends_at: string;
  timezone: string | null;
  queues: DiscoveryQueue | null;
};
export type DiscoveryInput =
  | { kind: 'organization'; organization: DiscoveryOrganization }
  | { kind: 'queue'; queue: DiscoveryQueue }
  | { kind: 'event'; event: DiscoveryEvent };
export type DiscoveryFact = {
  key:
    | 'description'
    | 'location'
    | 'organizer'
    | 'startsAt'
    | 'endsAt'
    | 'timezone'
    | 'price'
    | 'status'
    | 'phone'
    | 'email'
    | 'website';
  value: string;
  source: 'organizer' | 'derived';
  sourceLocale: string | null;
};
export type DiscoveryIssue = {
  code:
    | 'outside_export_window'
    | 'not_public'
    | 'wrong_page_type'
    | 'indexing_disabled'
    | 'organization_unconfirmed'
    | 'missing_title'
    | 'missing_description'
    | 'missing_location'
    | 'missing_image'
    | 'missing_translation'
    | 'invalid_dates'
    | 'missing_currency';
  field: string;
  severity: 'blocked' | 'improve';
};
export type DiscoveryDocument = {
  schemaVersion: 1;
  kind: DiscoveryKind;
  id: string;
  locale: string;
  sourceLocale: string;
  entityId: string;
  url: string;
  title: string;
  facts: DiscoveryFact[];
  links: { relation: 'organization' | 'series' | 'official'; url: string }[];
  issues: DiscoveryIssue[];
  eligible: boolean;
};

export function publicHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function text(rows: DiscoveryTranslation[], locale: string, source: string) {
  const requested = rows.find((row) => row.locale === locale);
  const original = rows.find((row) => row.locale === source);
  const get = (key: keyof DiscoveryTranslation) =>
    requested?.[key]?.trim() || original?.[key]?.trim() || '';
  const fieldLocale = (key: keyof DiscoveryTranslation) =>
    requested?.[key]?.trim() ? locale : original?.[key]?.trim() ? source : null;
  const locationLocales = new Set(
    ['address', 'city', 'state_region', 'postcode', 'country']
      .map((key) => fieldLocale(key as keyof DiscoveryTranslation))
      .filter(Boolean),
  );
  return {
    nameLocale: fieldLocale('name'),
    descriptionLocale: fieldLocale('description'),
    locationLocale: locationLocales.size === 1 ? [...locationLocales][0] : null,
    name: get('name'),
    description: get('description'),
    location: ['address', 'city', 'state_region', 'postcode', 'country']
      .map((key) => get(key as keyof DiscoveryTranslation))
      .filter(Boolean)
      .join(', '),
    translated:
      locale === source ||
      Boolean(
        requested?.name?.trim() &&
        (!original?.description?.trim() || requested.description?.trim()),
      ),
  };
}

/** An issue is actionable, never a fabricated probability of being cited. */
export function discoveryDocument(
  input: DiscoveryInput,
  locale: string,
  origin: string,
): DiscoveryDocument {
  if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(locale)) throw new Error('Invalid locale');
  const base = new URL(origin);
  if (
    !['http:', 'https:'].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    base.pathname !== '/'
  )
    throw new Error('Invalid site origin');
  const queue =
    input.kind === 'event' ? input.event.queues : input.kind === 'queue' ? input.queue : null;
  const organization = input.kind === 'organization' ? input.organization : queue?.organizations;
  const entity =
    input.kind === 'organization'
      ? input.organization
      : input.kind === 'queue'
        ? input.queue
        : input.event;
  const sourceLocale = queue?.default_locale ?? organization?.default_locale ?? 'en';
  const rows = queue?.queue_translations ?? organization?.organization_translations ?? [];
  const content = text(rows, locale, sourceLocale);
  if (input.kind === 'event' && input.event.status === 'cancelled' && input.event.cancelled_venue) {
    const historic = text(input.event.cancelled_venue.translations, locale, sourceLocale);
    content.location = historic.location;
    content.locationLocale = historic.locationLocale;
  }
  const path = `${input.kind === 'organization' ? 'org' : input.kind === 'event' ? 'events' : 'queues'}/${encodeURIComponent(entity.id)}`;
  const url = new URL(`/${encodeURIComponent(locale)}/${path}`, base).href;
  const document: DiscoveryDocument = {
    schemaVersion: 1,
    kind: input.kind,
    id: entity.id,
    locale,
    sourceLocale,
    entityId: new URL(`/${path}#entity`, base).href,
    url,
    title: content.name,
    facts: [],
    links: [],
    issues: [],
    eligible: true,
  };
  const issue = (
    code: DiscoveryIssue['code'],
    field: string,
    severity: DiscoveryIssue['severity'] = 'improve',
  ) => document.issues.push({ code, field, severity });
  const fact = (
    key: DiscoveryFact['key'],
    value: string,
    derived = false,
    factLocale: string | null = null,
  ) => {
    if (value)
      document.facts.push({
        key,
        value,
        source: derived ? 'derived' : 'organizer',
        sourceLocale: factLocale,
      });
  };
  if (organization?.status !== 'confirmed')
    issue('organization_unconfirmed', 'organization', 'blocked');
  if (organization?.is_indexable !== true || (queue && queue.is_indexable !== true))
    issue('indexing_disabled', 'indexable', 'blocked');
  if (queue && (queue.visibility !== 'listed' || queue.status !== 'active'))
    issue('not_public', 'visibility', 'blocked');
  if (
    (input.kind === 'queue' && !['booking', 'queue'].includes(queue?.mode ?? '')) ||
    (input.kind === 'event' && queue?.mode !== 'attendance')
  )
    issue('wrong_page_type', 'mode', 'blocked');
  if (!content.name) issue('missing_title', 'name', 'blocked');
  if (!content.description) issue('missing_description', 'description');
  if (!content.location) issue('missing_location', 'address');
  if (!content.translated) issue('missing_translation', 'translations', 'blocked');
  if (queue && !queue.cover_image_url) issue('missing_image', 'cover');
  fact('description', content.description, false, content.descriptionLocale);
  fact('location', content.location, false, content.locationLocale ?? null);
  if (queue && organization) {
    const orgContent = text(
      organization.organization_translations,
      locale,
      organization.default_locale,
    );
    fact('organizer', orgContent.name, false, orgContent.nameLocale);
    document.links.push({
      relation: 'organization',
      url: new URL(`/${locale}/org/${encodeURIComponent(organization.id)}`, base).href,
    });
  }
  const official = publicHttpUrl(organization?.website);
  if (official) document.links.push({ relation: 'official', url: official });
  if (input.kind === 'organization') {
    const phone = organization?.contact_phone?.trim();
    const email = organization?.contact_email?.trim();
    if (phone && /^[+\d() .-]{3,80}$/.test(phone)) fact('phone', phone);
    if (email && /^[^\s@?<>]+@[^\s@?<>]+\.[^\s@?<>]+$/.test(email)) fact('email', email);
    if (official) fact('website', official);
  }
  if (queue?.is_paid === false) fact('price', '0', true);
  else if (queue?.is_paid === true && queue.ticket_price != null) {
    const price = Number(queue.ticket_price);
    if (queue.currency && /^[A-Z]{3}$/.test(queue.currency) && Number.isFinite(price) && price >= 0)
      fact('price', `${price} ${queue.currency}`);
    else issue('missing_currency', 'currency');
  }
  if (input.kind === 'event') {
    const event = input.event;
    if (!['active', 'closed', 'cancelled'].includes(event.status))
      issue('not_public', 'status', 'blocked');
    const start = new Date(event.starts_at).getTime(),
      end = new Date(event.ends_at).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
      issue('invalid_dates', 'dates', 'blocked');
    else {
      fact('startsAt', new Date(start).toISOString());
      fact('endsAt', new Date(end).toISOString());
      const now = Date.now(),
        day = 86_400_000;
      const cancelledAnchor = Math.max(end, Date.parse(event.cancelled_at ?? '') || end);
      if (
        start > now + 180 * day ||
        (event.status === 'cancelled' ? cancelledAnchor < now - 90 * day : end <= now)
      )
        issue('outside_export_window', 'dates', 'blocked');
    }
    fact('timezone', event.timezone ?? 'UTC');
    fact('status', event.status);
  }
  document.eligible = !document.issues.some((item) => item.severity === 'blocked');
  return document;
}

export type DiscoveryAnswer = { key: string; question: string; answer: string };
export function discoveryLocales(
  defaultLocale: string,
  translations: DiscoveryTranslation[],
): string[] {
  const source = translations.find((row) => row.locale === defaultLocale);
  return [
    ...new Set([
      defaultLocale,
      ...translations
        .filter(
          (row) => row.name?.trim() && (!source?.description?.trim() || row.description?.trim()),
        )
        .map((row) => row.locale),
    ]),
  ];
}
/** Replies consist only of public facts, never model-invented participation rules. */
export function discoveryAnswers(
  document: Pick<DiscoveryDocument, 'locale' | 'facts'> & { kind?: DiscoveryKind },
): DiscoveryAnswer[] {
  const es = document.locale.split('-')[0] === 'es';
  const facts = new Map(document.facts.map((fact) => [fact.key, fact.value]));
  const answers: DiscoveryAnswer[] = [];
  const add = (
    key: DiscoveryFact['key'],
    en: string,
    spanish: string,
    transform?: (s: string) => string,
  ) => {
    const value = facts.get(key);
    if (value)
      answers.push({
        key,
        question: es ? spanish : en,
        answer: transform ? transform(value) : value,
      });
  };
  add('location', 'Where is it?', '¿Dónde es?');
  if (document.kind === 'organization')
    add('description', 'What does this organization offer?', '¿Qué ofrece esta organización?');
  add('phone', 'How can I call?', '¿Cómo puedo llamar?');
  add('email', 'How can I contact them by email?', '¿Cómo puedo contactar por correo?');
  add('website', 'What is the official website?', '¿Cuál es el sitio web oficial?');
  add('organizer', 'Who organizes it?', '¿Quién lo organiza?');
  // This field prices registration/tickets, not the organizer's underlying service.
  add('price', 'Is there a registration fee?', '¿Cuánto cuesta la inscripción?', (value) =>
    value === '0' ? (es ? 'La inscripción es gratuita.' : 'No registration fee.') : value,
  );
  if (facts.has('startsAt')) {
    let date = `${facts.get('startsAt')} – ${facts.get('endsAt')}`;
    try {
      // Node and browsers can use different ICU connectors for dateStyle +
      // timeStyle (Spanish ", " vs " a las "), causing hydration mismatches.
      // Format date and clock independently and own the separator.
      const calendar = new Intl.DateTimeFormat(document.locale, {
        dateStyle: 'long',
        timeZone: facts.get('timezone') ?? 'UTC',
      });
      const clock = new Intl.DateTimeFormat(document.locale, {
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        timeZone: facts.get('timezone') ?? 'UTC',
      });
      const format = (value: string) => {
        const instant = new Date(value);
        return `${calendar.format(instant)}, ${clock.format(instant)}`.replace(/\s+/g, ' ');
      };
      date = `${format(facts.get('startsAt')!)} – ${format(facts.get('endsAt')!)}`;
    } catch {
      /* ISO instants remain unambiguous. */
    }
    answers.push({
      key: 'dates',
      question: es ? '¿Cuándo es?' : 'When is it?',
      answer: `${date} (${facts.get('timezone') ?? 'UTC'})`,
    });
  }
  if (facts.get('status') === 'cancelled')
    answers.push({
      key: 'status',
      question: es ? '¿Se celebrará el evento?' : 'Is the event taking place?',
      answer: es ? 'Este evento ha sido cancelado.' : 'This event has been cancelled.',
    });
  return answers;
}
