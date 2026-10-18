/** Pure public contract shared with the Expo app. No server/runtime imports. */
export const PAGE_BLOCK_TYPES = [
  'hero',
  'event-details',
  'about',
  'image',
  'information',
  'faq',
  'organizer',
  'rsvp',
] as const;
export type PageBlockType = (typeof PAGE_BLOCK_TYPES)[number];
export type PageText = {
  heading?: string;
  text?: string;
  imageUrl?: string;
  alt?: string;
  caption?: string;
  items?: { question: string; answer: string }[];
};
export type PageBlock = {
  id: string;
  type: PageBlockType;
  width: 'full' | 'half';
  size: 'compact' | 'normal' | 'large';
  hidden?: boolean;
  bindings: Record<string, string>;
  content?: { sourceLocale: string; translations: Record<string, PageText> };
};
export type AttendancePageDocument = {
  schemaVersion: 1;
  theme: {
    palette: 'system' | 'ocean' | 'forest' | 'sunset';
    spacing: 'compact' | 'normal' | 'airy';
  };
  blocks: PageBlock[];
};
export type PublishedAttendancePage = {
  revision: number;
  publishedAt: string;
  document: AttendancePageDocument;
};

export const PAGE_BINDINGS: Record<PageBlockType, Record<string, readonly string[]>> = {
  hero: { title: ['event.title'], image: ['event.cover'] },
  'event-details': { when: ['occurrence.timeRange'], where: ['event.venue'] },
  about: { text: ['event.description'] },
  image: { image: ['event.cover'] },
  information: { heading: ['event.title', 'organizer.name'], text: ['event.description'] },
  organizer: { name: ['organizer.name'] },
  rsvp: { action: ['registration.action'] },
  faq: {},
};
const requiredTypes: PageBlockType[] = ['hero', 'event-details', 'rsvp'];
const contentKeys: Record<PageBlockType, string[]> = {
  hero: [],
  'event-details': [],
  about: [],
  organizer: [],
  rsvp: [],
  information: ['heading', 'text'],
  image: ['imageUrl', 'alt', 'caption'],
  faq: ['heading', 'items'],
};
const object = (v: unknown): v is Record<string, unknown> =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(v));
const keys = (v: Record<string, unknown>, allowed: string[]) =>
  Object.keys(v).every((k) => allowed.includes(k));
const localePattern = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

export function createPageBlock(type: PageBlockType, id: string, locale = 'en'): PageBlock {
  const bindings = Object.fromEntries(
    Object.entries(PAGE_BINDINGS[type]).map(([slot, options]) => [slot, options[0]]),
  );
  if (type === 'information' || type === 'image')
    Object.keys(bindings).forEach((key) => delete bindings[key]);
  return {
    id,
    type,
    width: 'full',
    size: 'normal',
    bindings,
    ...(['information', 'faq', 'image'].includes(type)
      ? { content: { sourceLocale: locale, translations: { [locale]: {} } } }
      : {}),
  };
}

export function defaultAttendancePage(
  template: 'workshop' | 'meetup' | 'class' = 'workshop',
  locale = 'en',
): AttendancePageDocument {
  const layouts: Record<typeof template, PageBlockType[]> = {
    workshop: ['hero', 'event-details', 'about', 'organizer', 'rsvp'],
    meetup: ['hero', 'organizer', 'information', 'event-details', 'about', 'rsvp'],
    class: ['hero', 'about', 'event-details', 'faq', 'organizer', 'rsvp'],
  };
  return {
    schemaVersion: 1,
    theme: { palette: 'system', spacing: 'normal' },
    blocks: layouts[template].map((type, index) =>
      createPageBlock(type, `${type}-${index + 1}`, locale),
    ),
  };
}

export function validateAttendancePage(
  value: unknown,
): { ok: true; document: AttendancePageDocument } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (
    !object(value) ||
    !keys(value, ['schemaVersion', 'theme', 'blocks']) ||
    value.schemaVersion !== 1
  )
    return fail('Unsupported page format');
  if (JSON.stringify(value).length > 32000) return fail('Page is too large');
  if (
    !object(value.theme) ||
    !keys(value.theme, ['palette', 'spacing']) ||
    !['system', 'ocean', 'forest', 'sunset'].includes(String(value.theme.palette)) ||
    !['compact', 'normal', 'airy'].includes(String(value.theme.spacing))
  )
    return fail('Invalid page style');
  if (!Array.isArray(value.blocks) || value.blocks.length < 3 || value.blocks.length > 20)
    return fail('Use between 3 and 20 blocks');
  const ids = new Set<string>();
  for (const block of value.blocks) {
    if (
      !object(block) ||
      !keys(block, ['id', 'type', 'width', 'size', 'hidden', 'bindings', 'content'])
    )
      return fail('Invalid block properties');
    if (
      typeof block.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,80}$/.test(block.id) ||
      ids.has(block.id)
    )
      return fail('Block ids must be unique');
    ids.add(block.id);
    if (!PAGE_BLOCK_TYPES.includes(block.type as PageBlockType))
      return fail('Unsupported block type');
    const type = block.type as PageBlockType;
    if (
      !['full', 'half'].includes(String(block.width)) ||
      !['compact', 'normal', 'large'].includes(String(block.size))
    )
      return fail('Invalid block size');
    if (block.hidden !== undefined && typeof block.hidden !== 'boolean')
      return fail('Invalid block visibility');
    if (
      !object(block.bindings) ||
      !Object.entries(block.bindings).every(
        ([slot, field]) =>
          typeof field === 'string' &&
          Object.hasOwn(PAGE_BINDINGS[type], slot) &&
          PAGE_BINDINGS[type][slot].includes(field),
      )
    )
      return fail('This field cannot be bound to that block');
    if (requiredTypes.includes(type) || type === 'about' || type === 'organizer') {
      for (const slot of Object.keys(PAGE_BINDINGS[type]))
        if (!Object.hasOwn(block.bindings, slot)) return fail('A required event field is missing');
    }
    if (requiredTypes.includes(type) && block.hidden)
      return fail('Title, event details and registration must stay visible');
    if (block.content !== undefined) {
      const content = block.content;
      if (
        !contentKeys[type].length ||
        !object(content) ||
        !keys(content, ['sourceLocale', 'translations']) ||
        typeof content.sourceLocale !== 'string' ||
        !localePattern.test(content.sourceLocale) ||
        !object(content.translations) ||
        !Object.hasOwn(content.translations, content.sourceLocale) ||
        Object.keys(content.translations).length > 64
      )
        return fail('Invalid block content');
      for (const [language, text] of Object.entries(content.translations)) {
        if (!localePattern.test(language) || !object(text) || !keys(text, contentKeys[type]))
          return fail('Invalid localized content');
        for (const [key, field] of Object.entries(text)) {
          if (key === 'items') {
            if (
              !Array.isArray(field) ||
              field.length > 10 ||
              field.some(
                (item) =>
                  !object(item) ||
                  !keys(item, ['question', 'answer']) ||
                  typeof item.question !== 'string' ||
                  item.question.length > 200 ||
                  typeof item.answer !== 'string' ||
                  item.answer.length > 2000,
              )
            )
              return fail('Use up to 10 short FAQ entries');
          } else if (
            typeof field !== 'string' ||
            field.length > (key === 'text' ? 4000 : key === 'imageUrl' ? 2048 : 200)
          )
            return fail('Block text is too long');
          if (
            key === 'imageUrl' &&
            typeof field === 'string' &&
            field &&
            !/^https?:\/\/[^\s<>]+$/.test(field)
          )
            return fail('Invalid image URL');
        }
      }
    }
  }
  for (const type of requiredTypes)
    if (value.blocks.filter((b) => b.type === type).length !== 1)
      return fail('Keep exactly one title, event details and registration block');
  return { ok: true, document: value as AttendancePageDocument };
}

export function pageBlockText(block: PageBlock, locale: string): PageText {
  const content = block.content;
  if (!content) return {};
  const source = content.translations[content.sourceLocale] ?? {};
  const translated =
    content.translations[locale] ?? content.translations[locale.split('-')[0]] ?? {};
  return { ...source, ...translated };
}

export function movePageBlock(
  document: AttendancePageDocument,
  id: string,
  index: number,
): AttendancePageDocument {
  const blocks = [...document.blocks];
  const from = blocks.findIndex((block) => block.id === id);
  if (from < 0 || index < 0 || index >= blocks.length) return document;
  const [block] = blocks.splice(from, 1);
  blocks.splice(index, 0, block);
  return { ...document, blocks };
}

export function cloneAttendancePage(
  document: AttendancePageDocument,
  prefix: string,
): AttendancePageDocument {
  return {
    ...document,
    blocks: document.blocks.map((block, index) => ({ ...block, id: `${prefix}-${index}` })),
  };
}
